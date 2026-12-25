import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, selectable, restorePlan } from '../server/api/drawing.js'
import { change, describe } from '../shared/layouts/layout.js'
import { options, simulate } from '../shared/simulation/simulation.js'
import { optimize, recommendation, constraints, crossCheck } from '../server/agent/optimizer.js'
import { compareRoutes, walkLabel } from '../shared/planning/comparison.js'
import { chat } from '../server/agent/agent.js'

const table = initial.find((o) => o.key === 'dining')
const desk = initial.find((o) => o.key === 'desk')
test('autonomous search ranks distinct verified layouts and never edits the source', () => {
  const original = structuredClone(initial)
  const progress = []
  const run = optimize(initial, {}, {}, (e) => progress.push(e))
  assert.deepEqual(initial, original)
  assert.equal(run.rounds.length, 3)
  assert.equal(
    run.rounds.reduce((n, r) => n + r.count, 0),
    run.tested,
  )
  assert.ok(run.tested <= 19)
  assert.ok(progress[0].notes.some((n) => n.includes('545')))
  assert.equal(run.alternatives.length, 3)
  assert.equal(new Set(run.alternatives.map((c) => JSON.stringify(c.items))).size, 3)
  const base = simulate(selectable(initial))
  for (const row of run.alternatives) {
    assert.ok(row.actions.every((a) => a.op === 'move' && Math.hypot(a.dx, a.dy) <= 800))
    const next = change(initial, row.actions).next
    assert.deepEqual(row.items, selectable(restorePlan(next)))
    for (const [i, o] of next.entries()) assert.equal(describe(o).room, describe(initial[i]).room)
    const r = simulate(row.items, run.settings)
    assert.equal(row.checks.length, 9)
    assert.deepEqual([...new Set(row.checks.map((c) => c.scene))], ['daily', 'night', 'party'])
    assert.ok(
      row.checks.every((c) => !c.lost.length && c.after >= c.before && c.right <= c.left * 1.05 + 1e-8),
    )
    assert.equal(row.stats.score, r.quality.score)
    assert.equal(row.stats.trips, r.tripsOk)
    assert.ok(r.quality.score >= base.quality.score)
    assert.ok(r.quality.warnings <= base.quality.warnings)
    assert.ok(r.doors.every((d, i) => d.angle >= base.doors[i].angle))
    for (const [i, p] of r.profiles.entries()) {
      assert.ok(p.routes.every((t, j) => !t.reason || base.profiles[i].routes[j].reason))
      assert.equal(row.stats.pressure[i].passed, p.passed)
    }
  }
  const winner = run.alternatives[0]
  const daily = winner.checks.find((c) => c.scene === 'daily' && c.width === 650)
  assert.equal(daily.common, 32)
  assert.equal(daily.gained.length, 2)
  assert.equal(daily.total, 8)
  assert.ok(walkLabel(daily).includes('217.2 → 216.9'))
  assert.ok(winner.stats.issues < run.original.issues)
  assert.deepEqual(
    winner.stats.pressure.map((p) => p.passed),
    [8, 8, 6],
  )
  assert.ok(winner.actions.length <= 2)
  assert.match(recommendation(run), /图纸未更改/)
})

