import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, house, exportPlan } from '../server/api/drawing.js'
import { change, nodeFor } from '../shared/layouts/layout.js'
import { chat } from '../server/agent/agent.js'

const sofa = initial.find((i) => i.key === 'sofa')
const table = initial.find((i) => i.key === 'dining')
const move = { op: 'move', id: sofa.id, dx: 500, dy: 0 }
const rotate = { op: 'rotate', id: table.id, angle: 90 }
const add = { op: 'add', key: 'coffee', near: sofa.id, side: 'front', gap: 300 }

test('sample furniture round trips through world centre coordinates', () => {
  assert.equal(initial.length, 14)
  for (const item of initial) {
    const { x, y, rotation } = house.nodes[item.id]
    const node = nodeFor(item)
    assert.deepEqual([node.x, node.y, node.rotation], [x, y, rotation])
  }
})
test('relative placement uses new sofa position in the same batch', () => {
  const { next } = change(initial, [move, rotate, add])
  assert.deepEqual([next.at(-1).x, next.at(-1).y], [1950, 7675])
  const restored = change(next, [{ op: 'remove', id: next.at(-1).id }])
  assert.equal(restored.next.length, 14)
  assert.equal(sofa.x, 1450)
})
test('invalid operations and structure edits cannot change the drawing', () => {
  for (const action of [
    { op: 'remove', id: 'page_1' },
    { op: 'add', key: 'wall', x: 500, y: 500 },
    { ...move, dx: '0' },
    { ...move, dx: -1200 },
    { ...move, dx: 3200 },
  ]) {
    assert.throws(() => change(initial, [rotate, action]))
  }
  assert.equal(table.angle, 0)
})
test('reject additions in doors and kitchen equipment', () => {
  for (const [x, y] of [
    [3300, 3500],
    [6200, 8500],
  ])
    assert.throws(() => change(initial, [{ op: 'add', key: 'chair', x, y }]), /重叠/)
})
test('OpenCalque applies all operations and preserves walls', () => {
  const { next } = change(initial, [move, rotate, add, { op: 'remove', id: initial[0].id }])
  const { nodes } = JSON.parse(exportPlan(next))
  assert.equal(nodes[next.at(-1).id].name, '茶几')
  assert.equal(nodes[sofa.id].x, 650)
  assert.equal(nodes[table.id].rotation, 90)
  assert.equal(nodes[initial[0].id], undefined)
  for (const n of Object.values(house.nodes).filter((n) => n.type === 'wall'))
    assert.deepEqual(nodes[n.id], n)
})
test('agent gets validation feedback before retrying', async () => {
  const events = []
  const calls = [
    ['get_layout', {}],
    ['edit_layout', { actions: [{ ...move, dx: -500 }] }],
    ['edit_layout', { actions: [move] }],
  ]
  const result = await chat(
    initial,
    [],
    '移动沙发',
    null,
    (e) => events.push(e),
    async (messages) => {
      if (calls.length === 1) assert.match(messages.at(-1).content, /越过/)
      const [name, args] = calls.shift()
      return {
        role: 'assistant',
        tool_calls: [
          { id: String(calls.length), type: 'function', function: { name, arguments: JSON.stringify(args) } },
        ],
      }
    },
  )
  assert.equal(events[1].failed, true)
  assert.equal(result.log[0].x, 1950)
})
