import test from 'node:test'
import assert from 'node:assert/strict'
import { draftDay } from '../shared/simulation/dayDraft.js'
import { parseDay, demo, example, checkDay } from '../shared/simulation/daySchedule.js'
import { locations, assignRooms, simulateDay, frameAt } from '../src/simulation/family.js'
import { presets } from '../src/layouts/floorPresets.js'
import { customSource, examplePlan } from '../shared/layouts/customPlan.js'
import { externalGrid } from '../shared/layouts/external.js'
import { planDay } from '../server/agent/agent.js'
import { buildGrid } from '../shared/simulation/simulation.js'
import { selectable, initial } from '../server/api/drawing.js'
test('AI draft excludes office and school activities and validates times', async () => {
  const rows = demo()
  rows[0].events.splice(4, 0, '09:00 办公 360', '17:00 出门 0')
  const ask = async () => ({
    tool_calls: [{ function: { name: 'schedule_day', arguments: JSON.stringify({ people: rows }) } }],
  })
  assert.deepEqual((await planDay(example, null, ask)).people, parseDay(demo()))
  rows[0].events[0] = '27:00 洗漱 10'
  assert.throws(() => parseDay(rows))
  const repaired = await planDay(example, null, ask)
  assert.equal(repaired.local, false)
  assert.deepEqual(repaired.people.slice(1), parseDay(demo()).slice(1))
  assert.ok(repaired.notes.length)
  assert.ok(repaired.people[0].events.every((e) => e.time !== '27:00'))
  checkDay(repaired.people)
})
for (const doc of [...presets, examplePlan]) {
  test(doc.name + ' daily schedules respect walking and bathroom reservations', () => {
    const plan = customSource(doc).plan,
      grid = externalGrid(plan),
      rooms = locations({ plan })
    const people = assignRooms(parseDay(demo()), rooms)
    const { tracks, issues } = simulateDay(people, rooms, grid, 650, 1)
    assert.equal(tracks.length, 3)
    if (doc === examplePlan) {
      assert.ok(tracks.every((t) => t.events.length))
      return
    }
    const [a, b, c] = tracks.map((t) => t.events[0])
    assert.ok(a.ready <= b.end && b.ready <= c.end)
    assert.ok(issues.some((e) => e.wait))
    assert.ok(issues.some((e) => e.delay))
    assert.equal(frameAt(tracks[1], 252000).label, '等待洗漱')
    assert.equal(frameAt(tracks[0], 360000).label, '外出')
    assert.ok(frameAt(tracks[0], 252002).path)
    assert.equal(tracks[2].home.name, doc === presets[2] ? '儿童房' : doc === presets[1] ? '次卧' : '主卧')
  })
}
test('sample home reports blocked routes without teleporting', () => {
  const items = selectable(initial),
    grid = buildGrid(items),
    rooms = locations({ items, grid, width: 650 })
  const people = assignRooms(parseDay(demo()), rooms)
  const { issues } = simulateDay(people, rooms, grid, 650, 1)
  assert.ok(issues.some((e) => e.reason === '通道受阻'))
  people[0].events[0].room = -1
  const { tracks } = simulateDay(people, rooms, grid, 650, 1)
  assert.equal(tracks[0].events[0].reason, '未匹配房间')
  assert.equal(tracks[0].events[1].from, tracks[0].home)
})

test('sleep continuing after midnight is not a blocked trip', () => {
  const plan = customSource(presets[0]).plan
  const rooms = locations({ plan })
  const people = assignRooms(parseDay([{ ...demo()[0], events: ['22:30 睡觉 480'] }]), rooms)
  const { tracks } = simulateDay(people, rooms, externalGrid(plan), 650, 1)
  assert.equal(tracks[0].events[0].reason, undefined)
})

test('a late bathroom queue counts only the wait before midnight', () => {
  const plan = customSource(presets[0]).plan,
    grid = externalGrid(plan),
    rooms = locations({ plan })
  const people = assignRooms(
    parseDay(
      demo()
        .slice(0, 2)
        .map((p) => ({ ...p, events: ['23:59 洗漱 10'] })),
    ),
    rooms,
  )
  const { issues } = simulateDay(people, rooms, grid, 650, 1)
  assert.equal(issues[1].wait, 600)
  assert.equal(issues[1].reason, '跨日未完成')
})

const household =
  '我和对象都是上班族，早上 8 点上班。然后和孩子一起都是 7:30 走吧。晚上孩子 6 点钟就回来了，奶奶一天都在家里，就中午煮饭。孩子就是 6 点回来先跟奶奶在家里，然后我 7 点下班，我老婆 9 点下班'
const trips = (p) => p.events.filter((e) => ['出门', '回家'].includes(e.action)).map((e) => e.time)
test('offline family draft keeps household, shared departure and separate arrivals', async () => {
  const draft = await planDay(household, null, async () => {
    throw Error('offline')
  })
  assert.equal(draft.local, true)
  assert.deepEqual(draft.people.map(trips), [['07:30', '19:30'], ['07:30', '21:30'], ['07:30', '18:00'], []])
  assert.ok(draft.people[3].events.some((e) => e.action === '做饭' && e.time === '11:30'))
  assert.equal(draft.notes.filter((n) => n.includes('暂估')).length, 2)
  const items = selectable(initial),
    grid = buildGrid(items),
    rooms = locations({ items, grid, width: 500 })
  const result = simulateDay(assignRooms(draft.people, rooms), rooms, grid, 500, 1)
  assert.equal(result.tracks.length, 4)
  assert.equal(frameAt(result.tracks[2], 17 * 36000).label, '外出')
  assert.notEqual(frameAt(result.tracks[2], 18 * 36000 + 10).label, '外出')
})
test('bad model payload gets one retry and then a local draft, abort is respected', async () => {
  let tries = 0
  const bad = async () => {
    tries++
    return { tool_calls: [{ function: { name: 'schedule_day', arguments: '{"people":[' } }] }
  }
  assert.equal((await planDay(household, null, bad)).local, true)
  assert.equal(tries, 2)
  await assert.rejects(planDay('x', AbortSignal.abort(), bad), { name: 'AbortError' })
  const good = async () => ({ content: JSON.stringify({ people: demo() }) })
  const repaired = await planDay(example, null, () => (tries++ === 2 ? { content: '' } : good()))
  assert.deepEqual(repaired.people, parseDay(demo()))
})
test('malformed activities cannot erase people or split a trip at the event cap', () => {
  const events = Array.from({ length: 18 }, (_, i) => '06:' + String(i).padStart(2, '0') + ' 用餐 1')
  const result = draftDay('家庭', [
    { name: '我', events: [null, ...events, '6:00 洗漱 10', '07:30 出门 0'] },
    { name: '室友', events: null },
  ])
  assert.equal(result.people.length, 2)
  assert.equal(result.people[0].events.length, 14)
  assert.deepEqual(trips(result.people[0]), ['07:30', '18:00'])
  checkDay(result.people)
})
test('quoted arrival takes priority over commute estimate', () => {
  const rows = [{ name: '我', leave: '07:30', offWork: '19:00', back: '19:40', events: [] }]
  assert.deepEqual(trips(draftDay('我晚上7点下班', rows).people[0]), ['07:30', '19:30'])
  assert.deepEqual(trips(draftDay('我晚上7点下班，20:20到家', rows).people[0]), ['07:30', '20:20'])
})
