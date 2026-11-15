import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { apply } from '../lib/index.js'
import { MemoryStore } from '../lib/storage.js'
import { compactMessages, dedupeMessages, optimizeToolOutput } from '../lib/engine.js'

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'contextpilot-safety-'))

for (const [label, connection] of [
  ['missing', undefined],
  ['throwing', { requestRejection() { throw Error('unavailable') } }],
  ['invalid return', { requestRejection() { return 'unexpected' } }]
]) test('trust guard denies ' + label + ' service without reading request body', async () => {
  const old = process.env.DSH_HOME
  process.env.DSH_HOME = temp()
  const routes = []
  try {
    apply({ connection, commands: { register() {} }, webServer: { register(r) { routes.push(r); return () => {} } }, effect() {} })
    const res = { statusCode: 0, end() { this.ended = true }, writeHead(code) { this.statusCode = code } }
    await routes.find(r => r.kind === 'prefix').handler({ url: '/dsh-contextpilot/api/status', method: 'GET' }, res)
    assert.equal(res.statusCode, 503)
    assert.equal(res.ended, true)
  } finally { if (old === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = old }
})

test('full export restores original archives in another directory and ignores source paths', () => {
  const first = new MemoryStore(temp())
  const raw = { messages: [{ role: 'user', content: 'exact code: const A = "X";' }] }
  const archive = first.archive(raw)
  const data = first.exportData()
  assert.equal(data.archive_contents[0].archive_id, archive.archive_id)
  assert.deepEqual(data.archive_contents[0].payload, raw)
  const second = new MemoryStore(temp())
  second.importData(data)
  const restored = second.exportData()
  assert.deepEqual(restored.archive_contents[0].payload, raw)
  assert.notEqual(second.snapshot().archives[0].file, archive.file)
})

test('forget removes matching archive, summaries and corrupt backup while retaining unrelated archive', () => {
  const dir = temp()
  const store = new MemoryStore(dir)
  const memory = store.addMemory({ content: 'obsolete private preference' })
  const affected = store.archive({ memory_id: memory.memory_id, text: memory.content })
  const keep = store.archive({ text: 'unrelated source should survive' })
  store.addMemory({ content: 'derived summary', source_reference: memory.memory_id })
  fs.writeFileSync(store.recoveryFile, 'obsolete private preference')
  assert.equal(store.deleteMemories('obsolete private preference'), 2)
  assert.equal(fs.existsSync(affected.file), false)
  assert.equal(fs.existsSync(keep.file), true)
  assert.equal(fs.existsSync(store.recoveryFile), false)
  assert.equal(new MemoryStore(dir).snapshot().memories.length, 0)
})

test('empty forget is rejected and reset removes disk archives and recovery copies', () => {
  const store = new MemoryStore(temp())
  store.addMemory({ content: 'keep unless reset' })
  const archive = store.archive({ original: 'sensitive source' })
  assert.throws(() => store.deleteMemories(''), /query/i)
  fs.writeFileSync(store.recoveryFile, 'recovery copy')
  store.reset()
  assert.equal(fs.existsSync(archive.file), false)
  assert.equal(fs.existsSync(store.recoveryFile), false)
  assert.equal(new MemoryStore(store.dataDir).snapshot().archives.length, 0)
})

test('malformed archive import leaves destination unchanged', () => {
  const store = new MemoryStore(temp())
  store.addMemory({ content: 'original destination' })
  assert.throws(() => store.importData({ memories: [], archives: [{ archive_id: '../escape', file: '../escape' }], archive_contents: [] }, 'replace'))
  assert.equal(new MemoryStore(store.dataDir).snapshot().memories[0].content, 'original destination')
})

test('invalid backup collections are rejected before replacing destination data', () => {
  const store = new MemoryStore(temp())
  store.addMemory({ content: 'preserved destination' })
  for (const backup of [{}, { memories: 'invalid' }, { memories: [{ memory_id: 'bad' }] }, { schema_version: 999 }]) {
    assert.throws(() => store.importData(backup, 'replace'), /backup|memory|schema/i)
    assert.equal(new MemoryStore(store.dataDir).snapshot().memories[0].content, 'preserved destination')
  }
})

test('exact code case and whitespace differences and tool calls are never deduplicated', () => {
  const messages = [
    { role: 'assistant', content: 'const A = "X";' },
    { role: 'assistant', content: 'const a = "x";' },
    { role: 'assistant', content: '  const A = "X";' },
    { role: 'assistant', content: 'ok', tool_calls: [{ id: 'a' }] },
    { role: 'assistant', content: 'ok', tool_calls: [{ id: 'b' }] },
    { role: 'user', content: 'current' }
  ]
  assert.equal(dedupeMessages(messages).messages.length, messages.length)
})

test('budget failure is explicit and retains every unique fact and protected request', () => {
  const messages = [{ role: 'system', content: 'policy'.repeat(100) }, ...Array.from({ length: 35 }, (_, i) => ({ role: 'user', content: 'unique constraint ' + i + ' '.repeat(i) })), { role: 'user', content: 'current request' }]
  const result = compactMessages(messages, { maxTokens: 20 })
  assert.equal(result.budgetExceeded, true)
  assert.equal(result.requires_action, true)
  assert.equal(result.status, 'budget_exceeded')
  assert.deepEqual(result.messages, messages)
  assert.equal(result.summary, null)
})

test('tool budget never discards an error block to fit the budget', () => {
  const raw = ['ERROR critical failure', ...Array.from({ length: 80 }, (_, i) => 'at C:/repo/module' + i + '.js:100')].join('\n')
  const result = optimizeToolOutput(raw, { maxTokens: 20 })
  assert.match(result.text, /module79/)
  assert.equal(result.budgetExceeded, true)
})

test('unfenced code blocks keep repeated structural lines', () => {
  const raw = 'function a() {\n  return 1\n}\nfunction b() {\n  return 1\n}'
  assert.equal(optimizeToolOutput(raw).text, raw)
})

test('HTTP budget refusal is 422 and preserves original messages', async () => {
  const old = process.env.DSH_HOME
  process.env.DSH_HOME = temp()
  try {
    const routes = []
    apply({ connection: { requestRejection() {} }, commands: { register() {} }, webServer: { register(r) { routes.push(r); return () => {} } }, effect() {} })
    const req = new EventEmitter(); req.url = '/dsh-contextpilot/api/compact'; req.method = 'POST'
    const res = { writeHead(code) { this.statusCode = code }, end(body) { this.body = JSON.parse(body.toString()) } }
    const messages = [{ role: 'system', content: 'critical constraint'.repeat(200) }, { role: 'user', content: 'current' }]
    const pending = routes.find(r => r.kind === 'prefix').handler(req, res)
    req.emit('data', Buffer.from(JSON.stringify({ messages, maxTokens: 10 }))); req.emit('end')
    await pending
    assert.equal(res.statusCode, 422)
    assert.equal(res.body.ok, false)
    assert.equal(res.body.requires_action, true)
    assert.deepEqual(res.body.messages, messages)
  } finally { if (old === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = old }
})
