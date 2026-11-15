// Mounted only by verify-lifecycle-dsh.mjs in its dedicated synthetic DSH_HOME.
// This is a deterministic Provider on the real official Web/Agent/Session host.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { MemoryStore } from '../../lib/storage.js'

const modules = process.env.DSH_NODE_MODULES
if (!modules || process.env.CONTEXTPILOT_PHASE1_FIXTURE !== 'isolated-local-provider') throw new Error('Explicit isolated fixture environment required')
const { LlmAdapter, LlmError, createUserMessage } = await import(pathToFileURL(path.join(modules, '@deepseek-ai/dsh-llm/lib/index.js')).href)
export const name = 'contextpilot-phase1-test-only'
export const inject = ['llm', 'agents', 'sessions', 'sessionPersistence', 'commands', 'workspaceRegistry', 'webServer', 'connection']

export function apply(ctx) {
  const requests = []
  const diagnostics = []
  ctx.on('agent/error', ({ error }) => diagnostics.push(error?.stack || String(error)))
  ctx.on('session/event', (_session, event) => { if (event.type === 'turn/end') diagnostics.push(JSON.stringify(event.data)) })
  let retryOnce = false
  let toolOnce = false
  let failOnce = false
  let cancelTarget
  class LocalProvider extends LlmAdapter {
    async *stream(options) {
      if (!options.purpose) requests.push({ sessionId: options.sessionId, messages: structuredClone(options.messages) })
      if (retryOnce && !options.purpose) { retryOnce = false; throw new LlmError('Synthetic retry test', 'SYNTHETIC_RETRY') }
      if (cancelTarget && !options.purpose) {
        const target = cancelTarget; cancelTarget = null
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: 'Synthetic partial response.' }
        target.cancel({ kind: 'user' })
        yield { type: 'finish', reason: { kind: 'aborted', failure: { message: 'Synthetic cancellation', code: 'ABORTED' } } }
        return
      }
      if (failOnce && !options.purpose) {
        failOnce = false
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'Synthetic terminal failure', code: 'INVALID_REQUEST', status: 400 } } }
        return
      }
      if (toolOnce && !options.purpose) {
        toolOnce = false
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'contextpilot-synthetic-call', name: 'contextpilot_unregistered_readonly_probe', arguments: '{}' } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
        return
      }
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: 'Synthetic local provider response.' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Synthetic local provider response.' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
  ctx.llm.registerAdapter(['contextpilot-local-test'], new LocalProvider())
  ctx.on('agent/request-error', async ({ provider, failure }, next) => {
    if (provider === 'contextpilot-local-test' && JSON.stringify(failure).includes('SYNTHETIC_RETRY')) return { kind: 'retry' }
    return await next()
  })
  const handles = new Set()
  const store = new MemoryStore()
  const checks = []
  const mark = name => checks.push({ name, passed: true })
  const route = { provider: 'contextpilot-local-test', model: 'synthetic-no-billing' }
  async function create(cwd) {
    const handle = await ctx.agents.create({ sessionId: randomUUID(), meta: { cwd }, agentOptions: route })
    handles.add(handle)
    return handle
  }
  async function close(handle) { await ctx.sessions.flush(handle.agent.session); await handle.dispose(); handles.delete(handle) }
  async function turn(handle, text) {
    const message = createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
    const before = structuredClone(message)
    const offset = requests.length
    handle.agent.followup(message)
    await handle.agent.whenIdle()
    await ctx.sessions.flush(handle.agent.session)
    assert.deepEqual(message, before)
    const own = requests.slice(offset).filter(item => item.sessionId === handle.agent.session.id).map(item => item.messages)
    assert.ok(own.length, 'Real agent loop must reach registered local provider: ' + diagnostics.join('\n'))
    assert.ok(own.every(request => request.some(m => m.id === message.id && JSON.stringify(m.content) === JSON.stringify(message.content))), 'Original human ID/content must reach every request unchanged')
    return own
  }
  const memoryTexts = request => request.filter(m => m.role === 'user' && m.source?.kind === 'runtime-context').map(m => JSON.stringify(m.content)).join('\n')
  async function phase1() {
    const aPath = path.join(process.env.DSH_HOME, 'synthetic-project-A')
    const bPath = path.join(process.env.DSH_HOME, 'synthetic-project-B')
    fs.mkdirSync(aPath, { recursive: true }); fs.mkdirSync(bPath, { recursive: true })
    const a = await create(aPath)
    await turn(a, '确认：数据库使用 PostgreSQL。')
    // session/event capture is a post-commit microtask; yield before reading its store.
    await new Promise(resolve => setImmediate(resolve))
    const queued = store.snapshot().review_queue
    assert.equal(queued.length, 1)
    assert.equal(store.snapshot().memories.length, 0)
    const projectA = queued[0].project_id
    const approval = await ctx.commands.execute(a.agent, `/memory approve ${queued[0].candidate_id}`, [], new AbortController().signal)
    assert.equal(approval.result.kind, 'success')
    mark('completed human decision enters review; explicit approval creates memory')
    const id = a.agent.session.id
    await close(a)
    const a2 = await create(aPath)
    const recalled = await turn(a2, '数据库应该使用什么？')
    assert.match(memoryTexts(recalled.at(-1)), /PostgreSQL/, JSON.stringify(recalled.at(-1)))
    assert.ok(recalled.at(-1).filter(m => JSON.stringify(m.content).includes('PostgreSQL')).every(m => m.role === 'user'))
    mark('new Session automatically recalls approved project memory through official user context')
    const b = await create(bPath)
    await turn(b, '确认：数据库使用 SQLite。')
    await new Promise(resolve => setImmediate(resolve))
    const pendingB = store.snapshot().review_queue.find(item => item.status === 'pending')
    store.review(pendingB.candidate_id, 'approve')
    const bRequests = await turn(b, '数据库应该使用什么？')
    assert.match(memoryTexts(bRequests.at(-1)), /SQLite/)
    assert.doesNotMatch(JSON.stringify(bRequests.at(-1)), /PostgreSQL/)
    mark('A/B official Workspace identity and concurrent live Session isolation')
    const [parallelA, parallelB] = await Promise.all([turn(a2, '数据库应该使用什么？'), turn(b, '数据库应该使用什么？')])
    assert.match(memoryTexts(parallelA.at(-1)), /PostgreSQL/)
    assert.doesNotMatch(memoryTexts(parallelA.at(-1)), /SQLite/)
    assert.match(memoryTexts(parallelB.at(-1)), /SQLite/)
    assert.doesNotMatch(memoryTexts(parallelB.at(-1)), /PostgreSQL/)
    mark('simultaneous A/B agent requests retain separate memory snapshots')
    const irrelevant = await turn(a2, 'astronomy nebula unrelated question')
    // The host emits a superseding empty snapshot; historical snapshots may remain in history.
    const latestContext = irrelevant.at(-1).filter(m => m.source?.kind === 'runtime-context').at(-1)
    assert.doesNotMatch(JSON.stringify(latestContext?.content || ''), /PostgreSQL/)
    mark('unrelated task clears current memory snapshot')
    for (const line of ['/context status', '/context stats', '/context budget', '/context compact', '/memory search 数据库', '/memory pin explicit synthetic pinned fact', '/memory review', '/memory export', '/memory forget explicit synthetic pinned fact']) {
      const execution = await ctx.commands.execute(a2.agent, line, [], new AbortController().signal)
      assert.equal(execution.result.kind, 'success')
      assert.ok(execution.result.text)
    }
    assert.ok(!store.snapshot().memories.some(memory => memory.project_id === projectA && memory.content === 'explicit synthetic pinned fact'))
    mark('native command registry executes /context and /memory with official result protocol')
    store.addMemory({ project_id: projectA, content: 'literal marker {{unresolved_variable}} database' })
    retryOnce = true
    const retries = await turn(a2, 'literal marker database')
    assert.equal(retries.length, 2)
    for (const request of retries) {
      const matching = request.filter(m => m.source?.kind === 'runtime-context' && JSON.stringify(m.content).includes('{{unresolved_variable}}'))
      assert.equal(matching.length, 1)
    }
    mark('real request retry keeps one unchanged snapshot; interpolation disabled; streaming completes')
    toolOnce = true
    const toolRequests = await turn(a2, 'literal marker database tool pairing probe')
    assert.equal(toolRequests.length, 2)
    const call = toolRequests.at(-1).flatMap(m => m.content || []).find(b => b.type === 'tool-call' && b.id === 'contextpilot-synthetic-call')
    const result = toolRequests.at(-1).find(m => m.role === 'tool' && m.toolCallId === call?.id)
    assert.ok(call); assert.ok(result)
    assert.equal(result.isError, true) // Unknown tool is rejected safely; no shell execution.
    mark('tool-call/result IDs remain paired across the official two-step loop (unknown tool safely rejected)')
    const suppressedAgent = await ctx.agents.create({ sessionId: randomUUID(), meta: { cwd: aPath }, agentOptions: route, setup: agentCtx => { agentCtx.systemPrompt.suppressRuntimeContext() } })
    handles.add(suppressedAgent)
    const suppressed = await turn(suppressedAgent, '数据库应该使用什么？')
    assert.doesNotMatch(JSON.stringify(suppressed.at(-1)), /PostgreSQL|ContextPilot Retrieved Project Memory/)
    mark('official optional-context suppression is respected')
    const beforeFailure = store.snapshot().review_queue.length
    failOnce = true
    await turn(a2, '确认：失败轮次不应保存长期约束。')
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(store.snapshot().review_queue.length, beforeFailure)
    mark('terminal model failure does not capture uncompleted user decisions')
    cancelTarget = a2.agent
    await turn(a2, '确认：取消轮次不应保存长期约束。')
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(store.snapshot().review_queue.length, beforeFailure)
    mark('user cancellation during a real streamed turn does not capture partial results')
    store.updateConfig({ enabled: false })
    const disabledAgent = await create(aPath)
    const disabled = await turn(disabledAgent, '数据库应该使用什么？')
    assert.doesNotMatch(JSON.stringify(disabled.at(-1)), /PostgreSQL|ContextPilot Retrieved Project Memory/)
    const command = await ctx.commands.execute(disabledAgent.agent, '/context status', [], new AbortController().signal)
    assert.equal(command.result.kind, 'success')
    mark('disabled automatic context leaves native streaming and commands working')
    store.updateConfig({ enabled: true })
    const unavailableAgent = await create(aPath)
    const original = fs.readFileSync(store.dbFile)
    fs.writeFileSync(store.dbFile, '{synthetic broken database')
    try {
      const fallback = await turn(unavailableAgent, '数据库应该使用什么？')
      assert.doesNotMatch(JSON.stringify(fallback.at(-1)), /PostgreSQL|ContextPilot Retrieved Project Memory/)
    } finally { fs.writeFileSync(store.dbFile, original) }
    mark('database unavailable: native real-host turn completes without recalled content')
    fs.writeFileSync(path.join(process.env.DSH_HOME, 'phase1-resume.json'), JSON.stringify({ session: id, project: projectA }))
    return { scenario: 'before-restart', checks }
  }
  async function phase2() {
    const saved = JSON.parse(fs.readFileSync(path.join(process.env.DSH_HOME, 'phase1-resume.json')))
    const resumed = await ctx.agents.resume({ resumeSessionId: saved.session, agentOptions: route })
    handles.add(resumed)
    const requests = await turn(resumed, '数据库应该使用什么？')
    assert.match(memoryTexts(requests.at(-1)), /PostgreSQL/)
    assert.equal(store.snapshot().sessions.find(item => item.session_id === saved.session).project_id, saved.project)
    mark('new DSH process resumes persisted Session, same Workspace and automatic project memory')
    return { scenario: 'after-process-restart', checks }
  }
  ctx.webServer.register({ kind: 'exact', path: '/__contextpilot_phase1_test', handler: async (req, res) => {
    const rejection = ctx.connection.requestRejection(req)
    if (rejection) { res.writeHead(rejection); res.end(); return }
    try {
      const result = await (new URL(req.url, 'http://local').searchParams.get('phase') === '2' ? phase2() : phase1())
      for (const handle of [...handles]) await close(handle)
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...result, provider: 'local deterministic; no remote model or billing', passed: true }))
    } catch (error) {
      for (const handle of [...handles]) await close(handle).catch(() => {})
      res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ passed: false, checks, error: error.stack }))
    }
  } })
}
