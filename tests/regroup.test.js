import test from 'node:test'
import assert from 'node:assert/strict'
import { presets } from '../src/layouts/floorPresets.js'
import { customSource, updatedDocument } from '../shared/layouts/customPlan.js'
import { simulateFloor, preserves } from '../shared/simulation/floorSimulation.js'
import { regroup, optimizeLayout } from '../src/layouts/furnish.js'
import { clearance } from '../shared/layouts/geometry.js'
import { dayRanking } from '../src/simulation/dayRanking.js'
import { assignRooms, locations } from '../src/simulation/family.js'
import { parseDay, demo } from '../shared/simulation/daySchedule.js'

// Dragging the previous design's bed onto the bedroom waypoint leaves its
// nightstand behind and blocks both trips that depart from the bedroom.
const doc = {
  ...presets[0],
  furniture: [
    ['沙发', 75, 5534, 900, 2000],
    ['茶几', 1325, 6034, 500, 1000],
    ['双人床', 2190, 565, 1800, 2000],
    ['床头柜', 175, 75, 450, 400],
    ['餐桌', 75, 3675, 750, 1200],
    ['餐椅', 925, 4350, 450, 450],
    ['餐椅', 925, 3750, 450, 450],
    ['衣柜', 4125, 2925, 1800, 600],
    ['书桌', 5325, 75, 600, 1200],
  ].map((x) => [...x, false]),
  angles: [270, 270, 0, 0, 270, 90, 90, 180, 90],
}

const source = customSource(doc)
const { plan } = source
const settings = { scene: 'daily', width: 650 }
test('repair only the obstructing group and rank it against the real household', () => {
  const snapshot = structuredClone(plan)
  const routine = { people: assignRooms(parseDay(demo()), locations({ plan })), width: 650, speed: 1 }
  const ranking = dayRanking(routine, { plan })
  const run = optimizeLayout(plan, settings, {}, undefined, ranking)
  assert.deepEqual(plan, snapshot)
  assert.equal(run.original.passed, 3)
  assert.ok(run.automatic && run.regroup)
  assert.ok(run.alternatives.length >= 2)
  assert.equal(ranking.summary.checked, run.tested)
  for (const a of run.alternatives) {
    assert.deepEqual(a.changed, ['item2', 'item3'])
    assert.equal(a.stats.passed, 5)
    assert.equal(a.stats.all, 15)
    assert.equal(a.stats.warnings, 0)
    assert.equal(a.day.blocked, 0)
    const all = a.plan.furniture
    assert.deepEqual(
      all.map((f) => f.id),
      plan.furniture.map((f) => f.id),
    )
    assert.equal(clearance(all[2].parts, all[3].parts).mm, 35)
    for (const [i, f] of all.entries()) if (i !== 2 && i !== 3) assert.deepEqual(f, plan.furniture[i])
    const saved = customSource(updatedDocument(source, a.plan)).plan
    for (const scene of run.scenes) {
      const s = { ...settings, scene }
      assert.ok(preserves(simulateFloor(plan, s), simulateFloor(saved, s)))
    }
  }
})
test('group repairs never bypass locks, movement bounds or a different priority route', () => {
  for (const limits of [
    { lockedIds: ['item2'] },
    { maxMoveMm: 300 },
    { onlyIds: ['item7'] },
    { maxItems: 1 },
    { focus: 0 },
  ]) {
    const run = optimizeLayout(plan, settings, limits)
    assert.equal(run.alternatives.length, 0)
  }
})
test('manual rearrangement does not recommend the applied original again', () => {
  const applied = regroup(plan, settings).alternatives[0].plan
  const run = regroup(applied, settings)
  assert.ok(run.alternatives.length)
  for (const row of run.alternatives) {
    assert.ok(row.changed.length)
    assert.notDeepEqual(updatedDocument(source, row.plan), updatedDocument(source, applied))
  }
})
test('an all-linked bedroom can be repaired while fixed furniture stays put', () => {
  const fixed = structuredClone(plan)
  for (const f of fixed.furniture) if (!['item2', 'item3'].includes(f.id)) f.fixed = true
  const run = optimizeLayout(fixed, settings)
  assert.equal(run.alternatives[0].stats.passed, 5)
  for (const row of run.alternatives)
    assert.deepEqual(
      row.plan.furniture.filter((f) => f.fixed),
      fixed.furniture.filter((f) => f.fixed),
    )
})
