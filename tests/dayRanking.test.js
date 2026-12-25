import test from 'node:test'
import assert from 'node:assert/strict'
import { dayRanking, rankSample, dayBlocked } from '../src/simulation/dayRanking.js'
import { dayCheck, locations, assignRooms } from '../src/simulation/family.js'
import { parseDay, demo } from '../shared/simulation/daySchedule.js'
import { initial, selectable } from '../server/api/drawing.js'
import { buildGrid } from '../shared/simulation/simulation.js'
import { customSource, examplePlan } from '../shared/layouts/customPlan.js'
import { externalGrid } from '../shared/layouts/external.js'
import { presets } from '../src/layouts/floorPresets.js'
import { optimize, recommendation } from '../server/agent/optimizer.js'
import { furnish, standardItems, regroup } from '../src/layouts/furnish.js'
import { optimizeFloor } from '../shared/simulation/floorSimulation.js'
import { chat } from '../server/agent/agent.js'
const items = selectable(initial)
const routine = (plan, width = 500) => ({
  people: assignRooms(
    parseDay(demo()),
    locations(plan ? { plan } : { items, width, grid: buildGrid(items) }),
  ),
  width,
  speed: 1,
})

test('all eligible sample layouts are compared before deduplication, with precise waits and stable ties', () => {
  const day = routine()
  const pool = optimize(
    initial,
    { width: 650, priority: 5, maxDetour: 5 },
    { dayRank: true, maxItems: 1, guided: true },
  )
  assert.ok(pool.alternatives.length > 3)
  const previous = pool.alternatives[0]
  const run = rankSample(pool, items, day)
  const winner = run.alternatives[0]
  assert.equal(run.day.checked, pool.alternatives.length)
  assert.equal(winner.name, '推荐方案')
  assert.equal(winner.stats.pressure[1].passed, 8)
  assert.equal(winner.actions[0].dy, -305)
  assert.equal(previous.actions[0].dy, -380)
  assert.ok(previous.day.seconds > winner.day.seconds)
  assert.equal(winner.day.seconds, Math.min(...pool.alternatives.map((x) => x.day.seconds)))
  assert.equal(run.day.original.seconds, 2404.9)
  assert.equal(winner.day.seconds, 2405.4)
  assert.equal(run.alternatives[1].name, '备选 1')
  assert.match(recommendation(run), /全天受阻 0 → 0 次，等待 2404.9 → 2405.4 秒/)
  assert.doesNotMatch(JSON.stringify(run.day), /people|events|name|role/)
  assert.equal(dayRanking(null, { items }), undefined)
})

test('newly blocked household events exclude the whole proposal, including when the only candidate fails', () => {
  const base = routine(undefined, 650)
  const open = items.map((i) => (i.key === 'dining' ? { ...i, y: i.y - 305 } : i))
  const run = rankSample({ settings: {}, alternatives: [{ items }] }, open, base)
  assert.equal(run.day.rejected, 1)
  assert.deepEqual(run.alternatives, [])
  assert.equal(run.blocked, dayBlocked)
  const rank = dayRanking(base, { items })
  const recovered = { items: open }
  assert.ok(rank.accept(recovered))
  assert.ok(recovered.day.blocked < rank.summary.original.blocked)
  assert.ok(rank.compare({ day: { blocked: 0, seconds: 100 } }, { day: { blocked: 1, seconds: 0 } }) < 0)
})

test('imported optimization, furnishing and regrouping use the applied plan as their day baseline', () => {
  const doc = structuredClone(examplePlan)
  doc.furniture[2][1] = 3400
  const { plan } = customSource(doc)
  const s = { scene: 'daily', width: 650 }
  const verify = (p, action) => {
    const schedule = routine(p, 650)
    const rank = dayRanking(schedule, { plan: p })
    const run = action(rank)
    assert.ok(run.alternatives.length)
    assert.ok(rank.summary.checked >= run.alternatives.length)
    const base = dayCheck(schedule, externalGrid(p), undefined, p)
    assert.equal(rank.summary.original.seconds, base.seconds)
    assert.equal(rank.summary.original.blocked, base.blocked)
    for (const [i, a] of run.alternatives.entries()) {
      const now = dayCheck(schedule, externalGrid(a.plan), undefined, a.plan)
      assert.deepEqual(a.day, { seconds: now.seconds, blocked: now.blocked })
      if (i) assert.ok(rank.compare(run.alternatives[i - 1], a) <= 0)
    }
    return run.alternatives[0].plan
  }
  verify(plan, (r) => optimizeFloor(plan, s, {}, undefined, r))
  const blank = customSource(presets[0]).plan
  const placed = verify(blank, (r) =>
    furnish(blank, s, { action: 'furnish', items: standardItems(blank) }, undefined, r),
  )
  verify(placed, (r) => regroup(placed, s, {}, undefined, r))
})

test('offline chat hands the full pool to the browser, without prematurely declaring a winner', async () => {
  const events = []
  const result = await chat(
    initial,
    [],
    '帮我改善这个家的通行体验',
    null,
    (e) => events.push(e),
    async () => {
      throw Error('offline')
    },
    true,
    { dayRank: true },
  )
  assert.ok(events.at(-1).pool.alternatives.length > 3)
  assert.ok(!events.some((e) => e.preview))
  assert.doesNotMatch(result.reply, /推荐将/)
  assert.deepEqual(result.next, initial)
})
