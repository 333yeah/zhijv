import test from 'node:test'
import assert from 'node:assert/strict'
import { customSource, examplePlan, floorPrompt, parseFloorText, updatedDocument } from '../shared/layouts/customPlan.js'
import { externalGrid, analyzePath, moveInPlan } from '../shared/layouts/external.js'

test('the prompt example imports from a JSON code fence and its door connects both rooms', () => {
  const text = JSON.stringify(examplePlan, null, 2)
  assert.ok(floorPrompt.includes(text))
  const { plan } = customSource(parseFloorText('```json\n' + text + '\n```'))
  assert.equal(plan.doors.length, 2)
  const path = (p) => analyzePath(externalGrid(p), [2400, 2800], [6200, 3000], 650)
  assert.ok(path(plan).meters > 0)
  assert.equal(path(customSource({ ...examplePlan, doors: [] }).plan).reason, '通道受阻')
})

test('custom edits round-trip without changing the source or fixed items', () => {
  const original = structuredClone(examplePlan)
  original.furniture[1][5] = true
  const source = customSource(original)
  assert.throws(() => moveInPlan(source.plan, 'item1', 6000, 3000), /固定/)
  const moved = moveInPlan(source.plan, 'item0', 2000, 4000)
  const saved = updatedDocument(source, moved)
  assert.deepEqual(saved.furniture[0], ['沙发', 950, 3550, 2100, 900, false])
  assert.deepEqual(customSource(saved).plan.furniture[0].parts, moved.furniture[0].parts)
  assert.deepEqual(JSON.parse(source.text), original)
})

test('custom dimensions and reversed walls support an empty apartment', () => {
  const { plan } = customSource({
    ...examplePlan,
    width: 6200,
    height: 4300,
    walls: [[6200, 2000, 0, 2000]],
    doors: [[3800, 2000, 3000, 2000]],
    rooms: [],
    furniture: [],
  })
  assert.equal(plan.width, 6200)
  assert.equal(plan.height, 4300)
  assert.equal(plan.doors[0].width, 800)
  assert.equal(plan.furniture.length, 0)
})

test('bad model output receives actionable validation errors', () => {
  assert.throws(() => parseFloorText('{"x":1,}'), /JSON/)
  assert.throws(() => parseFloorText('a'.repeat(250001)), /250 KB/)
  for (const [patch, pattern] of [
    [{ unit: 'm' }, /mm/],
    [{ width: 900 }, /width/],
    [{ walls: [[0, 0, 8000, 0]] }, /重叠/],
    [{ walls: [[100, 200, 300, 400]] }, /水平/],
    [{ doors: [[500, 400, 1200, 400]] }, /第 1 个门洞/],
    [{ rooms: [[1, 0, 0]] }, /房间/],
    [{ furniture: [['桌', 4700, 600, 500, 600, false]] }, /重叠/],
    [{ furniture: [['床', 7000, 500, 2000, 1000, false]] }, /第 1 件家具/],
  ])
    assert.throws(() => customSource({ ...examplePlan, ...patch }), pattern)
})
