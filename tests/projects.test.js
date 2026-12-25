import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { createAppServer } from '../server/api/server.js'
import { initial, selectable, exportPlan, house, fixed } from '../server/api/drawing.js'
import { project, changedIds, readPreview } from '../shared/layouts/projects.js'
import { readProject } from '../server/api/import.js'
import { change } from '../shared/layouts/layout.js'
import { options, simulate, traffic } from '../shared/simulation/simulation.js'

const original = selectable(initial)
const table = initial.find((i) => i.key === 'dining')
const settings = options({
  width: 705,
  speed: 0.7,
  heatLimit: 20,
  heatMode: 'absolute',
  scene: 'night',
  doorAngles: { 卫生间门: 70 },
  rules: { bed: 750 },
  frequencies: [5, 6, 7],
})
const actions = [
  { op: 'move', id: table.id, dx: 0, dy: -250 },
  { op: 'add', key: 'coffee', x: 2000, y: 7800, angle: 25 },
]
const next = change(initial, actions).next
const edited = selectable(next)
const serialize = (value) => JSON.parse(JSON.stringify(value))

test('project preserves all simulation parameters and restores canonical bathroom nodes', () => {
  const doc = serialize(project(edited, settings))
  assert.equal(doc.items.length, next.length)
  assert.deepEqual(readProject(doc), { items: edited, settings })
  assert.deepEqual(changedIds(original, edited).sort(), [table.id, next.at(-1).id].sort())
  assert.deepEqual(changedIds(edited, original).sort(), [table.id, next.at(-1).id].sort())
  assert.deepEqual(changedIds(edited, serialize(edited)), [])
})

test('round trip OpenCalque with rotation, addition, removal and immutable structure', () => {
  const list = next.filter((i) => i.key !== 'night')
  const doc = JSON.parse(exportPlan(list))
  assert.deepEqual(readProject(doc).items, selectable(list))
  const wall = Object.values(doc.nodes).find((n) => n.type === 'wall')
  wall.x = 9999
  assert.throws(() => readProject(doc), /三居室/)
  assert.throws(() => readProject({ ...house, nodes: {} }))
})

test('reject corrupt projects, replacement fixtures and unsupported settings', () => {
  const doc = project(edited, settings)
  for (const bad of [
    null,
    {},
    { ...doc, version: 9 },
    { ...doc, items: [fixed[0]] },
    { ...doc, items: [{ ...table, x: 0 }] },
    { ...doc, items: [{ ...table, id: 'page_1' }] },
  ])
    assert.throws(() => readProject(bad))
  for (const bad of [
    { width: 499 },
    { width: 1201 },
    { width: 600.75 },
    { speed: 0 },
    { speed: '1' },
    { heatLimit: 0 },
    { heatLimit: 501 },
  ])
    assert.throws(() => readProject({ ...doc, settings: { ...settings, ...bad } }))
})

test('custom diameter participates in pressure tests, pace changes duration and heat limit changes the scale', () => {
  const fast = simulate(original, { ...settings, speed: 1.4, width: 600 })
  const slow = simulate(original, { ...settings, width: 600 }, fast.grid)
  assert.deepEqual(
    slow.profiles.map((p) => p.width),
    [500, 600, 650, 800],
  )
  assert.ok(slow.seconds > 0)
  assert.ok(Math.abs(slow.seconds - fast.seconds * 2) <= 1)
  assert.equal(fast.meters, slow.meters)
  assert.equal(traffic(slow).limit, 20)
})

test('manual edits, imports, confirmation and undo are atomic in the HTTP session', async (t) => {
  const credentials = { username: 'test', password: crypto.randomUUID() }
  const server = createAppServer({ AUTH_USER: credentials.username, AUTH_PASSWORD: credentials.password })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const login = await fetch('http://127.0.0.1:' + server.address().port + '/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(credentials),
  })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const session = crypto.randomUUID()
  const send = async (path, data = {}, status = 200) => {
    const r = await fetch('http://127.0.0.1:' + server.address().port + '/' + path, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ session, ...data }),
    })
    assert.equal(r.status, status)
    return r.json()
  }
  const other = crypto.randomUUID()
  assert.deepEqual((await send('state', { session: other, resume: next })).items, edited)
  assert.deepEqual((await send('state', { session: other, resume: initial })).items, edited)
  await send('state', { session: crypto.randomUUID(), resume: [fixed[0]] }, 400)
  await send('edit', { actions: [actions[0], { op: 'remove', id: fixed[0].id }] }, 400)
  assert.equal((await send('state')).canUndo, false)
  const manual = await send('edit', { actions: [actions[0]] })
  assert.deepEqual(manual.previous, original)
  assert.equal(manual.items.find((i) => i.id === table.id).y, 6500)
  await send('edit', { actions: [{ op: 'move', id: table.id, x: 200, y: 200 }] }, 400)
  await send('import', { document: { format: 'bad' } }, 400)
  const trial = await send('import', { document: project(edited, settings) })
  assert.deepEqual(trial.items, edited)
  assert.deepEqual((await send('state')).items, manual.items)
  // An older tab still holding the original plan cannot overwrite the latest edit.
  const conflict = await send('apply', { resume: initial, items: next }, 409)
  assert.match(conflict.error, /刷新/)
  await send('undo', { resume: initial }, 409)
  assert.deepEqual((await send('state')).items, manual.items)
  const applied = await send('apply', {
    resume: manual.items.filter((i) => !i.fixed),
    items: trial.items.filter((i) => !i.fixed),
  })
  assert.deepEqual(applied.previous, manual.items)
  assert.deepEqual(applied.items, edited)
  assert.deepEqual((await send('undo')).items, manual.items)
  assert.deepEqual((await send('undo')).items, original)
})

test('restore only a matching candidate, never substitute the preview for the applied plan', () => {
  const session = crypto.randomUUID()
  const preview = { items: edited, settings }
  const write = (data) => JSON.stringify({ session, base: original, preview: data })
  const cached = write(preview)
  assert.deepEqual(readPreview(cached, session, original), preview)
  assert.equal(readPreview(cached, session, edited), null)
  assert.equal(readPreview(cached, crypto.randomUUID(), original), null)
  for (const raw of [
    '{',
    null,
    write({ items: [{}] }),
    write({ ...preview, settings: { width: 1 } }),
    write({ ...preview, optimization: {} }),
  ]) {
    assert.equal(readPreview(raw, session, original), null)
  }
})
