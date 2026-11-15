import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MemoryStore } from '../lib/storage.js'

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'contextpilot-')) }

test('store merges duplicate memories and isolates projects', () => {
  const store = new MemoryStore(tempDir())
  const first = store.addMemory({ projectId: 'alpha', category: 'decision', content: 'Use SQLite', pinned: true })
  const second = store.addMemory({ projectId: 'alpha', category: 'decision', content: 'Use SQLite' })
  store.addMemory({ projectId: 'beta', category: 'decision', content: 'Use SQLite' })
  assert.equal(second.merged, true)
  assert.equal(store.snapshot().memories.length, 2)
  assert.equal(first.project_id, 'alpha')
})

test('store redacts secrets, exports, imports and deletes', () => {
  const dir = tempDir()
  const store = new MemoryStore(dir)
  store.addMemory({ content: 'token=sk-secret-123456789', projectId: 'p' })
  assert.match(store.snapshot().memories[0].content, /redacted/)
  const exported = store.exportData()
  const other = new MemoryStore(tempDir())
  other.importData(exported)
  assert.equal(other.snapshot().memories.length, 1)
  assert.equal(other.deleteMemories('redacted'), 1)
})

test('corrupt database is recovered without throwing', () => {
  const dir = tempDir()
  fs.writeFileSync(path.join(dir, 'contextpilot.json'), '{broken', 'utf8')
  const store = new MemoryStore(dir)
  assert.equal(store.snapshot().memories.length, 0)
  assert.equal(fs.existsSync(path.join(dir, 'contextpilot.corrupt.json')), true)
})

test('archive and compression accounting are durable', () => {
  const dir = tempDir()
  const store = new MemoryStore(dir)
  const archive = store.archive({ raw: 'output' }, 'tool-output')
  store.recordCompression({ beforeTokens: 100, afterTokens: 60, savedTokens: 40, strategy: 'test' })
  const snapshot = new MemoryStore(dir).snapshot()
  assert.equal(snapshot.archives[0].archive_id, archive.archive_id)
  assert.equal(snapshot.usage.savedTokens, 40)
})
