import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { estimateTokens, hashText, redactSecrets } from './engine.js'

export const DEFAULT_CONFIG = {
  enabled: true,
  auto_retrieve: true,
  auto_inject: true,
  auto_capture: 'review',
  max_context_tokens: 1200,
  project_isolation: true,
  debug: false,
  autoCompact: true,
  mode: 'balanced',
  maxContextTokens: 100000,
  compressionThreshold: 0.78,
  reserveOutputTokens: 8192,
  safetyMarginTokens: 2048,
  recentMessages: 12,
  memoryRecallLimit: 8,
  memoryRecallTokens: 1800,
  toolOutputTokens: 2400,
  summaryDetail: 'balanced',
  activeProject: 'default'
}

const SCHEMA_VERSION = 1

function now() { return new Date().toISOString() }

function safeConfig(input) {
  const src = input && typeof input === 'object' ? input : {}
  const out = { ...DEFAULT_CONFIG }
  for (const key of Object.keys(DEFAULT_CONFIG)) {
    if (src[key] === undefined || src[key] === null) continue
    out[key] = src[key]
  }
  out.enabled = Boolean(out.enabled)
  for (const key of ['auto_retrieve', 'auto_inject', 'project_isolation', 'debug']) out[key] = src[key] === undefined ? DEFAULT_CONFIG[key] : src[key] === true
  out.auto_capture = ['off', 'review', 'auto'].includes(out.auto_capture) ? out.auto_capture : 'review'
  out.max_context_tokens = Math.min(8192, Math.max(1, Math.floor(Number(out.max_context_tokens) || 1200)))
  out.autoCompact = Boolean(out.autoCompact)
  for (const key of ['maxContextTokens', 'reserveOutputTokens', 'safetyMarginTokens', 'recentMessages', 'memoryRecallLimit', 'memoryRecallTokens', 'toolOutputTokens']) {
    out[key] = Math.max(1, Math.floor(Number(out[key]) || DEFAULT_CONFIG[key]))
  }
  out.compressionThreshold = Math.min(0.98, Math.max(0.5, Number(out.compressionThreshold) || DEFAULT_CONFIG.compressionThreshold))
  out.mode = ['fast', 'balanced', 'safe'].includes(out.mode) ? out.mode : 'balanced'
  out.summaryDetail = ['compact', 'balanced', 'detailed'].includes(out.summaryDetail) ? out.summaryDetail : 'balanced'
  out.activeProject = String(out.activeProject || 'default').slice(0, 120)
  return out
}

function emptyDb() {
  return {
    schema_version: SCHEMA_VERSION,
    config: { ...DEFAULT_CONFIG },
    memories: [],
    projects: [],
    sessions: [],
    review_queue: [],
    archives: [],
    compression_log: [],
    usage: { inputTokens: 0, outputTokens: 0, optimizedInputTokens: 0, savedTokens: 0, turns: 0 },
    updated_at: now()
  }
}

function normalizeDb(value) {
  const db = value && typeof value === 'object' ? value : emptyDb()
  return {
    ...emptyDb(),
    ...db,
    config: safeConfig(db.config),
    // V1.0 records do not prove their import provenance; explicit approval is required.
    memories: Array.isArray(db.memories) ? db.memories.map(memory => ({ retrieval_approved: false, ...memory })) : [],
    projects: Array.isArray(db.projects) ? db.projects : [],
    sessions: Array.isArray(db.sessions) ? db.sessions : [],
    review_queue: Array.isArray(db.review_queue) ? db.review_queue : [],
    archives: Array.isArray(db.archives) ? db.archives : [],
    compression_log: Array.isArray(db.compression_log) ? db.compression_log : [],
    usage: { ...emptyDb().usage, ...(db.usage || {}) }
  }
}

export function defaultDataDir() {
  return path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'contextpilot')
}

