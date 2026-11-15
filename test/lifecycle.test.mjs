import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { MemoryStore } from '../lib/storage.js'
import { LifecycleController, resolveProject, installLifecycle } from '../lib/lifecycle.js'

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contextpilot-lifecycle-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const store = new MemoryStore(path.join(dir, 'data'))
  const controller = new LifecycleController(store)
  return { store, controller, dir }
}
const input = (text, id = 'message-1', source = 'user') => ({ role: 'user', id, content: text, source: { kind: source } })
const bind = (controller, session, project) => controller.associate(session, { project_id: project, verified: true })

test('automatic retrieval isolates projects, requires task relevance and handles unknown scope', async t => {
  const { store, controller } = fixture(t)
  store.addMemory({ project_id: 'A', content: 'Database decision: PostgreSQL for invoices' })
  store.addMemory({ project_id: 'B', content: 'Database decision: SQLite for invoices' })
  bind(controller, 'sa', 'A'); bind(controller, 'sb', 'B')
  assert.match((await controller.prepare('sa', [input('Database invoices?')])).text, /PostgreSQL/)
  assert.doesNotMatch((await controller.prepare('sb', [input('Database invoices?')])).text, /PostgreSQL/)
  assert.equal((await controller.prepare('sa', [input('unrelated astronomy')])).text, '')
  assert.equal((await controller.prepare('unknown', [input('Database')])).text, '')
})

test('persistent session associations, parallel requests and resume keep identities', async t => {
  const { store, controller } = fixture(t)
  bind(controller, 'sa', 'A'); bind(controller, 'sb', 'B')
  store.addMemory({ project_id: 'A', content: 'database alpha decision' })
  store.addMemory({ project_id: 'B', content: 'database beta decision' })
  const restored = new LifecycleController(new MemoryStore(store.dataDir))
  const [a, b] = await Promise.all([restored.prepare('sa', [input('database')]), restored.prepare('sb', [input('database')])])
  assert.match(a.text, /alpha/); assert.doesNotMatch(a.text, /beta/)
  assert.match(b.text, /beta/); assert.doesNotMatch(b.text, /alpha/)
  const external = new MemoryStore(store.dataDir)
  external.associateSession('sa', { project_id: 'B', verified: true })
  assert.equal((await controller.prepare('sa', [input('database')])).text, '', 'persisted mapping cannot override the live verified Workspace')
})

test('budget includes reference boundary, input is immutable, cached retry is stable', async t => {
  const { store, controller } = fixture(t)
  bind(controller, 'sa', 'A')
  store.addMemory({ project_id: 'A', content: 'database decision {{literal}} ' + 'reference '.repeat(150) })
  const messages = Object.freeze([Object.freeze(input('database decision'))])
  const before = structuredClone(messages)
  const a = await controller.prepare('sa', messages)
  assert.deepEqual(messages, before)
  assert.deepEqual((await controller.prepare('sa', messages)).text, a.text)
  assert.match(a.text, /Historical reference/)
  assert.ok(a.tokens <= store.config().max_context_tokens)
  store.updateConfig({ max_context_tokens: 10 })
  assert.equal((await controller.prepare('sa', messages)).text, '')
})

test('delete, update, reset and external process writes invalidate snapshots', async t => {
  const { store, controller } = fixture(t)
  bind(controller, 'sa', 'A')
  const memory = store.addMemory({ project_id: 'A', content: 'database alpha' })
  await controller.prepare('sa', [input('database')])
  store.updateMemory(memory.memory_id, { content: 'database beta' })
  assert.equal(controller.context('sa'), '')
  assert.match((await controller.prepare('sa', [input('database')])).text, /beta/)
  const other = new MemoryStore(store.dataDir)
  other.deleteMemories('database beta')
  assert.equal(controller.context('sa'), '')
  assert.equal((await controller.prepare('sa', [input('database')])).text, '')
  store.reset()
  assert.equal(controller.context('sa'), '')
})