test('the model can scope search to a single movable item in a changed layout, with custom simulation settings', async () => {
  const source = change(initial, [{ op: 'move', id: table.id, dx: 0, dy: 100 }]).next
  const context = options({ width: 650, frequencies: [3, 2, 1, 5, 6, 12, 5, 1], speed: 0.9, heatLimit: 15 })
  const events = [],
    calls = [
      ['get_layout', {}],
      [
        'optimize_layout',
        { onlyIds: [table.id], maxMoveMm: 250, maxItems: 1, priorityRoute: 'table/kitchen', maxDetour: 5 },
      ],
    ]
  const answer = await chat(
    source,
    [],
    '优化通行，只能移动餐桌，最多25厘米，重点保护餐桌到厨房，最多绕行5%',
    null,
    (e) => events.push(e),
    async (_, readOnly) => {
      assert.ok(readOnly)
      const [name, args] = calls.shift()
      return {
        role: 'assistant',
        tool_calls: [{ id: name, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
      }
    },
    true,
    context,
  )
  assert.equal(answer.next, source)
  assert.deepEqual(answer.log, [])
  const { preview } = events.at(-1)
  assert.deepEqual(preview.settings, { ...context, priority: 5, maxDetour: 5 })
  assert.ok(preview.optimization.alternatives.length >= 1)
  for (const row of preview.optimization.alternatives) {
    assert.equal(
      row.checks.find((c) => c.scene === 'daily' && c.width === 650).common,
      preview.optimization.original.trips,
    )
    assert.equal(row.checks.find((c) => c.scene === 'night' && c.width === 500).common, 8)
    assert.equal(row.actions.length, 1)
    assert.equal(row.actions[0].id, table.id)
    assert.ok(row.moveMm <= 250)
    assert.ok(row.stats.trips > preview.optimization.original.trips)
  }
  assert.deepEqual(preview.items, preview.optimization.alternatives[0].items)
  assert.ok(events.some((e) => e.round))
})

test('blocked paths never get a recommendation just for improving an unrelated quality factor', () => {
  const blocked = optimize(initial, { scene: 'night', width: 800 }, { onlyIds: [table.id] })
  assert.equal(blocked.original.trips, 0)
  assert.deepEqual(blocked.alternatives, [])
  assert.match(recommendation(blocked), /保留当前布局/)
  const locked = optimize(
    initial,
    { width: 650 },
    { lockedIds: [table.id, desk.id], onlyIds: [table.id, desk.id] },
  )
  assert.equal(locked.tested, 0)
  assert.deepEqual(locked.alternatives, [])
  const missing = optimize(
    initial.filter((i) => i.id !== table.id),
    { scene: 'custom', from: 'table', to: 'kitchen' },
  )
  assert.equal(missing.alternatives.length, 0)
  assert.match(recommendation(missing), /缺少设施/)
})

test('do not loosen invalid furniture locks or distance bounds', () => {
  for (const params of [
    { lockedIds: ['page_1'] },
    { onlyIds: ['unknown'] },
    { maxMoveMm: 2500 },
    { maxMoveMm: -1 },
    { maxItems: 4 },
  ]) {
    assert.throws(() => constraints(initial, params))
  }
})

test('night optimization fixes the bedroom door without moving the unrelated dining table', () => {
  const night = optimize(initial, { scene: 'night', width: 500 })
  assert.deepEqual(
    night.alternatives[0].actions.map((a) => a.id),
    [desk.id],
  )
  const daily = night.alternatives[0].checks.find((c) => c.scene === 'daily' && c.width === 500)
  assert.equal(daily.left, daily.right)
  assert.ok(night.alternatives.every((row) => row.actions.every((a) => a.id !== table.id)))
})

test('cross-check rejects an offsetting route loss or >5% weighted detour even in another scene', () => {
  const profile = (first, second) => ({
    width: 705,
    passed: [first, second].filter(Boolean).length,
    routes: [first, second].map((meters, i) => ({
      name: 'route-' + i,
      count: i + 2,
      meters,
      reason: meters ? '' : '受阻',
    })),
  })
  const scenes = (a, b) => [
    { scene: 'custom', profiles: [profile(1, 1)] },
    { scene: 'party', profiles: [profile(a, b)] },
  ]
  const base = scenes(10, null)
  assert.equal(crossCheck(base, scenes(null, 1)), null)
  assert.equal(crossCheck(base, scenes(10.51, 1)), null)
  const pass = crossCheck(base, scenes(10.5, 22)).at(-1)
  assert.equal(pass.width, 705)
  assert.deepEqual([pass.left, pass.right, pass.common], [20, 21, 2])
  assert.deepEqual(pass.gained, ['route-1'])
  const swapped = compareRoutes(profile(1, null), profile(null, 1))
  assert.deepEqual(swapped.lost, ['route-0'])
  assert.deepEqual(swapped.gained, ['route-1'])
  assert.match(walkLabel(swapped), /无法比较/)
})

test('custom route and custom width augment the built-in checks without sharing their frequency', () => {
  const run = optimize(
    initial,
    { scene: 'custom', from: 'table', to: 'kitchen', width: 705, frequencies: [19] },
    { onlyIds: [table.id], maxItems: 1 },
  )
  const best = run.alternatives[0]
  assert.equal(best.stats.trips, 19)
  assert.equal(best.checks.length, 16)
  const check = (scene, width) => best.checks.find((c) => c.scene === scene && c.width === width)
  assert.equal(check('custom', 500).common, 19)
  assert.equal(check('daily', 500).common, 48)
  assert.deepEqual(check('custom', 705).gained, ['餐桌 → 厨房'])
  assert.match(recommendation(run), /无法比较步行距离/)
})
