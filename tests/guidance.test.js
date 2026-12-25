import test from 'node:test'
import assert from 'node:assert/strict'
import { movableFocus, goalFor, simpleGoal, publicLink, kitchenTarget, focusGain } from '../shared/planning/guidance.js'
import { research, excerpts } from '../server/agent/research.js'
import { optimize } from '../server/agent/optimizer.js'
import { options, simulate } from '../shared/simulation/simulation.js'
import { initial, selectable } from '../server/api/drawing.js'
import { customSource, examplePlan } from '../shared/layouts/customPlan.js'
import { optimizeFloor, simulateFloor } from '../shared/simulation/floorSimulation.js'
import { demo, parseDay } from '../shared/simulation/daySchedule.js'
import { dayCheck, assignRooms, locations } from '../src/simulation/family.js'

test('scenario shortcuts keep specific edits, limits and analysis requests with the intent parser', () => {
  for (const [s, k] of [
    ['家里有老人，帮我优化一下', 'elder'],
    ['家人坐轮椅，帮我改善通行', 'wheelchair'],
    ['周末经常多人聚餐，帮我优化上菜动线', 'dining'],
    ['老人起夜，帮我优化一下', 'night'],
  ]) {
    assert.equal(goalFor(s), k)
    assert.ok(simpleGoal(s))
  }
  for (const s of [
    '家里有老人，只能挪餐桌，优化通行',
    '有老人，不要动沙发，帮我优化',
    '家里有老人，优化主卧',
    '老人房书桌右移十厘米',
    '帮我改善这个家的通行体验',
    '家里有老人，只分析，不要优化',
  ])
    assert.ok(!simpleGoal(s))
})

const source = {
  title: '居家适老化',
  url: 'https://example.gov.cn/a',
  content: '老人居家应注意家具摆放，保持通道通畅。',
  rerank_score: 2,
}
const routes = [
  { name: '卧室 → 客厅', blocked: false, count: 5 },
  { name: '餐桌 → 厨房', blocked: true, count: 2 },
]
const answer =
  (args = {}) =>
  async () => ({
    tool_calls: [
      {
        function: {
          name: 'prioritize_route',
          arguments: JSON.stringify({ route: 1, source: 0, tip: '保持餐桌周围通道顺畅。', ...args }),
        },
      },
    ],
  })

test('source URLs and quotes must come from a filtered page body, never a model or search summary', async () => {
  for (const url of [
    'http://example.gov.cn',
    'https://foo.gov.cn.invalid',
    'https://user:pw@foo.gov.cn',
    'javascript:alert(1)',
  ])
    assert.ok(!publicLink(url))
  const rejected = [
    { title: '适老化征求意见稿' },
    { content: '', summary: source.content },
    { url: 'https://example.org/' },
    { rerank_score: 0.5 },
  ]
  assert.deepEqual(
    excerpts(
      'elder',
      rejected.map((x) => ({ ...source, ...x })),
    ),
    [],
  )
  const result = await research(
    'elder',
    routes,
    answer({ url: 'https://fake.com' }),
    undefined,
    async (query) => {
      assert.ok(query.includes('site:gov.cn'))
      assert.ok(!query.includes('卧室 → 客厅'))
      return [source, source]
    },
  )
  assert.equal(result.source.url, source.url)
  assert.equal(result.source.quote, source.content)
  assert.equal(result.mode, 'live')
})
test('missing evidence, invalid source selection, made-up figures and search failure degrade without fake citations', async () => {
  for (const patch of [
    { route: 5 },
    { source: 3 },
    { source: -1 },
    { tip: '要求900mm。' },
    { tip: '保证符合规范。' },
  ]) {
    const g = await research('elder', routes, answer(patch), undefined, async () => [source])
    assert.deepEqual(g, { mode: 'local', focus: 1, key: 'elder' })
  }
  const offline = await research('elder', routes, answer(), undefined, async () => {
    throw Error('offline')
  })
  assert.equal(offline.mode, 'local')
  const job = new AbortController()
  await assert.rejects(
    research('elder', routes, answer(), job.signal, async () => {
      job.abort()
      return []
    }),
    { name: 'AbortError' },
  )
})
test('reference dimension only applies to the matching kitchen bottleneck', () => {
  const t = { pinch: { pair: ['橱柜', '六人餐桌'] } }
  for (const x of ['900mm', '90厘米', '0.90米', String.raw`\(0.90\mathrm{m}\)`])
    assert.equal(kitchenTarget('通往厨房的通道净宽不小于' + x, t), 900)
  assert.equal(kitchenTarget('厨房门洞至少900mm', t), undefined)
  assert.equal(kitchenTarget('厨房过道至少900mm', { pinch: { pair: ['门框', '餐桌'] } }), undefined)
})
test('guided dining scenario uses real measurements, prefers a verified reference width, respects locks', () => {
  const s = options({ scene: 'party', width: 650, priority: 1, maxDetour: 5 })
  const before = simulate(selectable(initial), s)
  const limits = { maxItems: 1, guided: true, target: 900 }
  const run = optimize(initial, s, limits)
  assert.equal(before.passed, 4)
  const chosen = run.alternatives[0]
  assert.ok(chosen.meetsTarget)
  const after = simulate(chosen.items, s)
  assert.equal(after.passed, 5)
  assert.ok(after.routes[1].gap.mm >= 900)
  assert.ok(chosen.checks.every((c) => !c.lost.length))
  assert.equal(optimize(initial, s, { ...limits, lockedIds: [chosen.actions[0].id] }).alternatives.length, 0)
})
test('no unrelated furniture moved for an already clear night route', () => {
  const s = options({ scene: 'night', width: 650, priority: 0, maxDetour: 5 })
  assert.equal(optimize(initial, s, { maxItems: 1, guided: true }).alternatives.length, 0)
})
test('custom floor focus uses imported room coordinates and retains the original', () => {
  const doc = structuredClone(examplePlan)
  doc.furniture[2][1] = 3400
  const { plan } = customSource(doc)
  const s = { scene: 'daily', width: 650 }
  const before = simulateFloor(plan, s)
  const focus = before.routes.findIndex((t) => t.reason)
  const run = optimizeFloor(plan, s, { focus })
  assert.ok(run.alternatives.length)
  for (const a of run.alternatives) assert.ok(focusGain(before, simulateFloor(a.plan, s), focus) > 0)
  assert.equal(simulateFloor(plan, s).passed, before.passed)
})
test('last household routine can be tested against the candidate grid without changing the schedule', () => {
  const items = selectable(initial)
  const { grid } = simulate(items, { width: 650 })
  const people = assignRooms(parseDay(demo()), locations({ items, grid, width: 650 }))
  const routine = { people, width: 650, speed: 1 }
  const saved = structuredClone(routine)
  const r = dayCheck(routine, grid, items)
  assert.ok(Number.isFinite(r.seconds) && r.blocked >= 0)
  assert.deepEqual(routine, saved)
})

test('wheelchair review targets movable obstructions ahead of fixed doors, without overriding locks or user priorities', () => {
  const r = simulate(selectable(initial), { width: 800 })
  assert.equal(movableFocus(r, {}), 5)
  assert.equal(movableFocus({ ...r, priority: 1 }, {}), 1)
  assert.equal(movableFocus(r, { lockedIds: r.routes[5].pinch.ids }), null)
})
