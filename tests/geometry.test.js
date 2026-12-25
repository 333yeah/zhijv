import test from 'node:test'
import assert from 'node:assert/strict'
import { fixed, initial, selectable } from '../server/api/drawing.js'
import { change, inspect, measure, fixtures, footprint } from '../shared/layouts/layout.js'
import { clearance, rect, overlap, transform } from '../shared/layouts/geometry.js'
import { chat } from '../server/agent/agent.js'

const byKey = (k) => initial.find((i) => i.key === k)
const sofa = byKey('sofa'),
  table = byKey('dining'),
  desk = byKey('desk')
test('edge and centre distances include world endpoints and are symmetric', () => {
  const d = measure(initial, sofa.id, table.id)
  assert.equal(d.mm, 1653)
  assert.equal(d.centerMm, 3889.1)
  assert.deepEqual(d.from, [2750, 6200])
  assert.deepEqual(d.to, [4400, 6300])
  assert.equal(measure(initial, table.id, sofa.id).mm, d.mm)
  assert.equal(measure(initial, sofa.id, 'wall').mm, 0)
  assert.equal(measure(initial, table.id, '橱柜').mm, 545)
  assert.throws(() => measure(initial, table.id, table.id))
  assert.throws(() => measure(initial, sofa.id, 'missing'))
})
test('touch, penetration, containment and diagonal clearance', () => {
  const a = [rect(0, 0, 100, 100)]
  const touch = clearance(a, [rect(100, 10, 130, 90)])
  assert.equal(touch.collision, false)
  assert.equal(touch.mm, 0)
  assert.equal(clearance(a, [rect(130, 140, 170, 180)]).mm, 50)
  assert.ok(overlap(a, [rect(1, 1, 2, 2)]))
  assert.ok(overlap(a, [rect(99.99, 10, 130, 90)]))
})
test('rotated footprints distinguish bounding box corners from actual collisions', () => {
  const diamond = transform([rect(-100, -100, 100, 100)], { x: 0, y: 0, angle: 45 })
  const other = [rect(110, 110, 150, 150)]
  assert.equal(overlap(diamond, other), false)
  assert.ok(Math.abs(clearance(diamond, other).mm - (110 * Math.SQRT2 - 100)) < 1e-6)
  assert.equal(overlap(diamond, [rect(60, 60, 150, 150)]), true)
  const rotated = [
    { ...table, angle: 37 },
    { ...sofa, angle: 290 },
  ]
  assert.equal(measure(rotated, table.id, sofa.id).mm, measure(rotated, sofa.id, table.id).mm)
})
test('corner sofa recess is available, including after rotation', () => {
  const action = { op: 'add', key: 'chair', x: 1600, y: 6650 }
  const { next } = change(initial, [action])
  assert.equal(measure(next, sofa.id, next.at(-1).id).mm, 210)
  assert.throws(() => change(initial, [{ ...action, x: 1100 }]), /重叠/)
  const turned = footprint({ ...sofa, x: 0, y: 0, angle: 90 })
  assert.equal(overlap(turned, [rect(-600, 50, -300, 250)]), false)
})
test('door swing excludes the outer corner, includes the hinge, and can be cleared', () => {
  const door = fixtures[0].parts
  assert.equal(overlap(door, [rect(3600, 3100, 3690, 3200)]), false)
  assert.ok(overlap(door, [rect(2850, 3900, 2890, 3950)]))
  const issues = inspect(initial)
  assert.equal(issues.length, 1)
  assert.equal(issues[0].target, '儿童房门')
  const up = (dy) => change(initial, [{ id: desk.id, op: 'move', dx: 0, dy }]).next
  assert.throws(() => up(-99), /儿童房门/)
  assert.equal(inspect(up(-100)).length, 0)
  assert.equal(measure(up(-150), desk.id, '儿童房门').mm, 50)
})
test('open edge to the passage is not reported as a wall', () => {
  const d = measure(initial, sofa.id, 'top')
  assert.equal(d.mm, 1051.2)
  assert.deepEqual(d.to, [3800, 5250])
})
test('a preflight never commits even if the model tries to edit', async () => {
  const events = []
  const actions = [{ op: 'move', id: sofa.id, dx: 500, dy: 0 }]
  const calls = [
    ['get_layout', {}],
    ['edit_layout', { actions }],
    ['check_collisions', { actions }],
    ['measure_distance', { id: sofa.id, target: table.id }],
  ]
  const result = await chat(
    initial,
    [],
    '预检',
    null,
    (event) => events.push(event),
    async (messages, readOnly) => {
      assert.equal(readOnly, true)
      if (!calls.length) return { role: 'assistant', content: '已检查' }
      const [name, args] = calls.shift()
      return {
        role: 'assistant',
        tool_calls: [
          { id: String(calls.length), type: 'function', function: { name, arguments: JSON.stringify(args) } },
        ],
      }
    },
    true,
  )
  assert.equal(result.next, initial)
  assert.equal(result.log.length, 0)
  assert.ok(events.some((e) => e.failed))
  assert.ok(events.some((e) => e.tool === 'check_collisions'))
  assert.equal(events.at(-1).analysis.target, table.id)
})

test('bathroom objects support measurement but remain fixed', () => {
  const list = selectable(initial)
  assert.deepEqual(
    fixed.map((i) => i.key),
    ['bathtub', 'washbasin', 'toilet'],
  )
  assert.deepEqual(inspect(list), inspect(initial))
  for (const { id, key } of fixed) {
    assert.throws(() => change(list, [{ op: 'remove', id }]), /固定/)
    assert.throws(() => change(initial, [{ op: 'add', key, x: 2000, y: 7900 }]), /无效/)
  }
})
test('horizontal and vertical components belong to the shortest segment, including zero legs', () => {
  const [tub, sink, wc] = fixed.map((i) => i.id)
  for (const [a, b, x, y] of [
    [tub, wc, 100, 2200],
    [wc, tub, 100, 2200],
    [sink, wc, 0, 2500],
    [tub, sink, 50, 0],
    [sink, 'right', 150, 0],
    [wc, 'right', 0, 0],
  ]) {
    const d = measure(fixed, a, b)
    assert.deepEqual([d.horizontalMm, d.verticalMm], [x, y])
    assert.equal(d.mm, Math.round(Math.hypot(x, y) * 10) / 10)
  }
  const hit = measure(initial, desk.id, '儿童房门')
  assert.deepEqual([hit.horizontalMm, hit.verticalMm], [0, 0])
})