test('review captures only explicit successful human facts, dedupes and approves', async t => {
  const { store, controller } = fixture(t)
  bind(controller, 'sa', 'A')
  const human = input('确认：数据库使用 PostgreSQL。', 'human-1')
  controller.event('sa', { type: 'turn/start', data: { turn: 1 } })
  controller.event('sa', { type: 'user/message', data: human })
  controller.event('sa', { type: 'user/message', data: input('确认：数据库使用 WRONG。', 'generated', 'runtime-context') })
  controller.event('sa', { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
  await controller.drain()
  assert.equal(store.snapshot().review_queue.length, 1)
  assert.equal(store.snapshot().memories.length, 0)
  const pending = store.snapshot().review_queue[0]
  assert.equal(pending.session_id, 'sa'); assert.equal(pending.message_id, 'human-1')
  controller.capture('sa', [human]); await controller.drain()
  assert.equal(store.snapshot().review_queue.length, 1)
  store.review(pending.candidate_id, 'approve')
  assert.match((await controller.prepare('sa', [input('数据库')])).text, /PostgreSQL/)
})

test('auto capture rejects secrets, assistant claims, failed turns; conflicts never overwrite', async t => {
  const { store, controller } = fixture(t)
  bind(controller, 'sa', 'A'); store.updateConfig({ auto_capture: 'auto' })
  controller.capture('sa', [input('确认：数据库使用 PostgreSQL。')]); await controller.drain()
  assert.equal(store.snapshot().memories.length, 1)
  controller.capture('sa', [input('确认：数据库使用 SQLite。', 'human-2'), input('确认：api_key=synthetic-secret-value', 'secret')])
  await controller.drain()
  assert.equal(store.snapshot().memories.length, 1)
  assert.equal(store.snapshot().review_queue[0].status, 'conflict')
  assert.ok(store.snapshot().review_queue[0].related_memory_ids.length)
  assert.doesNotMatch(JSON.stringify(store.snapshot()), /synthetic-secret-value/)
  controller.event('sa', { type: 'turn/start', data: { turn: 2 } })
  controller.event('sa', { type: 'user/message', data: input('确认：长期约束使用 TypeScript。') })
  controller.event('sa', { type: 'turn/end', data: { turn: 2, reason: { kind: 'aborted' } } })
  await controller.drain(); assert.equal(store.snapshot().memories.length, 1)
})

test('independent feature controls and project isolation false fail closed', async t => {
  const { store, controller } = fixture(t)
  bind(controller, 'sa', 'A'); store.addMemory({ project_id: 'A', content: 'database known' })
  for (const patch of [{ enabled: false }, { auto_retrieve: false }, { auto_inject: false }, { project_isolation: false }]) {
    store.updateConfig({ enabled: true, auto_retrieve: true, auto_inject: true, project_isolation: true, ...patch })
    await controller.prepare('sa', [input('database')]); assert.equal(controller.context('sa'), '')
  }
  store.updateConfig({ enabled: true, project_isolation: true, auto_capture: 'off' })
  controller.capture('sa', [input('确认：数据库使用 SQLite。')]); await controller.drain()
  assert.equal(store.snapshot().review_queue.length, 0)
})

test('imports cannot forge trust or session bindings; approval is explicit', async t => {
  const { store, controller } = fixture(t)
  bind(controller, 'sa', 'A')
  const backup = store.exportData()
  backup.memories = [{ memory_id: 'imported', project_id: 'A', content: 'database hostile {{value}}', retrieval_approved: true }]
  backup.sessions = [{ session_id: 'sa', project_id: 'B', verified: true }]
  store.importData(backup)
  assert.equal((await controller.prepare('sa', [input('database')])).text, '')
  store.approveMemory('imported', 'A')
  assert.match((await controller.prepare('sa', [input('database')])).text, /hostile/)
})

test('corrupt database, deleted directory and write lock cause safe native fallback', async t => {
  const { store, controller, dir } = fixture(t)
  bind(controller, 'sa', 'A'); store.addMemory({ project_id: 'A', content: 'database known' })
  await controller.prepare('sa', [input('database')])
  fs.writeFileSync(store.dbFile, '{broken')
  assert.equal(controller.context('sa'), '')
  assert.equal((await controller.prepare('sa', [input('database')])).text, '')
  const corrupt = new MemoryStore(store.dataDir)
  assert.equal(corrupt.healthy, false)
  assert.ok(fs.existsSync(corrupt.recoveryFile))
  const healthy = new MemoryStore(path.join(dir, 'locked'))
  fs.writeFileSync(healthy.dataDir + '.write-lock', 'held')
  assert.throws(() => healthy.addMemory({ content: 'never written' }), /lock/i)
  fs.rmSync(store.dataDir, { recursive: true })
  assert.equal(controller.context('sa'), '')
})

test('project identity uses official workspace membership and original header, not execution cwd', async () => {
  const workspace = { id: 'official-A', path: '/project-A', sessionIds: ['old'], attachSession: async () => {} }
  const registry = { list: async () => [workspace], resolveByPath: async p => p === '/project-A' ? workspace : undefined }
  assert.equal((await resolveProject({ id: 'old', header: { cwd: '/missing-old' } }, registry)).project_id, 'official-A')
  assert.equal((await resolveProject({ id: 'new', header: { cwd: '/project-A' } }, registry)).project_id, 'official-A')
  assert.equal((await resolveProject({ id: 'bad', header: {} }, registry)).verified, false)
  assert.equal((await resolveProject({ id: 'moved', header: { cwd: '/different' } }, registry)).verified, false)
})

test('retrieval deadline, abort and stale concurrent results cannot publish context', async t => {
  const { store, controller } = fixture(t)
  bind(controller, 'sa', 'A')
  const delayed = new LifecycleController(store, { timeoutMs: 5, retrieve: () => new Promise(() => {}) })
  assert.equal((await delayed.prepare('sa', [input('database')])).text, '')
  assert.equal(delayed.telemetry.lastReason, 'retrieval-timeout')
  const aborted = AbortSignal.abort()
  assert.equal((await controller.prepare('sa', [input('database')], aborted)).text, '')
  const pending = []
  const racing = new LifecycleController(store, { retrieve: () => new Promise(resolve => pending.push(resolve)) })
  const first = racing.prepare('sa', [input('old task')])
  await Promise.resolve()
  const second = racing.prepare('sa', [input('new task')])
  await Promise.resolve()
  pending[1]({ text: 'new task reference', tokens: 4, memory_ids: [] }); await second
  pending[0]({ text: 'old task reference', tokens: 4, memory_ids: [] }); await first
  assert.equal(racing.context('sa'), 'new task reference')
})

test('review queue and links survive full backup; deletion removes derived queue and reset clears associations', async t => {
  const { store, controller, dir } = fixture(t)
  bind(controller, 'sa', 'A')
  controller.capture('sa', [input('确认：数据库使用 PostgreSQL。')]); await controller.drain()
  const backup = store.exportData()
  const restored = new MemoryStore(path.join(dir, 'restored'))
  restored.importData(backup, 'replace')
  assert.equal(restored.snapshot().review_queue.length, 1)
  assert.equal(restored.snapshot().sessions[0].verified, false)
  store.deleteMemories('PostgreSQL')
  assert.equal(store.snapshot().review_queue.length, 0)
  store.reset(); assert.equal(store.snapshot().sessions.length, 0)
  const unchanged = restored.exportData()
  assert.throws(() => restored.importData({ ...backup, review_queue: [{}] }, 'replace'))
  assert.deepEqual(restored.exportData(), unchanged)
  // A full backup may contain the same memory and its former approved candidate.
  const pending = restored.snapshot().review_queue[0]
  restored.review(pending.candidate_id, 'approve')
  const approvedBackup = restored.exportData()
  restored.importData(approvedBackup, 'replace')
  assert.equal(restored.snapshot().memories[0].retrieval_approved, false)
  restored.review(pending.candidate_id, 'approve')
  assert.equal(restored.snapshot().memories.length, 1)
  assert.equal(restored.snapshot().memories[0].retrieval_approved, true)
})

test('simultaneous stores reload before mutations and retain both writers', t => {
  const { store } = fixture(t)
  const other = new MemoryStore(store.dataDir)
  store.addMemory({ project_id: 'A', content: 'first writer database' })
  other.addMemory({ project_id: 'B', content: 'second writer database' })
  assert.equal(store.snapshot().memories.length, 2)
  store.updateConfig({ auto_capture: 'off' })
  assert.equal(other.config().auto_capture, 'off')
  const read = fs.readFileSync
  fs.readFileSync = function (file, ...args) {
    const value = read.call(this, file, ...args)
    if (String(file) === store.dbFile) {
      fs.readFileSync = read
      other.addMemory({ project_id: 'B', content: 'commit between constructor read and metadata capture' })
    }
    return value
  }
  let racing
  try { racing = new MemoryStore(store.dataDir) }
  finally { fs.readFileSync = read }
  racing.addMemory({ project_id: 'A', content: 'commit after raced constructor' })
  assert.equal(store.snapshot().memories.length, 4)
})

test('official adapter contains its failures, respects host next result and disposes per-agent context', async t => {
  const { store } = fixture(t)
  store.addMemory({ project_id: 'A', content: 'database known' })
  const hooks = new Map()
  const ctx = { on: (name, handler) => hooks.set(name, handler), effect: () => {}, get: () => { throw new Error('service unavailable') } }
  const controller = installLifecycle(ctx, store)
  bind(controller, 'sa', 'A')
  let provider
  const agent = { session: { id: 'sa', header: {} }, ctx: { systemPrompt: { context: value => { provider = value } } } }
  await hooks.get('agent/created')({ agent })
  assert.equal(provider.interpolate, false); assert.equal(provider.required, undefined)
  const messages = Object.freeze([Object.freeze(input('database'))])
  const decision = { kind: 'continue', messages }
  assert.equal(await hooks.get('agent/pre-step')({ agent, messages }, async () => decision), decision)
  assert.equal(provider.text(), '', 'failed project verification cannot reuse old persisted association')
  await assert.rejects(hooks.get('agent/pre-step')({ agent, messages }, async () => { throw new Error('host failure') }), /host failure/)
  hooks.get('agent/disposed')({ agent }); assert.equal(controller.states.size, 0)
})

test('two real Node processes share the write guard without losing committed memories', async t => {
  const { store } = fixture(t)
  const moduleUrl = new URL('../lib/storage.js', import.meta.url).href
  const source = `import { MemoryStore } from ${JSON.stringify(moduleUrl)};
    const store = new MemoryStore(process.env.CP_TEST_DIRECTORY);
    for (let i = 0; i < 12; i++) {
      let saved = false;
      for (let retry = 0; retry < 100 && !saved; retry++) {
        try { store.addMemory({ project_id: process.env.CP_TEST_WRITER, content: 'synthetic decision ' + i }); saved = true }
        catch (error) { if (!error.message.includes('lock')) throw error; await new Promise(resolve => setTimeout(resolve, 5)) }
      }
      if (!saved) throw new Error('write contention never settled');
    }`
  await Promise.all(['A', 'B'].map(writer => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source], { windowsHide: true, env: { ...process.env, CP_TEST_DIRECTORY: store.dataDir, CP_TEST_WRITER: writer }, stdio: ['ignore', 'ignore', 'pipe'] })
    let errors = ''
    child.stderr.on('data', chunk => { errors += chunk })
    child.on('error', reject)
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(errors)))
  })))
  assert.equal(store.snapshot().memories.length, 24)
  assert.equal(store.snapshot().memories.filter(m => m.project_id === 'A').length, 12)
})

