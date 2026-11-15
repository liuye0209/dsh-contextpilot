import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MemoryStore } from './storage.js'
import { installLifecycle } from './lifecycle.js'
import { buildMemoryContext, compactMessages, estimateTokens, optimizeToolOutput, searchMemories } from './engine.js'

export const name = 'dsh-contextpilot'
export const inject = ['webServer', 'connection', 'commands']

const API_BASE = '/dsh-contextpilot'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version

function resolveService(ctx, key) {
  try { if (typeof ctx.get === 'function' && ctx.get(key)) return ctx.get(key) } catch { /* optional service */ }
  return ctx?.[key]
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': String(body.length) })
  res.end(body)
}

function sendText(res, status, type, text) {
  const body = Buffer.from(text, 'utf8')
  res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'Content-Length': String(body.length) })
  res.end(body)
}

function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) { req.destroy(); resolve(''); return }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', () => resolve(''))
  })
}

function parseJson(text) {
  try { return text ? JSON.parse(text) : null } catch { return null }
}

function dashboardHtml() {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DSH ContextPilot</title><link rel="icon" href="data:,">
<style>
:root{color-scheme:dark;font:14px/1.5 system-ui,sans-serif;background:#0b1020;color:#e7ecff}body{margin:0;padding:24px;max-width:1100px;margin-inline:auto}h1{margin:0 0 4px}p{color:#9ca8c7}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}.card{background:#141c33;border:1px solid #2a3759;border-radius:12px;padding:16px}.num{font-size:26px;font-weight:700}.muted{color:#93a1c4;font-size:12px}.toolbar{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0}button{background:#5d7cff;color:#fff;border:0;border-radius:8px;padding:8px 12px;cursor:pointer}button.secondary{background:#263250}pre{white-space:pre-wrap;max-height:360px;overflow:auto;background:#0a0f1e;padding:12px;border-radius:8px}
</style></head><body><h1>DSH ContextPilot</h1><p>本地优先记忆、检索和上下文优化面板。估算值会明确标记。</p>
<div class="toolbar"><button onclick="loadAll()">刷新</button><button class="secondary" onclick="compactDemo()">用示例检查压缩</button><button class="secondary" onclick="downloadExport()">导出数据</button></div>
<div id="cards" class="grid"></div><div class="card" style="margin-top:12px"><b>最近压缩记录</b><pre id="log">加载中…</pre></div>
<script>
const $=id=>document.getElementById(id); async function api(path,opt){const r=await fetch('/dsh-contextpilot/api'+path,opt);return r.json()}
async function loadAll(){const [s,st]=await Promise.all([api('/status'),api('/stats')]);$('cards').innerHTML=[['状态',s.enabled?'已启用':'已暂停'],['输入 Token',st.usage.inputTokens+'（累计）'],['优化后 Token',st.usage.optimizedInputTokens+'（累计）'],['节省 Token',st.usage.savedTokens],['记忆',st.memoryCount],['项目',st.projectCount],['压缩比例',st.usage.inputTokens?((1-st.usage.optimizedInputTokens/st.usage.inputTokens)*100).toFixed(1)+'%':'0%']].map(x=>'<div class="card"><div class="muted">'+x[0]+'</div><div class="num">'+x[1]+'</div></div>').join('');$('log').textContent=JSON.stringify(st.recentCompression,null,2)}
async function compactDemo(){const r=await api('/compact',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'重复需求：保留项目路径和错误信息。'},{role:'assistant',content:'已记录。'},{role:'user',content:'重复需求：保留项目路径和错误信息。'},{role:'tool',content:'WARNING path C:\\demo\\app.js\\nnoise\\nERROR build failed'}],maxTokens:80})});alert('压缩前 '+r.beforeTokens+'，压缩后 '+r.afterTokens+'，节省 '+r.savedTokens)}
async function downloadExport(){const r=await api('/export');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'}));a.download='contextpilot-export.json';a.click()}
loadAll();
</script></body></html>`
}

function commandText(invocation) {
  if (typeof invocation === 'string') return invocation.trim()
  return String(invocation?.args || invocation?.input || invocation?.text || '').trim()
}

function registerCommands(ctx, store, log, lifecycle) {
  const commands = resolveService(ctx, 'commands')
  if (!commands || typeof commands.register !== 'function') return false
  const handler = async (group, invocation) => {
    const input = typeof invocation?.rawInput === 'string' ? invocation.rawInput.trim() : commandText(invocation).replace(new RegExp(`^/?${group}\\s*`), '')
    const [sub, ...rest] = input.split(/\s+/).filter(Boolean)
    const association = invocation?.agent ? lifecycle.association(invocation.agent.session.id) : null
    const projectId = association?.project_id || (!invocation?.agent ? store.config().activeProject : null)
    if (group === 'memory') {
      if (!projectId && sub !== 'export') throw new Error('无法确认当前 Session 的项目身份')
      if (sub === 'search') return JSON.stringify(searchMemories(store.snapshot().memories, rest.join(' '), { projectId, limit: store.config().memoryRecallLimit }), null, 2)
      if (sub === 'pin') return JSON.stringify(store.addMemory({ project_id: projectId, session_id: invocation?.agent?.session.id, content: rest.join(' '), category: 'long_term', pinned: true, importance: 1, source_reference: 'command:/memory pin' }), null, 2)
      if (sub === 'forget') {
        const query = rest.join(' ').toLowerCase().trim()
        if (!query) throw new Error('A nonempty forget query is required')
        const snapshot = store.snapshot()
        const matches = snapshot.memories.filter(m => m.project_id === projectId && JSON.stringify(m).toLowerCase().includes(query))
        const reviews = snapshot.review_queue.filter(m => m.project_id === projectId && JSON.stringify(m).toLowerCase().includes(query))
        const ids = new Set([...matches.map(m => m.memory_id), ...reviews.map(m => m.candidate_id)])
        for (const id of ids) store.deleteMemories(id, { projectId })
        return `已删除 ${matches.length} 条记忆及 ${reviews.length} 条审核记录。`
      }
      if (sub === 'review') return JSON.stringify(store.snapshot().review_queue.filter(item => item.project_id === projectId), null, 2)
      if (sub === 'approve' || sub === 'reject') {
        const candidate = store.snapshot().review_queue.find(item => item.candidate_id === rest[0] && item.project_id === projectId)
        if (!candidate) throw new Error('Candidate not found in project')
        return JSON.stringify(store.review(candidate.candidate_id, sub), null, 2)
      }
      if (sub === 'export') return JSON.stringify(store.exportData(), null, 2)
      return '用法：/memory search|pin|forget|export|review|approve|reject <内容或ID>'
    }
    if (group === 'context') {
      if (sub === 'status' || sub === 'stats') return JSON.stringify({ ...statusPayload(store), scope: { session_id: invocation?.agent?.session.id || null, project_id: projectId, verified: Boolean(association) } }, null, 2)
      if (sub === 'budget') return JSON.stringify(store.config(), null, 2)
      if (sub === 'compact') return '显式无损压缩请从 ContextPilot API 或面板提交 messages；自动记忆使用官方用户级 context 快照。'
      return '用法：/context status|stats|budget|compact'
    }
    return '用法：/context status|stats|budget|compact；/memory search|pin|forget|export'
  }
  for (const command of [
    { name: 'context', description: 'ContextPilot context status, stats and budget' },
    { name: 'memory', description: 'ContextPilot memory search, pin, forget and export' }
  ]) {
    try { commands.register({ ...command, handler: async invocation => {
      try { return { kind: 'success', text: await handler(command.name, invocation) } }
      catch (error) { return { kind: 'error', text: error.message } }
    } }) } catch (error) { log('warn', `命令注册失败：${error.message}`) }
  }
  return true
}

function statusPayload(store) {
  const snapshot = store.snapshot()
  return {
    enabled: snapshot.config.enabled,
    autoCompact: snapshot.config.autoCompact,
    activeProject: snapshot.config.activeProject,
    compatibility: { dshVersion: '0.2.2-rc.1', contextHook: true, contextIntegration: 'official user-context + agent/pre-step', toolOutputHook: false, dashboard: true, nativeCommandInvocationVerified: true, nativeCommandProtocol: 'rawInput/CommandResult' },
    memoryCount: snapshot.memories.length,
    projectCount: snapshot.projects.length,
    sessionCount: snapshot.sessions.length,
    archiveCount: snapshot.archives.length,
    dataDir: store.dataDir
  }
}

function apply(ctx) {
  const logCandidate = resolveService(ctx, 'logger')
  const log = (level, message) => {
    try {
      const sink = typeof logCandidate === 'function' ? logCandidate(name) : logCandidate
      if (sink?.[level]) sink[level](`[${name}] ${message}`)
      else if (level === 'error') console.error(`[${name}] ${message}`)
    } catch { /* plugin must not break host startup */ }
  }
  const store = new MemoryStore()
  const lifecycle = installLifecycle(ctx, store, log)
  registerCommands(ctx, store, log, lifecycle)
  const webServer = resolveService(ctx, 'webServer')
  const connection = resolveService(ctx, 'connection')
  const disposers = []
  const rejectUntrusted = (req, res) => {
    try {
      if (!connection || typeof connection.requestRejection !== 'function') throw new Error('trust service unavailable')
      const code = connection.requestRejection(req)
      if (code === undefined || code === null || code === false) return false
      if (!Number.isInteger(code) || code < 400 || code > 599) throw new Error('invalid trust decision')
      res.statusCode = code
      res.end()
      return true
    } catch {
      res.statusCode = 503
      res.end()
      return true
    }
  }
  if (!webServer || typeof webServer.register !== 'function') {
    log('warn', 'webServer 不可用；保留本地存储与命令能力')
  } else {
    const register = (route) => webServer.register({ ...route, handler: async (req, res) => { if (rejectUntrusted(req, res)) return; return route.handler(req, res) } })
    disposers.push(register({ kind: 'exact', path: API_BASE, handler: (_req, res) => sendText(res, 200, 'text/html', dashboardHtml()) }))
    disposers.push(register({ kind: 'prefix', path: API_BASE, handler: async (req, res) => {
      const url = new URL(req.url || '/', 'http://contextpilot.local')
      const route = url.pathname.slice(`${API_BASE}/`.length)
      const method = (req.method || 'GET').toUpperCase()
      if (route === 'api/status' && method === 'GET') return sendJson(res, 200, { ok: true, version: VERSION, ...statusPayload(store) })
      if (route === 'api/stats' && method === 'GET') {
        const snap = store.snapshot()
        return sendJson(res, 200, { ok: true, memoryCount: snap.memories.length, projectCount: snap.projects.length, sessionCount: snap.sessions.length, archiveCount: snap.archives.length, usage: snap.usage, recentCompression: snap.compression_log.slice(0, 20), estimated: true })
      }
      if (route === 'api/config' && method === 'GET') return sendJson(res, 200, { ok: true, config: store.config() })
      if (route === 'api/lifecycle' && method === 'GET') return sendJson(res, 200, { ok: true, ...lifecycle.telemetry, healthy: store.refresh() })
      if (route === 'api/review' && method === 'GET') return sendJson(res, 200, { ok: true, candidates: store.snapshot().review_queue.filter(item => !url.searchParams.get('project') || item.project_id === url.searchParams.get('project')) })
      if (route === 'api/review' && method === 'POST') {
        const body = parseJson(await readBody(req))
        try { if (!body) throw new Error('invalid json'); return sendJson(res, 200, { ok: true, candidate: store.review(body.candidate_id, body.action) }) }
        catch (error) { return sendJson(res, 400, { ok: false, error: error.message }) }
      }
      if (route === 'api/memory/approve' && method === 'POST') {
        const body = parseJson(await readBody(req))
        try { if (!body) throw new Error('invalid json'); return sendJson(res, 200, { ok: true, memory: store.approveMemory(body.memory_id, body.project_id) }) }
        catch (error) { return sendJson(res, 400, { ok: false, error: error.message }) }
      }
      if (route === 'api/config' && method === 'POST') { const body = parseJson(await readBody(req)); if (!body) return sendJson(res, 400, { ok: false, error: 'invalid json' }); return sendJson(res, 200, { ok: true, config: store.updateConfig(body.patch || body) }) }
      if (route === 'api/memory/search' && method === 'GET') return sendJson(res, 200, { ok: true, memories: searchMemories(store.snapshot().memories, url.searchParams.get('q') || '', { projectId: url.searchParams.get('project') || store.config().activeProject, limit: Number(url.searchParams.get('limit') || store.config().memoryRecallLimit) }) })
      if (route === 'api/memory' && method === 'POST') { const body = parseJson(await readBody(req)); if (!body) return sendJson(res, 400, { ok: false, error: 'invalid json' }); try { return sendJson(res, 201, { ok: true, memory: store.addMemory(body) }) } catch (error) { return sendJson(res, 400, { ok: false, error: error.message }) } }
      if (route === 'api/memory' && method === 'DELETE') { const body = parseJson(await readBody(req)); return sendJson(res, 200, { ok: true, removed: store.deleteMemories(body?.query || url.searchParams.get('q')) }) }
      if (route === 'api/compact' && method === 'POST') {
        const body = parseJson(await readBody(req)); if (!body || !Array.isArray(body.messages)) return sendJson(res, 400, { ok: false, error: 'messages array is required' })
        if (!store.config().enabled) return sendJson(res, 200, { ok: true, disabled: true, messages: body.messages, beforeTokens: estimateTokens(body.messages), afterTokens: estimateTokens(body.messages), savedTokens: 0, strategy: 'disabled' })
        const cfg = store.config(); const result = compactMessages(body.messages, { maxTokens: body.maxTokens || Math.floor(cfg.maxContextTokens * cfg.compressionThreshold), recentMessages: body.recentMessages || cfg.recentMessages }); store.archive({ messages: body.messages, result }, 'compaction'); store.recordCompression({ beforeTokens: result.beforeTokens, afterTokens: result.afterTokens, savedTokens: result.savedTokens, strategy: result.strategy, retained: result.messages.length, archived: result.archived.length }); return sendJson(res, result.budgetExceeded ? 422 : 200, { ok: !result.budgetExceeded, ...result, estimated: true })
      }
      if (route === 'api/tool-output' && method === 'POST') {
        const body = parseJson(await readBody(req)); if (!body || typeof body.text !== 'string') return sendJson(res, 400, { ok: false, error: 'text is required' }); const result = optimizeToolOutput(body.text, { maxTokens: body.maxTokens || store.config().toolOutputTokens }); if (result.savedTokens > 0) store.archive({ text: body.text, result }, 'tool-output'); return sendJson(res, result.budgetExceeded ? 422 : 200, { ok: !result.budgetExceeded, ...result, estimated: true })
      }
      if (route === 'api/recall' && method === 'POST') { const body = parseJson(await readBody(req)) || {}; const result = buildMemoryContext(store.snapshot().memories, { query: body.query, projectId: body.projectId || store.config().activeProject, maxTokens: body.maxTokens || store.config().memoryRecallTokens, limit: body.limit || store.config().memoryRecallLimit }); return sendJson(res, result.budgetExceeded ? 422 : 200, { ok: !result.budgetExceeded, ...result, estimated: true }) }
      if (route === 'api/project' && method === 'POST') { const body = parseJson(await readBody(req)); if (!body) return sendJson(res, 400, { ok: false, error: 'invalid json' }); return sendJson(res, 201, { ok: true, project: store.upsertProject(body) }) }
      if (route === 'api/export' && method === 'GET') return sendJson(res, 200, store.exportData())
      if (route === 'api/import' && method === 'POST') { const body = parseJson(await readBody(req)); if (!body) return sendJson(res, 400, { ok: false, error: 'invalid json' }); return sendJson(res, 200, { ok: true, imported: store.importData(body, url.searchParams.get('mode') || 'merge') }) }
      if (route === 'api/reset' && method === 'POST') return sendJson(res, 200, { ok: true, reset: store.reset() })
      return sendJson(res, 404, { ok: false, error: 'not found' })
    } }))
  }
  if (typeof ctx.effect === 'function') ctx.effect(() => () => { for (const dispose of disposers) { try { dispose?.() } catch { /* noop */ } } })
  log('info', '已加载；自动记忆使用官方生命周期与用户级参考上下文')
}

export { apply }
