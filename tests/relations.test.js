import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { initial, selectable } from '../server/api/drawing.js'
import { customSource, updatedDocument } from '../shared/layouts/customPlan.js'
import { editPlan } from '../shared/layouts/placement.js'
import { spatialScene, observe } from '../shared/layouts/relations.js'
import { rect } from '../shared/layouts/geometry.js'

const doc = {
  format: 'zhijv-floor',
  version: 1,
  unit: 'mm',
  width: 7000,
  height: 5000,
  thickness: 100,
  walls: [],
  doors: [[0, 2000, 0, 3000]],
  rooms: [['客厅', 3000, 4000]],
  furniture: [
    ['沙发', 1000, 2000, 1000, 1000, false],
    ['电视柜', 3000, 2000, 500, 1000, false],
  ],
  angles: [270, 90],
}
const scene = spatialScene(customSource(doc).plan)
const check = (s, relation, target = 'item1') => observe(s, { id: 'item0', relation, target })
test('sample entry matches actual drawing and sight starts in an opening', () => {
  const house = JSON.parse(readFileSync('data/house.opencalque'))
  const entry = Object.values(house.nodes).find((n) => n.kind === 'arch.door' && n.x === 12000)
  const sample = spatialScene(selectable(initial))
  const door = sample.doors.find((d) => d.exterior)
  assert.deepEqual([door.line, door.start, door.end], [entry.x, entry.y, entry.y + entry.props.width])
  assert.equal(sample.doors.length, 6)
  assert.match(sample.items.find((f) => f.name.includes('餐桌')).name, /含餐椅/)
  const s = observe(sample, {
    relation: 'visible',
    target: door.id,
    id: sample.items.find((f) => f.name === '书柜' || f.name.includes('书架'))?.id || sample.items[0].id,
  })
  assert.equal(s.walls + s.clear + s.objects, 5)
})
test('measure bounds, facing and distance independently of diagram rendering', () => {
  assert.equal(check(scene, 'left').actual, true)
  assert.equal(check(scene, 'right').actual, false)
  assert.equal(check(scene, 'facing').angle, 0)
  assert.equal(
    observe(scene, { id: 'item0', target: 'item1', relation: 'distance', op: 'min', value: 1000 }).actual,
    true,
  )
  for (const a of [240, 239])
    assert.equal(
      check({ ...scene, items: [{ ...scene.items[0], front: a }, scene.items[1]] }, 'facing').actual,
      a === 240,
    )
  const blocked = { ...scene, walls: [rect(2200, 0, 2300, 5000)] }
  assert.equal(check(blocked, 'left').actual, false)
  assert.equal(check(blocked, 'facing').actual, false)
  assert.equal(check(blocked, 'visible').walls, 5)
})
test('sight samples separate walls and furniture and ignore tangency', () => {
  assert.equal(check(scene, 'visible', 'door0').clear, 5)
  const partial = check({ ...scene, walls: [rect(400, 2500, 600, 3000)] }, 'visible', 'door0')
  assert.ok(partial.walls > 0 && partial.walls < 5)
  const hit = check(
    { ...scene, items: [...scene.items, { name: '茶几', parts: [rect(400, 1000, 600, 4000)] }] },
    'visible',
    'door0',
  )
  assert.equal(hit.objects, 5)
  assert.equal(hit.walls, 0)
  assert.match(hit.detail, /未计高度/)
})
test('an unknown initial front stays unknown after rotation and JSON round-trip', () => {
  const source = customSource({ ...doc, angles: undefined })
  const next = editPlan(source.plan, { id: 'item0', op: 'rotate', angle: 90 }, true).plan
  for (const plan of [source.plan, next, customSource(updatedDocument(source, next)).plan])
    assert.equal(check(spatialScene(plan), 'facing').actual, undefined)
})