export class MemoryStore {
  constructor(dataDir = defaultDataDir()) {
    this.dataDir = path.resolve(dataDir)
    this.dbFile = path.join(this.dataDir, 'contextpilot.json')
    this.archiveDir = path.join(this.dataDir, 'archives')
    this.recoveryFile = path.join(this.dataDir, 'contextpilot.corrupt.json')
    this.healthy = true
    this.revision = 0
    this.signature = null
    // Capture metadata before the read; a concurrent commit must remain detectable.
    this.signature = this.#signature()
    this.db = this.#load()
  }

  #load() {
    try {
      return normalizeDb(JSON.parse(fs.readFileSync(this.dbFile, 'utf8')))
    } catch (error) {
      if (error.code !== 'ENOENT') this.healthy = false
      if (fs.existsSync(this.dbFile)) {
        try { fs.mkdirSync(this.dataDir, { recursive: true }); fs.copyFileSync(this.dbFile, this.recoveryFile) } catch { /* best effort */ }
      }
      return emptyDb()
    }
  }

  #signature() {
    try { const stat = fs.statSync(this.dbFile, { bigint: true }); return `${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}` } catch { return null }
  }

  refresh() {
    const signature = this.#signature()
    if (signature === this.signature) return this.healthy
    const disappeared = signature === null && this.signature !== null
    this.healthy = !disappeared
    this.db = this.#load()
    this.signature = signature
    this.revision++
    return this.healthy
  }

  // The lock lives beside the data directory so atomic reset/import cannot move it.
  write(operation) {
    if (this.writing) return operation()
    fs.mkdirSync(path.dirname(this.dataDir), { recursive: true })
    const lock = this.dataDir + '.write-lock'
    let handle
    try { handle = fs.openSync(lock, 'wx', 0o600) }
    catch { throw new Error('ContextPilot write lock unavailable') }
    this.writing = true
    try { this.refresh(); return operation() }
    catch (error) { this.signature = undefined; this.refresh(); throw error }
    finally { this.writing = false; fs.closeSync(handle); fs.unlinkSync(lock) }
  }

  save() {
    fs.mkdirSync(this.dataDir, { recursive: true })
    const temp = `${this.dbFile}.${process.pid}.tmp`
    this.db.updated_at = now()
    fs.writeFileSync(temp, JSON.stringify(this.db, null, 2), { encoding: 'utf8', mode: 0o600 })
    fs.renameSync(temp, this.dbFile)
    this.signature = this.#signature()
    this.revision++
    return this.db
  }

  snapshot() { this.refresh(); return structuredClone(this.db) }
  config() { this.refresh(); return { ...this.db.config } }
  updateConfig(patch) { this.db.config = safeConfig({ ...this.db.config, ...(patch || {}) }); this.save(); return this.config() }

  addMemory(input = {}) {
    const content = redactSecrets(String(input.content ?? '').trim())
    if (!content) throw new Error('memory content is required')
    const projectId = String(input.project_id || input.projectId || this.db.config.activeProject || 'default').slice(0, 120)
    const fingerprint = hashText(`${projectId}\n${content.toLowerCase()}`)
    const existing = this.db.memories.find((memory) => memory.fingerprint === fingerprint)
    const timestamp = now()
    if (existing) {
      existing.updated_at = timestamp
      existing.last_accessed = timestamp
      existing.importance = Math.max(existing.importance || 0, Number(input.importance) || 0)
      existing.pinned = existing.pinned || Boolean(input.pinned)
      this.save()
      return { ...existing, merged: true }
    }
    const memory = {
      memory_id: input.memory_id || crypto.randomUUID(),
      project_id: projectId,
      session_id: input.session_id || input.sessionId || null,
      category: String(input.category || 'session').slice(0, 32),
      content,
      source_reference: String(input.source_reference || input.sourceReference || 'manual').slice(0, 240),
      created_at: timestamp,
      updated_at: timestamp,
      importance: Math.min(1, Math.max(0, Number(input.importance) || 0.5)),
      confidence: Math.min(1, Math.max(0, Number(input.confidence) || 0.8)),
      pinned: Boolean(input.pinned),
      last_accessed: timestamp,
      token_estimate: estimateTokens(content),
      fingerprint,
      retrieval_approved: input.retrieval_approved !== false,
      decision_key: input.decision_key || null,
      message_id: input.message_id || null,
      related_memory_ids: Array.isArray(input.related_memory_ids) ? input.related_memory_ids : []
    }
    this.db.memories.push(memory)
    this.save()
    return { ...memory, merged: false }
  }

  updateMemory(id, patch = {}) {
    const memory = this.db.memories.find((item) => item.memory_id === id)
    if (!memory) return null
    if (patch.content !== undefined) memory.content = redactSecrets(String(patch.content)).slice(0, 20000)
    if (patch.category !== undefined) memory.category = String(patch.category).slice(0, 32)
    if (patch.project_id !== undefined || patch.projectId !== undefined) memory.project_id = String(patch.project_id || patch.projectId)
    if (patch.pinned !== undefined) memory.pinned = Boolean(patch.pinned)
    if (patch.importance !== undefined) memory.importance = Math.min(1, Math.max(0, Number(patch.importance) || 0))
    if (patch.confidence !== undefined) memory.confidence = Math.min(1, Math.max(0, Number(patch.confidence) || 0))
    memory.token_estimate = estimateTokens(memory.content)
    memory.updated_at = now()
    memory.fingerprint = hashText(`${memory.project_id}\n${memory.content.toLowerCase()}`)
    this.save()
    return { ...memory }
  }

  deleteMemories(query, { projectId } = {}) {
    const needle = String(query || '').toLowerCase().trim()
    if (!needle) throw new Error('A nonempty forget query is required')
    const backup = this.exportData()
    const terms = new Set([needle])
    const matches = (record) => [...terms].some((term) => JSON.stringify(record).toLowerCase().includes(term))
    const removedIds = new Set()
    const removedMemoryIds = new Set()
    const removedDerivedIds = new Set()
    const removedArchiveIds = new Set()
    const inScope = record => projectId === undefined || record.project_id === projectId
    const derivedMatch = record => [...removedMemoryIds, ...removedDerivedIds].some(id => JSON.stringify(record).toLowerCase().includes(id.toLowerCase()))
    let changed = true
    while (changed) {
      changed = false
      for (const [records, identity] of [[backup.memories, 'memory_id'], [backup.review_queue, 'candidate_id']]) {
        for (const record of records.filter(inScope)) {
          const id = record[identity]
          if (id && !removedIds.has(id) && matches(record)) {
            removedIds.add(id); terms.add(id.toLowerCase()); changed = true
            if (identity === 'memory_id') removedMemoryIds.add(id)
          }
        }
      }
      for (const [records, identity] of [[backup.archive_contents, 'archive_id'], [backup.compression_log, 'compression_id']]) {
        for (const record of records) {
          const id = record[identity]
          if (id && !removedIds.has(id) && (projectId === undefined ? matches(record) : derivedMatch(record))) {
            removedIds.add(id); removedDerivedIds.add(id); terms.add(id.toLowerCase()); changed = true
            if (identity === 'archive_id') removedArchiveIds.add(id)
          }
        }
      }
    }
    const next = normalizeDb(backup)
    const before = next.memories.length
    next.memories = next.memories.filter((record) => !(inScope(record) && matches(record)))
    next.projects = next.projects.filter((record) => !(inScope(record) && matches(record)))
    next.sessions = next.sessions.filter((record) => !(inScope(record) && matches(record)))
    next.review_queue = next.review_queue.filter((record) => !(inScope(record) && matches(record)))
    next.compression_log = next.compression_log.filter((record) => !(projectId === undefined ? matches(record) : derivedMatch(record)))
    const contents = backup.archive_contents.filter((record) => !removedArchiveIds.has(record.archive_id))
    next.archives = next.archives.filter((record) => !removedArchiveIds.has(record.archive_id))
    delete next.archive_contents
    delete next.backup_format
    // Rebuild the plugin-owned directory; obsolete corrupt copies are not retained.
    this.#replaceData(next, contents)
    const removed = before - next.memories.length
    return removed
  }

  touchMemory(id) {
    const memory = this.db.memories.find((item) => item.memory_id === id)
    if (memory) { memory.last_accessed = now(); this.save() }
    return memory ? { ...memory } : null
  }

  archive(payload, kind = 'session') {
    const id = crypto.randomUUID()
    const file = path.join(this.archiveDir, `${id}.json`)
    fs.mkdirSync(this.archiveDir, { recursive: true })
    const body = { archive_id: id, kind, created_at: now(), payload }
    fs.writeFileSync(file, JSON.stringify(body, null, 2), { encoding: 'utf8', mode: 0o600 })
    this.db.archives.push({ archive_id: id, kind, created_at: body.created_at, file, token_estimate: estimateTokens(JSON.stringify(payload)) })
    this.save()
    return { ...body, file }
  }

  recordCompression(entry) {
    this.db.compression_log.unshift({ compression_id: crypto.randomUUID(), created_at: now(), ...entry })
    this.db.compression_log = this.db.compression_log.slice(0, 500)
    this.db.usage.turns += 1
    this.db.usage.inputTokens += Number(entry.beforeTokens) || 0
    this.db.usage.optimizedInputTokens += Number(entry.afterTokens) || 0
    this.db.usage.savedTokens += Number(entry.savedTokens) || 0
    this.save()
  }

  upsertProject(project = {}) {
    const id = String(project.project_id || project.projectId || project.name || 'default').slice(0, 120)
    const current = this.db.projects.find((item) => item.project_id === id)
    const next = { ...(current || {}), ...project, project_id: id, updated_at: now() }
    if (current) Object.assign(current, next)
    else this.db.projects.push(next)
    this.save()
    return { ...next }
  }

  associateSession(sessionId, association) {
    const current = this.db.sessions.find(item => item.session_id === sessionId)
    const next = { session_id: sessionId, ...association, updated_at: now() }
    if (current) Object.assign(current, next)
    else this.db.sessions.push(next)
    if (association.verified) {
      const project = this.db.projects.find(item => item.project_id === association.project_id)
      const metadata = { project_id: association.project_id, workspace_path: association.path || null, identity_source: 'official-workspace', updated_at: now() }
      if (project) Object.assign(project, metadata)
      else this.db.projects.push(metadata)
    }
    this.save()
    return { ...next }
  }

  queueCandidate(candidate, auto = false) {
    const fingerprint = hashText(`${candidate.project_id}\n${candidate.content.toLowerCase()}`)
    const normalized = candidate.content.toLowerCase().replace(/\s+/g, ' ').trim()
    const duplicate = m => m.project_id === candidate.project_id && m.content.toLowerCase().replace(/\s+/g, ' ').trim() === normalized
    if (this.db.memories.some(duplicate) || this.db.review_queue.some(duplicate)) return null
    const peers = this.db.memories.filter(m => m.project_id === candidate.project_id && m.retrieval_approved === true)
    const related = peers.filter(m => candidate.decision_key && (m.decision_key === candidate.decision_key || m.content.toLowerCase().includes(candidate.decision_key)))
    // Without a shared structured key, any lexical overlap is conservatively reviewed.
    const words = candidate.content.toLowerCase().match(/[a-z0-9]{3,}|[\p{Script=Han}]{2,}/gu) || []
    const uncertain = peers.filter(m => !m.decision_key || words.some(word => m.content.toLowerCase().includes(word)))
    const conflicts = [...new Set([...related, ...uncertain].map(m => m.memory_id))]
    const value = { ...candidate, fingerprint, candidate_id: crypto.randomUUID(), created_at: now(), related_memory_ids: conflicts, status: conflicts.length ? 'conflict' : 'pending' }
    if (auto && candidate.decision_key && !conflicts.length) return this.addMemory({ ...value, retrieval_approved: true })
    if (this.db.review_queue.length >= 1000) throw new Error('Review queue full')
    this.db.review_queue.push(value)
    this.save()
    return { ...value }
  }

  review(id, action) {
    if (!['approve', 'reject'].includes(action)) throw new Error('Invalid review action')
    const candidate = this.db.review_queue.find(item => item.candidate_id === id)
    if (!candidate) throw new Error('Candidate not found')
    if (!['pending', 'conflict'].includes(candidate.status)) return { ...candidate }
    if (action === 'approve') {
      // A backup's prior memory_id is provenance, never authority to mint an identity.
      const { memory_id: priorMemoryId, ...record } = candidate
      const memory = this.addMemory({ ...record, retrieval_approved: true })
      this.approveMemory(memory.memory_id, candidate.project_id)
      candidate.memory_id = memory.memory_id
    }
    candidate.status = action === 'approve' ? 'approved' : 'rejected'
    candidate.reviewed_at = now()
    this.save()
    return { ...candidate }
  }

  approveMemory(id, projectId) {
    const memory = this.db.memories.find(item => item.memory_id === id && item.project_id === projectId)
    if (!memory) throw new Error('Memory not found in project')
    memory.retrieval_approved = true
    this.save()
    return { ...memory }
  }

  #archiveFile(id) {
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Invalid archive id')
    const file = path.join(this.archiveDir, `${id}.json`)
    if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw new Error('Archive links are not supported')
    return file
  }

  exportData() {
    const snapshot = this.snapshot()
    const archive_contents = snapshot.archives.map((item) => {
      const raw = JSON.parse(fs.readFileSync(this.#archiveFile(item.archive_id), 'utf8'))
      if (raw.archive_id !== item.archive_id) throw new Error('Archive identity mismatch')
      return raw
    })
    snapshot.archives = snapshot.archives.map(({ file, ...metadata }) => metadata)
    return { ...snapshot, backup_format: 1, archive_contents }
  }

  #replaceData(next, contents) {
    if (fs.existsSync(this.dataDir) && fs.lstatSync(this.dataDir).isSymbolicLink()) throw new Error('Data directory links are not supported')
    const parent = path.dirname(this.dataDir)
    fs.mkdirSync(parent, { recursive: true })
    const staging = fs.mkdtempSync(path.join(parent, '.contextpilot-staging-'))
    const previous = path.join(parent, `.contextpilot-previous-${crypto.randomUUID()}`)
    let moved = false
    try {
      fs.mkdirSync(path.join(staging, 'archives'))
      for (const item of contents) {
        this.#archiveFile(item.archive_id)
        fs.writeFileSync(path.join(staging, 'archives', `${item.archive_id}.json`), JSON.stringify(item, null, 2), { mode: 0o600 })
      }
      next.archives = next.archives.map((item) => ({ ...item, file: this.#archiveFile(item.archive_id) }))
      next.updated_at = now()
      fs.writeFileSync(path.join(staging, 'contextpilot.json'), JSON.stringify(next, null, 2), { mode: 0o600 })
      if (fs.existsSync(this.dataDir)) { fs.renameSync(this.dataDir, previous); moved = true }
      try { fs.renameSync(staging, this.dataDir) }
      catch (error) { if (moved) fs.renameSync(previous, this.dataDir); throw error }
      this.db = next
      this.healthy = true
      this.signature = this.#signature()
      this.revision++
      if (moved) fs.rmSync(previous, { recursive: true })
    } finally {
      if (fs.existsSync(staging)) fs.rmSync(staging, { recursive: true })
    }
  }

  importData(value, mode = 'merge') {
    if (!value || typeof value !== 'object' || !['merge', 'replace'].includes(mode)) throw new Error('Invalid backup or import mode')
    if (!Array.isArray(value.memories)) throw new Error('Backup must contain a memories array')
    if (value.schema_version !== undefined && value.schema_version !== SCHEMA_VERSION) throw new Error('Unsupported backup schema')
    for (const key of ['memories', 'projects', 'sessions', 'review_queue', 'archives', 'compression_log', 'archive_contents']) {
      if (value[key] !== undefined && !Array.isArray(value[key])) throw new Error(`Invalid backup collection: ${key}`)
    }
    for (const memory of value.memories || []) {
      if (!memory || typeof memory.memory_id !== 'string' || !memory.memory_id || typeof memory.content !== 'string' || !memory.content.trim() || typeof memory.project_id !== 'string') {
        throw new Error('Invalid memory in backup')
      }
    }
    const incoming = normalizeDb(value)
    const contentMap = new Map()
    for (const item of value.archive_contents || []) {
      this.#archiveFile(item.archive_id)
      if (contentMap.has(item.archive_id)) throw new Error('Duplicate archive id')
      contentMap.set(item.archive_id, item)
    }
    for (const item of incoming.archives) {
      this.#archiveFile(item.archive_id)
      if (!contentMap.has(item.archive_id)) throw new Error('Backup is missing original archive contents')
    }
    if (contentMap.size !== incoming.archives.length) throw new Error('Archive metadata does not match contents')
    // Whitelist persisted collections; imported file paths are never read or written.
    const next = mode === 'replace' ? emptyDb() : this.snapshot()
    const contents = mode === 'replace' ? new Map() : new Map(this.exportData().archive_contents.map((item) => [item.archive_id, item]))
    if (mode === 'replace') next.config = incoming.config
    {
      const memories = new Map(next.memories.map((item) => [item.memory_id, item]))
      for (const item of incoming.memories) memories.set(item.memory_id, { ...item, retrieval_approved: false })
      next.memories = [...memories.values()]
      const projects = new Map(next.projects.map((item) => [item.project_id, item]))
      for (const item of incoming.projects) projects.set(item.project_id, item)
      next.projects = [...projects.values()]
      const archives = new Map(next.archives.map((item) => [item.archive_id, item]))
      for (const item of incoming.archives) { archives.set(item.archive_id, item); contents.set(item.archive_id, contentMap.get(item.archive_id)) }
      next.archives = [...archives.values()]
      // Backup associations and approvals cannot establish live host authority.
      for (const item of incoming.sessions) if (!next.sessions.some(s => s.session_id === item.session_id)) next.sessions.push({ ...item, verified: false })
      for (const item of incoming.review_queue) {
        if (!item || typeof item.content !== 'string' || typeof item.project_id !== 'string' || typeof item.candidate_id !== 'string') throw new Error('Invalid review candidate')
        if (!next.review_queue.some(c => c.candidate_id === item.candidate_id)) next.review_queue.push({ ...item, status: 'pending', retrieval_approved: false })
      }
      next.compression_log.push(...incoming.compression_log)
      if (mode === 'replace') next.usage = incoming.usage
    }
    this.#replaceData(next, [...contents.values()])
    return this.snapshot()
  }

  reset() {
    this.#replaceData(emptyDb(), [])
    return this.snapshot()
  }
}

// All public mutations share one short critical section, including existing APIs.
for (const method of ['save', 'updateConfig', 'addMemory', 'updateMemory', 'deleteMemories', 'touchMemory', 'archive', 'recordCompression', 'upsertProject', 'associateSession', 'queueCandidate', 'review', 'approveMemory', 'importData', 'reset']) {
  const original = MemoryStore.prototype[method]
  MemoryStore.prototype[method] = function (...args) { return this.write(() => original.apply(this, args)) }
}

export { safeConfig }
