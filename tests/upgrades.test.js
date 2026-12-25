import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { initial, selectable } from '../server/api/drawing.js'
import { readProject } from '../server/api/import.js'
import { recordVersions, readVersions, project } from '../shared/layouts/projects.js'
import { options, simulate, summary } from '../shared/simulation/simulation.js'
import { runCrowd } from '../shared/simulation/crowd.js'
import { analyzePath, externalGrid, moveInPlan } from '../shared/layouts/external.js'
import { crossCheck } from '../server/agent/optimizer.js'
import { runSearch } from '../server/agent/search-worker.js'
import { chat } from '../server/agent/agent.js'
import { compareRoutes } from '../shared/planning/comparison.js'

test('bind a specific one of two identical nightstands and flag a removed object without remapping', () => {
  const items = selectable(initial)
  const [a, b] = initial.filter((i) => i.key === 'night')
  const run = (item) =>
    options({
      scene: 'custom',
      from: 'item:' + item.id,
      to: 'bath',
      priority: 0,
      maxDetour: 3,
      people: 3,
      interval: 5,
    })
  const r = simulate(items, run(a))
  const other = simulate(items, run(b), r.grid)
  assert.notDeepEqual(r.routes[0].ends[0], other.routes[0].ends[0])
  assert.equal(other.routes[0].reason, '')
  const saved = readProject(project(items, run(b)))
  assert.deepEqual(saved.settings, run(b))
  const missing = simulate(
    items.filter((i) => i.id !== b.id),
    run(b),
  )
  assert.match(missing.routes[0].reason, /已移除/)
  assert.equal(missing.tripsOk, 0)
  assert.equal(compareRoutes(other, missing).lost.length, 1)
})
test('priority detour is checked independently when the scene total decreases', () => {
  const make = (m, n) => [
    {
      scene: 'daily',
      profiles: [500, 650].map((width) => ({
        width,
        passed: 2,
        routes: [
          { name: 'A', count: 1, meters: width === 500 ? 10 : m },
          { name: 'B', count: 3, meters: n },
        ],
      })),
    },
  ]
  const base = make(10, 10),
    trial = make(10.31, 9)
  assert.ok(crossCheck(base, trial))
  const settings = options({ priority: 0, maxDetour: 3 })
  assert.equal(crossCheck(base, trial, settings), null)
  assert.equal(crossCheck(base, make(10.3, 9), settings)[1].priority.after, 10.3)
  for (const invalid of [
    { priority: -1 },
    { scene: 'custom', priority: 1 },
    { maxDetour: 51 },
    { people: 1 },
    { interval: 61 },
    { from: 'item:fake' },
  ])
    assert.throws(() => options(invalid))
})
test('aborting the model never starts offline fallback or changes the drawing', async () => {
  const c = new AbortController(),
    events = []
  await assert.rejects(
    chat(
      initial,
      [],
      '帮我改善这个家的通行体验',
      null,
      (e) => events.push(e),
      async () => {
        c.abort()
        throw Error('disconnected')
      },
      true,
      {},
      c.signal,
    ),
    { name: 'AbortError' },
  )
  assert.equal(events.length, 0)
})
test('stop a real search worker after its first simulation, without delivering a late recommendation', async () => {
  const c = new AbortController()
  const progress = []
  await assert.rejects(
    runSearch(
      initial,
      {},
      {},
      (e) => {
        if (e.tested) {
          progress.push(e.tested)
          c.abort()
        }
      },
      c.signal,
    ),
    { name: 'AbortError' },
  )
  assert.deepEqual(progress, [1])
})
test('automatic versions retain all candidates and settings, deduplicate adjacent snapshots and cap storage', () => {
  const db = new Map(),
    storage = { getItem: (k) => db.get(k), setItem: (k, v) => db.set(k, v) }
  const row = (n) => ({ name: '方案' + n, settings: options({ width: 500 + n }), items: selectable(initial) })
  for (let i = 0; i < 43; i++) recordVersions(storage, [row(i)])
  recordVersions(storage, [row(42)])
  assert.equal(readVersions(storage).length, 40)
  assert.equal(readVersions(storage).at(-1).name, '方案3')
  recordVersions(storage, [row(46), row(45), row(44), row(42)])
  assert.deepEqual(
    readVersions(storage)
      .slice(0, 4)
      .map((v) => v.settings.width),
    [546, 545, 544, 542],
  )
})
test('head-on walkers yield without overlap, while staggered departures avoid waiting', () => {
  const route = {
    points: [
      [0, 0],
      [4000, 0],
    ],
    name: 'A → B',
  }
  const opts = { routes: [route], width: 500, people: 2, speed: 1, interval: 0 }
  const sim = runCrowd(opts)
  assert.ok(sim.wait > 0 && sim.delayed === 1)
  assert.equal(runCrowd({ ...opts, interval: 5 }).wait, 0)
  assert.equal(runCrowd({ ...opts, routes: [{ ...route, reason: '受阻' }] }).walkers.length, 0)
  const cross = runCrowd({
    ...opts,
    routes: [
      route,
      {
        points: [
          [2000, -2000],
          [2000, 2000],
        ],
        name: 'C → D',
      },
    ],
  })
  assert.ok(cross.wait > 0)
  const [a, b] = cross.walkers
  for (const [i, pt] of a.frames.entries()) {
    const q = b.frames[i + a.start - b.start]
    if (q) assert.ok(Math.hypot(pt[0] - q[0], pt[1] - q[1]) >= 500)
  }
  const report = summary(simulate(selectable(initial), { view: 'crowd', people: 4, interval: 3 }))
  assert.equal(report.crowd.people, 4)
  assert.equal(report.crowd.interval, 3)
})
const sample = () => JSON.parse(readFileSync('docs/two-room.opencalque'))
test('independent OpenCalque geometry and door widths determine routes, edits are collision checked', () => {
  const { external: p } = readProject(sample())
  assert.deepEqual([p.width, p.height, p.rooms.length, p.doors.length], [8400, 5200, 2, 2])
  const grid = externalGrid(p)
  const run = (w) => analyzePath(grid, [1800, 2900], [6400, 2700], w)
  assert.equal(run(650).meters, 4.83)
  assert.ok(run(750).points.length)
  assert.equal(run(800).reason, '通道受阻')
  const item = p.furniture.at(-1)
  const moved = moveInPlan(p, item.id, 2500, 4150)
  assert.notDeepEqual(moved.furniture.at(-1).parts, item.parts)
  assert.throws(() => moveInPlan(p, item.id, 4600, 2500), /冲突/)
  assert.throws(() => moveInPlan(p, item.id, 7000, 1300), /冲突/)
})
test('reject invalid or unsupported imported structures and report skipped symbols', () => {
  const d = sample()
  const wall = Object.values(d.nodes).find((n) => n.type === 'wall')
  wall.b.y += 100
  assert.throws(() => readProject(d), /墙体/)
  wall.b.y -= 100
  delete d.nodes[wall.id]
  assert.throws(() => readProject(d), /闭合/)
  const doc = sample()
  doc.nodes.extra = { id: 'extra', type: 'parametric', kind: 'custom.svg', parent: 'page_1', x: 100, y: 100 }
  assert.deepEqual(readProject(doc).external.ignored, ['custom.svg'])
  assert.throws(() => readProject({ ...doc, unit: 'm' }))
})
