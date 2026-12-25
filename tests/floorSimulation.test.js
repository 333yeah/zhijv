import test from 'node:test'
import assert from 'node:assert/strict'
import { customSource, examplePlan, updatedDocument, placeRectangle } from '../shared/layouts/customPlan.js'
import { floorMove, floorTrips, simulateFloor, optimizeFloor } from '../shared/simulation/floorSimulation.js'
import { traffic, reachable, STEP } from '../shared/simulation/simulation.js'
import { crowd } from '../shared/simulation/crowd.js'
import { validateIntent } from '../shared/planning/floorIntent.js'
import { floorIntent } from '../server/agent/agent.js'
const source = customSource(examplePlan)
const { plan } = source
test('a relative move keeps the last selected furniture and direction or asks for clarification', () => {
  const [sofa, bed] = plan.furniture
  const last = [{ id: sofa.id, dx: -100, dy: 0 }]
  const follow = (id, dx, moves = last) =>
    validateIntent({ action: 'move', id, dx, dy: 0 }, plan, '再往同一个方向挪5厘米', moves)
  assert.equal(follow(sofa.id, -50).dx, -50)
  assert.throws(() => follow(bed.id, 50), /哪件家具/)
  assert.throws(() => follow(sofa.id, 50), /方向/)
  assert.throws(() => follow(sofa.id, -50, []), /哪件家具/)
})
const settings = { scene: 'daily', width: 650, view: 'routes', people: 4, interval: 0, speed: 1 }

test('imported heat, entry flood and crowd use the actual plan grid', () => {
  const result = simulateFloor(plan, settings)
  assert.equal(result.grid.cols, 321)
  const heat = traffic(result)
  assert.equal(heat.field.length, 321 * 225)
  assert.ok(heat.max > 0)
  assert.equal(heat.field[(1000 / STEP) * 321 + 4800 / STEP], 0)
  const seen = reachable(result.grid, 650, undefined, result.startCell)
  assert.equal(seen.length, heat.field.length)
  assert.equal(seen[result.startCell], 1)
  assert.ok(result.routes.every((r) => r.cells.every((i) => seen[i])))
  assert.equal(crowd(result).walkers.length, 4)
  assert.ok(result.zones.length > 0)
})
test('life scenarios use imported labels, not default coordinates', () => {
  assert.equal(floorTrips(plan).sets.night.length, 0)
  const rich = {
    ...plan,
    rooms: [...plan.rooms, { name: '卫生间', x: 4000, y: 4000 }, { name: '厨房', x: 1000, y: 3000 }],
  }
  const night = simulateFloor(rich, { ...settings, scene: 'night' })
  assert.equal(night.routes[0].name, '卧室 → 卫生间')
  assert.ok(night.passed)
  assert.ok(simulateFloor(rich, { ...settings, scene: 'party' }).routes.some((r) => r.name === '厨房 → 客厅'))
  const custom = simulateFloor(plan, { ...settings, scene: 'custom', from: [2000, 3000], to: [6200, 3000] })
  assert.equal(custom.routes.length, 1)
  assert.deepEqual(custom.routes[0].points.at(-1), [6200, 3000])
})
test('search respects locks and movement limits, previews and round trips', () => {
  const snapshot = structuredClone(plan)
  const run = optimizeFloor(plan, settings, { onlyIds: ['item2'], maxMoveMm: 800 })
  assert.ok(run.alternatives.length)
  for (const a of run.alternatives) {
    assert.equal(a.moves.length, 1)
    assert.equal(a.moves[0].id, 'item2')
    assert.ok(Math.hypot(a.moves[0].dx, a.moves[0].dy) <= 800)
    const saved = customSource(updatedDocument(source, a.plan)).plan
    assert.equal(simulateFloor(saved, settings).quality.score, a.stats.score)
    assert.ok(a.stats.all >= run.original.all)
  }
  assert.deepEqual(plan, snapshot)
  assert.throws(
    () => optimizeFloor(plan, settings, { lockedIds: plan.furniture.map((f) => f.id) }),
    /没有可移动/,
  )
  assert.throws(() => floorMove(plan, 'item0', 5000, 0), /冲突|穿过/)
})
test('a blocked imported door can be reopened by a verified trial', () => {
  const doc = structuredClone(examplePlan)
  doc.furniture[2][1] = 3400
  const { plan } = customSource(doc)
  const run = optimizeFloor(plan, settings)
  assert.equal(run.original.passed, 1)
  assert.equal(run.alternatives[0].stats.passed, 2)
})
test('adding and rotating furniture on a blank template survives export', () => {
  const blank = customSource({ ...examplePlan, furniture: [] })
  const item = { name: '书桌', x: 2000, y: 2000, width: 1200, depth: 600 }
  const added = placeRectangle(blank.plan, item)
  const rotated = placeRectangle(added, { ...item, id: added.furniture[0].id, width: 600, depth: 1200 })
  const doc = updatedDocument(blank, rotated)
  assert.deepEqual(doc.furniture[0], ['书桌', 1700, 1400, 600, 1200, false])
  assert.equal(customSource(doc).plan.furniture.length, 1)
  assert.throws(() => placeRectangle(added, item), /冲突/)
})
test('only supported model actions using imported IDs may reach previews', async () => {
  const input = { action: 'optimize', onlyIds: ['item2'], maxMoveMm: 500 }
  const response = await floorIntent('优化', {}, undefined, async (messages, readOnly, signal, tools) => {
    assert.equal(tools.length, 1)
    return { tool_calls: [{ function: { name: 'floor_task', arguments: JSON.stringify(input) } }] }
  })
  assert.deepEqual(validateIntent(response.intent, plan), input)
  for (const invalid of [
    { onlyIds: ['other'] },
    { width: 600 },
    { action: 'delete' },
    { fromRoom: 1, toRoom: 25 },
    { maxMoveMm: -1 },
  ]) {
    assert.throws(() => validateIntent({ ...input, ...invalid }, plan))
  }
})
