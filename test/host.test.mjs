import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { apply, name } from '../lib/index.js'

test('host entry registers dashboard, API and commands without private hooks', () => {
  const oldHome = process.env.DSH_HOME
  process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpilot-home-'))
  const routes = []
  const commands = []
  const ctx = {
    webServer: { register(route) { routes.push(route); return () => {} } },
    connection: { requestRejection() { return undefined } },
    commands: { register(command) { commands.push(command) } },
    effect(fn) { fn() },
    logger: { info() {}, warn() {} }
  }
  apply(ctx)
  assert.equal(name, 'dsh-contextpilot')
  assert.ok(routes.some((route) => route.path === '/dsh-contextpilot'))
  assert.ok(routes.some((route) => route.kind === 'prefix' && route.path === '/dsh-contextpilot'))
  assert.deepEqual(commands.map((command) => command.name), ['context', 'memory'])
  if (oldHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = oldHome
})

test('API accepts an explicit messages array and returns an estimated result', async () => {
  const oldHome = process.env.DSH_HOME
  process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpilot-home-'))
  const routes = []
  const ctx = { webServer: { register(route) { routes.push(route); return () => {} } }, connection: { requestRejection() {} }, commands: { register() {} }, effect() {}, logger: { info() {}, warn() {} } }
  const original = routes
  const { apply: load } = await import('../lib/index.js?api-test=' + Date.now())
  load(ctx)
  const api = original.find((route) => route.kind === 'prefix')
  const req = new EventEmitter(); req.url = '/dsh-contextpilot/api/compact'; req.method = 'POST'
  const response = { statusCode: 0, headers: {}, body: '', writeHead(code, headers) { this.statusCode = code; this.headers = headers }, end(body) { this.body = body?.toString() || '' } }
  const promise = api.handler(req, response)
  req.emit('data', Buffer.from(JSON.stringify({ messages: [{ role: 'user', content: 'keep' }] })))
  req.emit('end')
  await promise
  assert.equal(response.statusCode, 200)
  const body = JSON.parse(response.body)
  assert.equal(body.messages[0].content, 'keep')
  assert.equal(body.estimated, true)
  if (oldHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = oldHome
})
