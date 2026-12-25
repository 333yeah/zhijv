import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial, selectable, house } from '../../server/api/drawing.js'
import { readFloor } from '../../shared/layouts/openplan.js'
import { customSource, examplePlan } from '../../shared/layouts/customPlan.js'
import { presets } from '../../src/layouts/floorPresets.js'
import { objects } from '../../shared/layouts/layout.js'
import { simulate } from '../../shared/simulation/simulation.js'
import { layoutModel, wallRuns, between, compare } from '../../src/scene/model.js'
import { furniture, scaleFor } from '../../src/scene/furniture.js'

test('3D 墙体保留门洞，窗户不重复计入实墙', () => {
  for (const plan of [readFloor(house), ...presets.map((p) => customSource(p).plan)]) {
    const runs = wallRuns(plan)
    assert.equal(runs.filter((r) => r.window).length, plan.windows.length)
    const length = runs.filter((r) => r.edge).reduce((n, r) => n + r.length, 0)
    const entry = plan.doors.find((d) =>
      d.parts.some(([x, y]) => x < 0 || y < 0 || x > plan.width || y > plan.height),
    )
    assert.equal(length + entry.width, 2 * (plan.width + plan.height))
  }
})
test('自定义户型按实际宽度深度和转角建模，餐桌不额外生成座椅', () => {
  const doc = { ...examplePlan, angles: [0, 0, 90] }
  const plan = customSource(doc).plan
  const { pieces } = layoutModel(plan)
  assert.deepEqual(
    pieces.map((p) => p.key),
    ['couch', 'bed', 'table'],
  )
  const table = pieces[2]
  assert.equal(table.x, 3600)
  assert.equal(table.y, 2150)
  assert.equal(table.angle, 90)
  assert.deepEqual(scaleFor(table), [800 / 1800, 1, 1200 / 900])
})
test('素材库所有模型都有有效顶点、法线和独立色彩', () => {
  for (const key of [...Object.keys(objects), 'table', 'kitchen', 'unknown']) {
    const g = furniture(key)
    const { position, normal, color } = g.attributes
    assert.equal(position.count, color.count)
    assert.equal(position.count, normal.count)
    assert.ok(position.count > 0 && position.array.every(Number.isFinite), key)
    g.computeBoundingBox()
    assert.ok(g.boundingBox.max.y > 0)
    g.dispose()
  }
})
test('人物插值保留等待帧且不会在出发前或抵达后继续行走', () => {
  const path = [
    [20, 0],
    [20, 0],
    [15, 20],
  ]
  assert.equal(between(path, -0.1), null)
  assert.deepEqual(between(path, 0.5), [20, 0])
  assert.deepEqual(between(path, 1.5), [17.5, 10])
  assert.equal(between(path, 3), null)
})
test('回放以同一条路线的参考净宽对比两版布局，保留原图', () => {
  const items = selectable(initial)
  const plan = readFloor(house)
  const trial = items.map((p) => ({ ...p, y: p.y - (p.key === 'dining' ? 305 : p.key === 'desk' ? 125 : 0) }))
  const old = simulate(items),
    result = simulate(trial)
  const story = compare(layoutModel(plan, items), layoutModel(plan, trial), old, result)
  assert.equal(story.old.id, story.route.id)
  assert.equal(story.route.id, 'table/kitchen')
  assert.match(story.label, /545 → 850 mm/)
  assert.equal(story.focus.y, story.old.gap.y)
  assert.equal(story.changed.size, 2)
  assert.equal(initial.find((p) => p.key === 'dining').y, 6750)
})
