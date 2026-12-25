import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, selectable } from '../server/api/drawing.js'
import { change } from '../shared/layouts/layout.js'
import { chat } from '../server/agent/agent.js'
import {
  buildGrid,
  buildTraffic,
  COLS,
  ROWS,
  STEP,
  findPath,
  options,
  simulate,
  summary,
  traffic,
  reachable,
} from '../shared/simulation/simulation.js'

const items = selectable(initial),
  grid = buildGrid(items)
const index = (x, y) => (y / STEP) * COLS + x / STEP
const run = (settings) => simulate(items, settings, grid)

test('raster distinguishes openings, wall faces, fixed fixtures and sofa recess', () => {
  assert.equal(grid[index(2500, 4000)], 0)
  assert.equal(grid[index(3300, 4000)], 400)
  assert.ok(Math.abs(grid[index(4300, 4000)] - Math.hypot(330, 50)) < 1e-6) // 40 mm leaf
  assert.equal(grid[index(6000, 3300)], 0)
  assert.equal(grid[index(2000, 6800)], 600)
  assert.equal(grid[index(6650, 8500)], 0)
})
test('A* does not cut a closed diagonal, skip doors or cross obstacles', () => {
  const blocked = new Float64Array(COLS * ROWS)
  const start = index(2000, 1000),
    end = start + COLS + 1
  blocked[start] = blocked[end] = 500
  assert.deepEqual(findPath(blocked, start, end, 500), [])
  for (const p of run().profiles)
    for (const route of p.routes) {
      for (let i = 0; i < route.cells.length; i++) {
        const cell = route.cells[i]
        assert.ok(grid[cell] >= p.width / 2)
        if (i) {
          const delta = cell - route.cells[i - 1]
          assert.ok([1, COLS, COLS - 1, COLS + 1].includes(Math.abs(delta)))
          if (Math.abs(delta) !== 1 && Math.abs(delta) !== COLS) {
            const dy = Math.sign(delta) * COLS
            assert.ok(grid[cell - dy] >= p.width / 2 && grid[route.cells[i - 1] + dy] >= p.width / 2)
          }
        }
      }
    }
  const [walk] = run({ scene: 'custom' }).routes
  assert.ok(walk.points.some(([x, y]) => y === 4000 && x > 2850 && x < 3700))
  assert.ok(walk.points.some(([x, y]) => y === 4000 && x > 3950 && x < 4700))
})
test('night trips respect the 750 mm bathroom door, distinguish door sweep and entry reachability', () => {
  const night = run({ scene: 'night', width: 800 })
  assert.deepEqual(
    night.profiles.map((p) => p.passed),
    [3, 3, 0],
  )
  assert.ok(night.issues.some((m) => m.includes('儿童房门')))
  assert.equal(night.meters, 0)
  assert.equal(traffic(night).peak, null)
  assert.equal(reachable(grid, 800)[index(4750, 2500)], 0)
  assert.equal(reachable(grid, 500)[index(4750, 2500)], 1)
})
test('larger clearance blocks kitchen trips until the table moves, without changing original layout', () => {
  const before = run({ width: 650 })
  assert.equal(before.passed, 6)
  assert.equal(before.tripsOk, 32)
  const table = initial.find((i) => i.key === 'dining')
  const { next } = change(initial, [{ op: 'move', id: table.id, dx: 0, dy: -250 }])
  const after = simulate(selectable(next), { width: 650 })
  assert.equal(after.passed, 8)
  assert.equal(after.tripsOk, 48)
  assert.equal(table.y, 6750)
  assert.notDeepEqual(traffic(before).field, traffic(after).field)
})
test('heat scales by frequency, excludes fixtures and disappears with missing destinations', () => {
  const a = run({ scene: 'custom', from: 'sofa', to: 'table', frequencies: [4] })
  const h = traffic(a)
  assert.equal(h.max, 4)
  assert.equal(h.field[index(4900, 6600)], 0)
  assert.equal(h.field[index(1400, 5800)], 0)
  const missing = items.filter((i) => i.key !== 'dining')
  const b = simulate(missing, { scene: 'custom', from: 'sofa', to: 'table' })
  assert.equal(b.passed, 0)
  assert.match(b.routes[0].reason, /缺少设施/)
  assert.equal(traffic(b).max, 0)
})
test('only supported widths, endpoints, scenarios and bounded route weights are accepted', () => {
  for (const conf of [
    { view: 'eval' },
    { width: -1 },
    { from: 'entry', to: 'entry' },
    { scene: 'constructor' },
    { scene: 'night', frequencies: [2, -1, 4] },
    { frequencies: [2] },
  ])
    assert.throws(() => options(conf))
})
test('the model receives compact read-only simulation metrics matching client settings', async () => {
  const context = { scene: 'party', width: 650, view: 'heat', frequencies: [10, 3, 4, 5, 6] }
  const expected = summary(run(context))
  const events = []
  let count = 0
  const reply = await chat(
    initial,
    [],
    '分析当前热力图',
    null,
    (e) => events.push(e),
    async (messages) => {
      if (count === 2) {
        assert.deepEqual(JSON.parse(messages.at(-1).content), expected)
        return { role: 'assistant', content: '已完成模拟' }
      }
      count++
      return {
        role: 'assistant',
        tool_calls: [
          {
            id: String(count),
            type: 'function',
            function: {
              name: count === 1 ? 'get_layout' : 'simulate_life',
              arguments: count === 1 ? '{}' : '{"scene":"party","view":"heat"}',
            },
          },
        ],
      }
    },
    true,
    context,
  )
  assert.equal(reply.next, initial)
  assert.equal(events.at(-1).analysis.settings.width, 650)
  assert.equal(reply.log.length, 0)
})

test('animated traffic and entry flood reproduce the static layers', () => {
  for (const width of [500, 650, 800]) {
    const result = simulate(items, { width })
    const frames = Array.from({ length: 120 }, () => [])
    buildTraffic(result, (i, weight, t) => {
      assert.ok(t >= 0 && t <= 1)
      frames[Math.min(119, Math.floor(t * 120))].push([i, weight])
    })
    const field = new Float32Array(result.grid.length)
    for (const frame of frames) for (const [i, weight] of frame) field[i] += weight
    const expected = traffic(result).field
    // Parallel arrivals can reorder Float32 additions at shared cells.
    assert.ok(field.every((value, i) => Math.abs(value - expected[i]) <= 1e-6 * expected[i]))
    const first = new Set(frames[0].map(([i]) => i))
    for (const route of result.routes.filter((r) => !r.reason)) assert.ok(first.has(route.cells[0]))
    const seen = new Uint8Array(field.length)
    reachable(result.grid, width, (i) => { seen[i] = 1 })
    assert.deepEqual(seen, reachable(result.grid, width))
  }
})
