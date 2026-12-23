import test from 'node:test'
import assert from 'node:assert/strict'
import { furnish, regroup, standardItems, roomBounds } from './furnish.js'
import { customSource, updatedDocument, examplePlan } from './customPlan.js'
import { presets } from './floorPresets.js'
import { envelope, clearance } from './geometry.js'
import { simulateFloor, optimizeFloor } from './floorSimulation.js'
const settings = { scene: 'daily', width: 650 }
const design = (plan, items = standardItems(plan)) => furnish(plan, settings, { action: 'furnish', items })
for (const doc of [...presets, { ...examplePlan, furniture: [] }]) {
  test(doc.name + ' keeps routes, previews and exports', () => {
    const source = customSource(doc)
    const run = design(source.plan)
    assert.equal(source.plan.furniture.length, 0)
    assert.ok(run.tested > 0)
    for (const { plan, stats } of run.alternatives) {
      assert.equal(plan.furniture.length, run.items.length)
      assert.equal(stats.all, run.original.all)
      const saved = customSource(updatedDocument(source, plan)).plan
      for (const scene of run.scenes) {
        const sim = simulateFloor(saved, { ...settings, scene })
        assert.ok(sim.profiles.every((p) => p.passed === p.routes.length))
      }
    }
  })
}
const { plan } = customSource(presets[1])
const desk = { name: '书桌', room: 4, width: 1400, depth: 700, wall: 'any' }
test('desk and dining chairs stay with their own table', () => {
  const chair = { ...desk, name: '书椅', width: 600, depth: 600 }
  const dining = { ...desk, name: '餐桌', room: 0, width: 1400, depth: 800 }
  const seat = { ...chair, name: '餐椅', room: 0, width: 450, depth: 450 }
  const items = [
    chair,
    desk,
    dining,
    seat,
    seat,
    { ...desk, room: 3, name: '双人床', width: 1800, depth: 2000 },
    { ...desk, room: 3, name: '衣柜', width: 1800, depth: 600 },
    { ...desk, room: 0, name: '沙发', width: 2200, depth: 900 },
  ]
  for (const a of design(plan, items).alternatives) {
    const all = a.plan.furniture
    assert.equal(all.length, items.length)
    for (const c of all.filter((f) => f.name.includes('椅'))) {
      assert.equal(clearance(c.parts, all.find((f) => f.name === c.name[0] + '桌').parts).mm, 100)
    }
  }
})
test('custom additions preserve originals and respect specified wall', () => {
  const p = customSource(examplePlan).plan
  const extra = { ...desk, room: 1, wall: 'right' }
  const run = design(p, [extra])
  for (const a of run.alternatives) {
    assert.deepEqual(a.plan.furniture.slice(0, 3), p.furniture)
    assert.equal(envelope(a.plan.furniture.at(-1).parts)[2], roomBounds(p, p.rooms[1])[2])
  }
})
test('reject invalid or impossible requests without dropping items', () => {
  for (const change of [
    { room: 1 },
    { room: -1 },
    { wall: 'north' },
    { width: -3 },
    { width: 4000, depth: 4000 },
    { name: '' },
    { id: 'item0' },
  ])
    assert.throws(() => design(plan, [{ ...desk, ...change }]))
  assert.throws(() => design(plan, Array(13).fill(desk)))
})

test('one bedroom alternatives include a change in living and dining zones', () => {
  const p = customSource(presets[0]).plan
  const { alternatives } = design(p)
  assert.ok(alternatives.length > 1)
  assert.equal(new Set(alternatives.map((a) => a.summary)).size, alternatives.length)
  const positions = alternatives.map(
    (a) => envelope(a.plan.furniture.find((f) => f.name === '沙发').parts)[1],
  )
  assert.ok(Math.max(...positions) - Math.min(...positions) >= 850)
})
test('regroup a furnished one-bedroom without losing any piece, splitting seats or closing routes', () => {
  const furniture = [
    ['沙发', 2050, 5000, 850, 2000],
    ['餐桌', 75, 6725, 750, 1200],
    ['床', 75, 1525, 1500, 2000],
    ['衣柜', 75, 75, 1200, 600],
    ['电视柜', 75, 6150, 1600, 400],
    ['茶几', 2150, 7425, 1000, 500],
    ['餐椅', 3075, 3675, 450, 450],
    ['餐椅', 1075, 3675, 450, 450],
    ['餐椅', 75, 5675, 450, 450],
    ['餐椅', 3075, 5475, 450, 450],
    ['书桌', 4725, 2925, 1200, 600],
    ['椅子', 3500, 2300, 500, 500],
    ['床头柜', 5525, 75, 400, 450],
    ['床头柜', 5475, 650, 450, 400],
  ].map((a) => [...a, false])
  const source = customSource({ ...presets[0], furniture })
  const before = structuredClone(source.plan)
  const run = regroup(source.plan, { ...settings, scene: 'night' })
  assert.deepEqual(source.plan, before)
  assert.ok(run.alternatives.length > 0)
  for (const a of run.alternatives) {
    const all = a.plan.furniture
    assert.equal(all.length, 14)
    const parts = (name) => all.find((f) => f.name === name).parts
    if (envelope(parts('电视柜'))[1] < 3600) assert.match(run.tradeoff, /电视柜.*主卧/)
    for (const f of all.filter((f) => f.name === '餐椅'))
      assert.equal(clearance(f.parts, parts('餐桌')).mm, 100)
    assert.equal(clearance(parts('椅子'), parts('书桌')).mm, 100)
    for (const f of all.filter((f) => f.name === '床头柜'))
      assert.equal(clearance(f.parts, parts('床')).mm, 35)
    const saved = customSource(updatedDocument(source, a.plan))
    for (const scene of run.scenes) {
      const sim = simulateFloor(saved.plan, { ...settings, scene })
      assert.ok(sim.profiles.every((p) => p.passed === p.routes.length))
    }
  }
  assert.throws(() => optimizeFloor(source.plan, settings, { onlyIds: ['item11'] }), /独立家具/)
})