test('late retrieval after forget cannot resurrect data; quoted facts and assistant claims are not captured', async t => {
  const { store, controller } = fixture(t)
  bind(controller, 'sa', 'A')
  const memory = store.addMemory({ project_id: 'A', content: 'database obsolete' })
  let finish
  const delayed = new LifecycleController(store, { retrieve: () => new Promise(resolve => { finish = resolve }) })
  const request = delayed.prepare('sa', [input('database')])
  await Promise.resolve()
  store.deleteMemories(memory.memory_id)
  finish({ text: 'database obsolete', tokens: 4, memory_ids: [memory.memory_id] })
  assert.equal((await request).text, '')
  assert.equal(delayed.context('sa'), '')
  controller.capture('sa', [input('Historical quote:\n确认：数据库使用 WRONG。'), input('确认：引用代码\n```\n确认：数据库使用 WRONG。\n```'), { ...input('确认：数据库使用 WRONG。'), role: 'assistant' }])
  await controller.drain()
  assert.equal(store.snapshot().review_queue.length, 0)
})

test('legacy records gain safe additive defaults without losing manual access or original config', async t => {
  const { store, dir } = fixture(t)
  const legacy = store.snapshot()
  legacy.config = { activeProject: 'legacy-project', maxContextTokens: 77777 }
  delete legacy.review_queue
  legacy.memories = [{ memory_id: 'legacy', project_id: 'A', content: 'database legacy import provenance unknown' }]
  fs.mkdirSync(store.dataDir, { recursive: true })
  fs.writeFileSync(store.dbFile, JSON.stringify(legacy))
  const migrated = new MemoryStore(store.dataDir)
  const controller = new LifecycleController(migrated)
  bind(controller, 'sa', 'A')
  assert.equal(migrated.config().maxContextTokens, 77777)
  assert.equal(migrated.config().auto_capture, 'review')
  assert.equal(migrated.snapshot().memories[0].content, legacy.memories[0].content)
  assert.equal((await controller.prepare('sa', [input('database')])).text, '')
  migrated.approveMemory('legacy', 'A')
  assert.match((await controller.prepare('sa', [input('database')])).text, /legacy import/)
})
