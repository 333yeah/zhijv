import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, selectable, restorePlan, fixed } from '../server/api/drawing.js'
import { change } from '../shared/layouts/layout.js'
import { simulate, traffic, options, HEAT_LIMIT, buildGrid } from '../shared/simulation/simulation.js'
import { doorStates, usageZones } from '../shared/simulation/spatial.js'
import { chat } from '../server/agent/agent.js'

const items = selectable(initial)
const table = initial.find((i) => i.key === 'dining')
const desk = initial.find((i) => i.key === 'desk')
const move = (item, dy) => [{ op: 'move', id: item.id, dx: 0, dy }]
const after = (item, dy) => selectable(change(initial, move(item, dy)).next)
const context = { width: 650 }
test('the 545 mm aisle reports both obstacles, and opens at exactly 650 mm in the example', () => {
  const before = simulate(items, context),
    narrow = simulate(after(table, -104), context),
    exact = simulate(after(table, -105), context)
  const gap = before.routes[5].pinch
  assert.deepEqual(gap.pair, ['橱柜', '六人餐桌'])
  assert.equal(gap.mm, 545)
  assert.equal(gap.deficit, 105)
  assert.equal(narrow.routes[5].pinch.deficit, 1)
  assert.equal(narrow.tripsOk, 32)
  assert.equal(exact.routes[5].gap.mm, 650)
  assert.equal(exact.tripsOk, 48)
  assert.ok(exact.quality.score > before.quality.score)
  assert.deepEqual(
    before.quality.factors.map((f) => f.max),
    [30, 25, 20, 15, 10],
  )
})
test('a desk restricts swing, and a manually closed bathroom blocks night paths even with an old grid', () => {
  const child = (doors) => doors.find((d) => d.name === '儿童房门')
  const door = child(doorStates(items))
  assert.equal(door.obstacle, '书桌')
  assert.ok(door.angle > 60 && door.angle < 61)
  assert.equal(child(doorStates(after(desk, -150))).angle, 90)
  const grid = buildGrid(items)
  const closed = simulate(items, { scene: 'night', doorAngles: { 卫生间门: 0 } }, grid)
  assert.equal(closed.passed, 0)
  assert.equal(closed.routes[0].pinch.mm, 0)
  assert.deepEqual(closed.routes[0].pinch.pair, ['卫生间门', '门框'])
  assert.equal(closed.quality.factors[2].points, 0)
  assert.equal(simulate(items, { scene: 'night' }, grid).passed, 3)
})
test('furniture operation zones rotate, flag soft conflicts and respect adjustments', () => {
  const zone = usageZones(items, doorStates(items))
  assert.equal(zone.filter((z) => z.id === table.id && z.hits.includes('橱柜')).length, 2)
  const next = after(table, -250)
  assert.equal(
    usageZones(next, doorStates(next)).filter((z) => z.id === table.id && z.hits.includes('橱柜')).length,
    0,
  )
  const wardrobe = zone.find((z) => z.name === '衣柜')
  assert.equal(Math.round(Math.max(...wardrobe.poly.map((p) => p[0]))), 1550)
  const settings = options({ rules: { dining: 500 } })
  assert.equal(
    usageZones(items, [], settings.rules).filter((z) => z.id === table.id && z.hits.includes('橱柜')).length,
    0,
  )
  const sofa = initial.find((i) => i.key === 'sofa')
  const coffee = change(initial, [{ op: 'add', key: 'coffee', near: sofa.id, side: 'front', gap: 300 }]).next
  assert.ok(usageZones(coffee, []).some((z) => z.id === sofa.id && z.hits.includes('茶几')))
})
test('the heat field is unchanged by absolute scale and retains values above saturation', () => {
  const grid = buildGrid(items)
  const r = simulate(items, { scene: 'custom', frequencies: [75] }, grid)
  const abs = traffic({ ...r, heatMode: 'absolute' })
  assert.equal(abs.limit, HEAT_LIMIT)
  assert.equal(abs.max, 75)
  assert.equal(traffic(r).limit, 75)
  assert.deepEqual(abs.field, traffic(r).field)
  for (const c of [
    { doorAngles: { 卫生间门: 91 } },
    { doorAngles: { 门: 0 } },
    { rules: { desk: 0 } },
    { heatMode: 'auto' },
  ])
    assert.throws(() => options(c))
})
test('snapshots cannot replace fixed nodes, change catalogue types, duplicate ids or bypass geometry', () => {
  assert.deepEqual(restorePlan(initial), initial)
  assert.deepEqual(restorePlan([]), [])
  for (const row of [
    fixed[0],
    { ...table, key: 'bed' },
    { ...table, id: 'page_1' },
    { ...table, x: 0 },
    { ...table, angle: '90' },
    { ...table, key: 'constructor' },
  ])
    assert.throws(() => restorePlan([row]))
  assert.throws(() => restorePlan([...initial, table]))
  assert.throws(() =>
    restorePlan([...initial, { id: 'j_abcd1234', key: 'chair', angle: 0, x: table.x, y: table.y }]),
  )
})
test('a model trial returns two simulations with the same settings, keeps the original and uses computed conclusions', async () => {
  const events = []
  const calls = [
    ['get_layout', {}],
    ['check_collisions', { actions: move(table, -250), width: 650 }],
  ]
  const output = await chat(
    initial,
    [],
    '试摆',
    null,
    (e) => events.push(e),
    async (messages) => {
      if (!calls.length) {
        const { before, after } = JSON.parse(messages.at(-1).content)
        assert.deepEqual([before.tripsOk, after.tripsOk], [32, 48])
        assert.equal(before.quality.warnings - after.quality.warnings, 2)
        assert.equal(after.pressure.length, 3)
        return { role: 'assistant', content: '错误推断' }
      }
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
  assert.match(output.reply, /32 → 48/)
  assert.match(output.reply, /共同可达 32 次，累计步行 217.2 → 217 m/)
  assert.doesNotMatch(output.reply, /错误推断/)
  assert.equal(output.next, initial)
  const { preview } = events.at(-1)
  assert.equal(preview.settings.width, 650)
  assert.equal(restorePlan(preview.items.filter((i) => !i.fixed)).find((i) => i.id === table.id).y, 6500)
  assert.equal(table.y, 6750)
})
