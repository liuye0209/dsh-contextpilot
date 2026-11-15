import crypto from 'node:crypto'

const SECRET_PATTERNS = [
  /\b(?:api[_-]?key|access[_-]?token|auth(?:orization)?|secret|password|passwd|token)\b\s*[:=]\s*(["']?)[A-Za-z0-9._~+\/-]{8,}\1/gi,
  /\bBearer\s+[A-Za-z0-9._~+\/-]{8,}/gi,
  /\b(?:sk|xai)-[A-Za-z0-9_-]{8,}/g,
  /\bAIza[A-Za-z0-9_-]{20,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}/g
]

export function redactSecrets(value) {
  let text = String(value ?? '')
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, (match) => {
      if (/^\s*\w+\s*[:=]/.test(match)) return match.replace(/([:=]\s*["']?)[^\s"']+/, '$1<redacted>')
      return '<redacted-secret>'
    })
  }
  return text
}

export function estimateTokens(value) {
  if (Array.isArray(value)) return value.reduce((total, item) => total + estimateTokens(item), 0)
  if (value && typeof value === 'object') return estimateTokens(value.content ?? JSON.stringify(value))
  const text = String(value ?? '')
  if (!text) return 0
  let cjk = 0
  for (const char of text) if (/\p{Script=Han}/u.test(char)) cjk++
  const nonCjk = text.length - cjk
  return Math.max(1, Math.ceil(cjk / 1.7 + nonCjk / 4))
}

export function hashText(value) {
  return crypto.createHash('sha256').update(String(value ?? ''), 'utf8').digest('hex')
}

export function normalizeText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
}

export function tokenizeQuery(value) {
  return [...new Set(normalizeText(value).split(/[^\p{L}\p{N}_-]+/u).filter((token) => token.length > 1))]
}

function memoryScore(memory, queryTokens, projectId) {
  const haystack = normalizeText(`${memory.category} ${memory.content} ${memory.source_reference ?? ''}`)
  const hits = queryTokens.reduce((count, token) => count + (haystack.includes(token) ? 1 : 0), 0)
  const lexical = queryTokens.length ? hits / queryTokens.length : 0
  const project = projectId && memory.project_id === projectId ? 0.28 : 0
  const pinned = memory.pinned ? 0.24 : 0
  const importance = Math.max(0, Math.min(1, Number(memory.importance) || 0)) * 0.18
  const confidence = Math.max(0, Math.min(1, Number(memory.confidence) || 0)) * 0.1
  const ageDays = Math.max(0, (Date.now() - Date.parse(memory.updated_at || memory.created_at || 0)) / 86400000)
  const freshness = Number.isFinite(ageDays) ? Math.max(0, 0.1 * Math.exp(-ageDays / 30)) : 0
  return lexical * 0.5 + project + pinned + importance + confidence + freshness
}

export function searchMemories(memories, query, options = {}) {
  const tokens = tokenizeQuery(query)
  return memories
    .filter((memory) => !options.projectId || memory.project_id === options.projectId)
    .map((memory) => ({ memory, score: memoryScore(memory, tokens, options.projectId) }))
    .filter(({ score, memory }) => score > 0 || options.includePinned && memory.pinned)
    .sort((a, b) => b.score - a.score || Date.parse(b.memory.updated_at || 0) - Date.parse(a.memory.updated_at || 0))
    .slice(0, Math.max(0, options.limit ?? 8))
    .map(({ memory, score }) => ({ ...memory, score: Number(score.toFixed(4)) }))
}

function isProtectedMessage(message, index, messages) {
  const role = message?.role
  return role === 'system' || role === 'developer' || index === messages.length - 1 || message?.protected === true
}

export function dedupeMessages(messages) {
  const seen = new Map()
  const removed = []
  const output = []
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index] ?? {}
    const key = hashText(JSON.stringify(message))
    const safe = message.role === 'assistant' && typeof message.content === 'string' && !message.tool_calls && !message.toolCalls && !message.function_call
    if (safe && seen.has(key) && !isProtectedMessage(message, index, messages)) {
      removed.push({ ...message, duplicateOf: seen.get(key) })
      continue
    }
    seen.set(key, output.length)
    output.push({ ...message })
  }
  return { messages: output, removed }
}

export function optimizeToolOutput(text, options = {}) {
  const raw = String(text ?? '')
  const lines = raw.split(/\r?\n/)
  const maxTokens = Math.max(1, Number(options.maxTokens) || 2400)
  const keep = []
  const seen = new Set()
  for (const line of lines) {
    // Never drop unique lines or normalize code, indentation, paths or case.
    // Fenced code is kept verbatim. Only repeated log/noise lines are collapsed.
    const repeatable = !raw.includes('```') && /^(?:noise|VERBOSE\b|DEBUG\b|TRACE\b|INFO\b|ERROR\b|WARNING\b|WARN\b)/.test(line)
    if (repeatable && seen.has(line)) continue
    keep.push(line)
    seen.add(line)
  }
  const result = raw.includes('```') ? raw : keep.join('\n')
  const budgetExceeded = estimateTokens(result) > maxTokens
  return {
    text: result,
    originalTokens: estimateTokens(raw),
    optimizedTokens: estimateTokens(result),
    savedTokens: Math.max(0, estimateTokens(raw) - estimateTokens(result)),
    retainedLines: result.split('\n').length,
    originalLines: lines.length,
    budgetExceeded, requires_action: budgetExceeded,
    status: budgetExceeded ? 'budget_exceeded' : 'ok'
  }
}

export function compactMessages(messages, options = {}) {
  const input = Array.isArray(messages) ? messages.map((message) => ({ ...message })) : []
  const budget = Math.max(1, Number(options.maxTokens) || 100000)
  const deduped = dedupeMessages(input)
  const current = deduped.messages
  const beforeTokens = estimateTokens(input)
  const afterTokens = estimateTokens(current)
  const budgetExceeded = afterTokens > budget
  return {
    messages: current, summary: null, archived: deduped.removed,
    beforeTokens, afterTokens, savedTokens: Math.max(0, beforeTokens - afterTokens),
    strategy: 'exact-dedupe', budgetTokens: budget, budgetExceeded,
    requires_action: budgetExceeded, status: budgetExceeded ? 'budget_exceeded' : 'ok'
  }
}

export function buildMemoryContext(memories, options = {}) {
  const limit = Math.max(0, Number(options.maxTokens) || 1800)
  const selected = []
  let used = 0
  for (const memory of searchMemories(memories, options.query || '', options)) {
    const line = `- [${memory.category}] ${memory.content} (source: ${memory.source_reference || 'local'})`
    const cost = estimateTokens(line)
    if (used + cost > limit) continue
    selected.push(line)
    used += cost
  }
  return { text: selected.join('\n'), memories: selected.length, tokens: used }
}
