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
    const text = typeof message.content === 'string' ? message.content : JSON.stringify(message.content ?? '')
    const key = `${message.role ?? 'unknown'}:${hashText(normalizeText(text))}`
    if (seen.has(key) && !isProtectedMessage(message, index, messages)) {
      removed.push({ ...message, duplicateOf: seen.get(key) })
      continue
    }
    seen.set(key, output.length)
    output.push({ ...message })
  }
  return { messages: output, removed }
}

function importantLine(line) {
  return /\b(error|exception|failed|failure|warning|warn|exit code|traceback|assert|todo|next step|decision)\b/i.test(line) ||
    /(?:[A-Za-z]:\\|\/|\.\/(?:[\w.-]+\/)|\.(?:js|mjs|ts|py|json|yaml|yml|md|ps1|sh)\b)/i.test(line) ||
    /^\s*(?:at |#?\d+[:.)]|[-*]\s)/.test(line)
}

export function optimizeToolOutput(text, options = {}) {
  const raw = String(text ?? '')
  const lines = raw.split(/\r?\n/)
  const maxTokens = Math.max(64, Number(options.maxTokens) || 2400)
  const keep = []
  const seen = new Set()
  for (const line of lines) {
    const normalized = normalizeText(line)
    if (!normalized || seen.has(normalized)) continue
    if (importantLine(line)) { keep.push(line); seen.add(normalized) }
  }
  if (!keep.length) keep.push(...lines.slice(0, 20))
  let result = keep.join('\n')
  if (estimateTokens(result) > maxTokens) {
    const budget = Math.max(32, maxTokens - 24)
    const selected = []
    let used = 0
    for (const line of keep) {
      const cost = estimateTokens(line)
      if (used + cost > budget) continue
      selected.push(line)
      used += cost
    }
    result = selected.join('\n') + `\n[ContextPilot: omitted ${Math.max(0, lines.length - selected.length)} low-signal lines; full output archived]`
  }
  return {
    text: result,
    originalTokens: estimateTokens(raw),
    optimizedTokens: estimateTokens(result),
    savedTokens: Math.max(0, estimateTokens(raw) - estimateTokens(result)),
    retainedLines: result.split('\n').length,
    originalLines: lines.length
  }
}

function summarizeMessages(messages) {
  const facts = []
  const seen = new Set()
  for (const message of messages) {
    const content = typeof message.content === 'string' ? message.content : JSON.stringify(message.content ?? '')
    const clean = content.replace(/\s+/g, ' ').trim()
    if (!clean) continue
    const candidate = clean.length > 320 ? `${clean.slice(0, 317)}...` : clean
    const key = normalizeText(candidate)
    if (seen.has(key)) continue
    seen.add(key)
    facts.push(`${message.role ?? 'message'}: ${candidate}`)
    if (facts.length >= 24) break
  }
  return facts.join('\n') || '(no extractable content)'
}

export function compactMessages(messages, options = {}) {
  const input = Array.isArray(messages) ? messages.map((message) => ({ ...message })) : []
  const budget = Math.max(256, Number(options.maxTokens) || 100000)
  const recent = Math.max(2, Number(options.recentMessages) || 12)
  const deduped = dedupeMessages(input)
  let current = deduped.messages
  if (estimateTokens(current) <= budget) {
    return { messages: current, summary: null, archived: deduped.removed, beforeTokens: estimateTokens(input), afterTokens: estimateTokens(current), savedTokens: estimateTokens(input) - estimateTokens(current), strategy: 'dedupe-only' }
  }
  const currentRequest = current.at(-1)
  const head = current.filter((message, index) => isProtectedMessage(message, index, current) && index !== current.length - 1)
  const tail = current.slice(-recent - 1).filter((message) => !head.includes(message) && message !== currentRequest)
  const middle = current.filter((message) => !head.includes(message) && !tail.includes(message) && message !== currentRequest)
  const summary = middle.length ? {
    role: 'system',
    content: `[ContextPilot summary; source messages remain archived]\n${summarizeMessages(middle)}`,
    protected: true,
    sourceCount: middle.length
  } : null
  if (summary) {
    const summaryBudget = Math.max(32, Math.floor(budget * 0.2))
    if (estimateTokens(summary.content) > summaryBudget) {
      summary.content = `${summary.content.slice(0, summaryBudget * 4)}...\n[summary truncated to budget]`
    }
  }
  current = [...head, ...(summary ? [summary] : []), ...tail, ...(currentRequest ? [currentRequest] : [])]
  if (estimateTokens(current) > budget) {
    const trimmed = []
    let used = 0
    for (const message of current) {
      const cost = estimateTokens(message.content)
      if (isProtectedMessage(message, current.indexOf(message), current) || used + cost <= budget) {
        trimmed.push(message)
        used += cost
      }
    }
    current = trimmed
  }
  return { messages: current, summary, archived: [...deduped.removed, ...middle], beforeTokens: estimateTokens(input), afterTokens: estimateTokens(current), savedTokens: Math.max(0, estimateTokens(input) - estimateTokens(current)), strategy: summary ? 'dedupe+extractive-summary' : 'dedupe+budget-trim' }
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
