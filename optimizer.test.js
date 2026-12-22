import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, selectable, restorePlan } from './drawing.js'
import { change, describe } from './layout.js'
import { options, simulate } from './simulation.js'
import { optimize, recommendation, constraints } from './optimizer.js'
import { chat } from './agent.js'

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
      ['optimize_layout', { onlyIds: [table.id], maxMoveMm: 250, maxItems: 1 }],
    ]
  const answer = await chat(
    source,
    [],
    '优化通行，只能移动餐桌，最多25厘米',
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
  assert.deepEqual(preview.settings, context)
  assert.ok(preview.optimization.alternatives.length >= 1)
  for (const row of preview.optimization.alternatives) {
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
