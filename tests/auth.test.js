import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createAppServer } from '../server/api/server.js'

test('missing credentials prevent startup', () => {
  assert.throws(() => createAppServer({}), /AUTH_PASSWORD/)
})

test('workspace requires a live login even with a valid project id', async t => {
  const credentials = { username: 'demo', password: crypto.randomUUID() }
  const server = createAppServer({
    AUTH_USER: credentials.username, AUTH_PASSWORD: credentials.password, NODE_ENV: 'production',
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const post = (path, data, cookie = '') => fetch(base + path, {
    method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  })
  const project = { session: crypto.randomUUID() }
  for (const path of ['/state', '/chat', '/export', '/floor-chat', '/day', '/edit'])
    assert.equal((await post(path, project)).status, 401)
  for (const path of ['/plan.json', '/assets/index.js', '/auth/session'])
    assert.equal((await fetch(base + path)).status, 401)
  assert.equal((await post('/auth/login', {})).status, 401)
  const login = await post('/auth/login', credentials)
  const header = login.headers.get('set-cookie')
  assert.match(header, /HttpOnly; SameSite=Lax; Max-Age=43200; Secure/)
  const cookie = header.split(';')[0]
  assert.equal((await post('/state', project, cookie)).status, 200)
  assert.equal((await post('/auth/logout', {}, cookie)).status, 200)
  assert.equal((await post('/state', project, cookie)).status, 401)
  for (let i = 0; i < 8; i++) assert.equal((await post('/auth/login', {})).status, 401)
  assert.equal((await post('/auth/login', credentials)).status, 429)
})
