import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { apply } from '../lib/index.js'
import { MemoryStore } from '../lib/storage.js'

function host(t, trust = () => undefined) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-lifecycle-api-'))
  const old = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  const routes = [], commands = []
  apply({ webServer: { register: route => { routes.push(route); return () => {} } }, connection: { requestRejection: trust }, commands: { register: command => commands.push(command) }, effect() {} })
  if (old === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = old
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const store = new MemoryStore(path.join(dir, 'contextpilot'))
  async function request(endpoint, method = 'GET', payload) {
    const req = new EventEmitter()
    req.url = '/dsh-contextpilot/api/' + endpoint; req.method = method
    const res = { statusCode: 0, body: '', writeHead(code) { this.statusCode = code }, end(body) { this.body = body?.toString() || '' } }
    const pending = routes.find(r => r.kind === 'prefix').handler(req, res)
    if (payload !== undefined) req.emit('data', Buffer.from(JSON.stringify(payload)))
    req.emit('end'); await pending
    return { status: res.statusCode, value: res.body ? JSON.parse(res.body) : null }
  }
  return { store, request, commands }
}

test('review API approves/rejects candidates and exposes safe lifecycle telemetry', async t => {
  const { store, request } = host(t)
  const candidate = store.queueCandidate({ project_id: 'A', content: '确认：数据库使用 PostgreSQL。', decision_key: '数据库' })
  assert.equal((await request('review?project=B')).value.candidates.length, 0)
  assert.equal((await request('review?project=A')).value.candidates[0].candidate_id, candidate.candidate_id)
  const approved = await request('review', 'POST', { candidate_id: candidate.candidate_id, action: 'approve' })
  assert.equal(approved.status, 200)
  assert.equal(store.snapshot().memories.length, 1)
  assert.equal((await request('review', 'POST', { candidate_id: candidate.candidate_id, action: 'invalid' })).status, 400)
  const rejected = store.queueCandidate({ project_id: 'A', content: 'confirmed: synthetic deployment constraint' })
  assert.equal((await request('review', 'POST', { candidate_id: rejected.candidate_id, action: 'reject' })).value.candidate.status, 'rejected')
  assert.equal(store.snapshot().memories.length, 1)
  assert.equal((await request('lifecycle')).value.estimated, true)
  const compatibility = (await request('status')).value.compatibility
  assert.equal(compatibility.contextHook, true)
  assert.equal(compatibility.nativeCommandInvocationVerified, true)
  const config = await request('config', 'POST', { auto_capture: 'off', auto_inject: false })
  assert.equal(config.value.config.auto_capture, 'off')
  assert.equal(config.value.config.auto_inject, false)
})

test('new review and imported-memory approval routes retain fail-closed HTTP trust', async t => {
  const { store, request } = host(t, () => { throw new Error('trust unavailable') })
  const candidate = store.queueCandidate({ project_id: 'A', content: '确认：数据库使用 PostgreSQL。' })
  for (const endpoint of ['review', 'memory/approve', 'config', 'lifecycle']) {
    assert.equal((await request(endpoint, 'POST', { candidate_id: candidate.candidate_id, action: 'approve' })).status, 503)
  }
  assert.equal(store.snapshot().memories.length, 0)
})

test('native command handlers bind receiving session project and return official CommandResult', async t => {
  const { store, commands } = host(t)
  store.associateSession('sa', { project_id: 'A', verified: true })
  store.addMemory({ project_id: 'B', content: 'shared database B' })
  const memory = commands.find(c => c.name === 'memory')
  const invocation = rawInput => ({ agent: { session: { id: 'sa' } }, rawInput })
  assert.equal((await memory.handler(invocation(' pin shared database A'))).kind, 'success')
  const result = await memory.handler(invocation(' search database'))
  assert.match(result.text, /database A/); assert.doesNotMatch(result.text, /database B/)
  store.queueCandidate({ project_id: 'A', content: 'confirmed: database pending A' })
  store.queueCandidate({ project_id: 'B', content: 'confirmed: database pending B' })
  assert.equal((await memory.handler(invocation(' forget database'))).kind, 'success')
  assert.equal(store.snapshot().memories[0].project_id, 'B')
  assert.deepEqual(store.snapshot().review_queue.map(item => item.project_id), ['B'])
  const foreignId = store.snapshot().memories[0].memory_id
  store.importData({ memories: [], review_queue: [{ candidate_id: 'foreign-claim-A', project_id: 'A', content: 'forged candidate provenance', memory_id: foreignId }] })
  assert.equal((await memory.handler(invocation(' forget forged candidate'))).kind, 'success')
  assert.ok(store.snapshot().memories.some(item => item.memory_id === foreignId), 'imported candidate provenance cannot delete project B')
  store.importData({ memories: [], review_queue: [{ candidate_id: 'direct-forged-A', project_id: 'A', content: 'another pending candidate', memory_id: foreignId }] })
  store.deleteMemories('direct-forged-A')
  assert.ok(store.snapshot().memories.some(item => item.memory_id === foreignId), 'global candidate deletion also treats provenance as data')
  // Even a candidate identity collision cannot bypass native receiving-project scope.
  const archive = store.archive({ project_id: 'B', memory_id: foreignId, text: 'project B original payload' })
  store.recordCompression({ project_id: 'B', memory_id: foreignId, beforeTokens: 1, afterTokens: 1, savedTokens: 0 })
  store.importData({ memories: [], review_queue: [{ candidate_id: foreignId, project_id: 'A', content: 'collision candidate' }] })
  assert.equal((await memory.handler(invocation(' forget collision candidate'))).kind, 'success')
  assert.ok(store.snapshot().memories.some(item => item.memory_id === foreignId))
  assert.ok(store.exportData().archive_contents.some(item => item.archive_id === archive.archive_id))
  assert.equal(store.snapshot().compression_log.length, 1)
  store.importData({ memories: [], review_queue: [{ candidate_id: archive.archive_id, project_id: 'A', content: 'archive identity collision' }] })
  assert.equal((await memory.handler(invocation(' forget archive identity collision'))).kind, 'success')
  assert.ok(store.exportData().archive_contents.some(item => item.archive_id === archive.archive_id))
  assert.equal((await memory.handler({ agent: { session: { id: 'unknown' } }, rawInput: ' pin must fail' })).kind, 'error')
})
