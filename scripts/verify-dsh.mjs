// Real CLI smoke check. Requires an installed official CLI and a dedicated DSH_HOME.
// Never prints the DSH launch token, cookies, credentials or private session data.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const entry = process.env.DSH_CLI_ENTRY
const home = process.env.DSH_HOME
if (!entry || !home) throw new Error('Set DSH_CLI_ENTRY and an isolated DSH_HOME first')
if (!fs.existsSync(entry)) throw new Error('DSH_CLI_ENTRY does not exist')
const child = spawn(process.execPath, [entry, 'web', '--host', '127.0.0.1', '--port', '0', '--no-open'], {
  env: process.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
})
const report = { cliVersion: JSON.parse(fs.readFileSync(path.resolve(entry, '../../package.json'), 'utf8')).version, checks: [] }
let output = ''
const started = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('DSH startup timed out')), 60000)
  const accept = (chunk) => {
    output += chunk.toString()
    const match = output.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)
    if (match) { clearTimeout(timer); resolve(match[0]) }
  }
  child.stdout.on('data', accept)
  child.stderr.on('data', accept)
  child.once('error', (error) => { clearTimeout(timer); reject(error) })
  child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`DSH exited before readiness (${code})`)) })
})

try {
  const launch = await started
  const base = new URL(launch).origin
  const exchange = await fetch(launch, { redirect: 'manual', signal: AbortSignal.timeout(5000) })
  const cookies = exchange.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ')
  assert.ok(cookies, 'Official launch-token exchange must issue a cookie')
  report.checks.push({ name: 'authenticated launch-token exchange', status: exchange.status })
  async function request(endpoint, options = {}) {
    return fetch(base + endpoint, { ...options, signal: AbortSignal.timeout(5000), headers: { Cookie: cookies, ...options.headers } })
  }
  // The listener announces its URL before all sibling plugins settle.
  for (let attempt = 0; attempt < 4; attempt++) {
    const ready = await request('/dsh-contextpilot/api/status')
    await ready.arrayBuffer()
    if (ready.status === 200) break
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  for (const endpoint of ['/dsh-contextpilot/api/status', '/dsh-contextpilot/api/stats', '/dsh-contextpilot']) {
    const response = await request(endpoint)
    report.checks.push({ name: endpoint, status: response.status })
    assert.equal(response.status, 200, `${endpoint} must return 200`)
    if (endpoint.endsWith('/status')) {
      const status = await response.json()
      assert.equal(status.version, '1.0.0')
      assert.equal(status.ok, true)
    } else if (endpoint.endsWith('/stats')) {
      assert.equal((await response.json()).estimated, true)
    } else assert.match(await response.text(), /DSH ContextPilot/)
  }
  const unauthenticated = await fetch(base + '/dsh-contextpilot/api/status', { signal: AbortSignal.timeout(5000) })
  assert.equal(unauthenticated.status, 401)
  report.checks.push({ name: 'unauthenticated plugin request rejected', status: unauthenticated.status })
  const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const memory = await request('/dsh-contextpilot/api/memory', json({
    projectId: '__contextpilot_smoke__', category: 'test', content: 'Synthetic CLI smoke memory; no personal information.'
  }))
  assert.equal(memory.status, 201)
  const saved = (await memory.json()).memory
  assert.ok(saved.memory_id)
  report.checks.push({ name: 'synthetic memory saved', status: memory.status, mergedFromPreviousRun: saved.merged })
  const recalled = await request('/dsh-contextpilot/api/memory/search?q=Synthetic&project=__contextpilot_smoke__')
  assert.ok((await recalled.json()).memories.some((item) => item.memory_id === saved.memory_id))
  const isolated = await request('/dsh-contextpilot/api/memory/search?q=Synthetic&project=__other_smoke_project__')
  assert.equal((await isolated.json()).memories.length, 0)
  report.checks.push({ name: 'live memory search and project isolation', passed: true })
  const compact = await request('/dsh-contextpilot/api/compact', json({ messages: [
    { role: 'system', content: 'Keep synthetic constraints.' },
    { role: 'assistant', content: 'Repeated synthetic result.'.repeat(20) },
    { role: 'assistant', content: 'Repeated synthetic result.'.repeat(20) },
    { role: 'user', content: 'Current synthetic request.' }
  ] }))
  assert.equal(compact.status, 200)
  const optimized = await compact.json()
  assert.equal(optimized.messages.at(-1).content, 'Current synthetic request.')
  assert.ok(optimized.savedTokens > 0)
  report.checks.push({ name: 'live explicit compaction and archive write', passed: true, estimated: optimized.estimated })
  const overflow = await request('/dsh-contextpilot/api/compact', json({ messages: [
    { role: 'system', content: 'critical constraint'.repeat(100) },
    { role: 'user', content: 'Current request must survive.' }
  ], maxTokens: 10 }))
  assert.equal(overflow.status, 422)
  assert.equal((await overflow.json()).requires_action, true)
  report.checks.push({ name: 'impossible budget rejected without dropping constraints', status: 422 })
  const backup = await (await request('/dsh-contextpilot/api/export')).json()
  assert.ok(backup.archive_contents.some((archive) => archive.payload.messages?.at(-1)?.content === 'Current synthetic request.'))
  report.checks.push({ name: 'full HTTP backup includes original archive payloads', passed: true })
  if (process.env.DSH_BROWSER_MODULE) {
    const { chromium } = await import(pathToFileURL(process.env.DSH_BROWSER_MODULE).href)
    const browser = await chromium.launch({ executablePath: process.env.DSH_CHROME_PATH, headless: true })
    try {
      const context = await browser.newContext({ viewport: { width: 1365, height: 900 }, acceptDownloads: true })
      await context.request.get(launch) // official exchange, cookies remain in memory
      const page = await context.newPage()
      const errors = []
      const failedResources = []
      page.on('response', (response) => { if (response.status() >= 400) failedResources.push({ path: new URL(response.url()).pathname, status: response.status() }) })
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => { if (message.type() === 'error') errors.push({ text: message.text(), path: message.location().url ? new URL(message.location().url).pathname : '' }) })
      await page.goto(base + '/dsh-contextpilot')
      await page.locator('#cards .num').first().waitFor()
      assert.equal(await page.title(), 'DSH ContextPilot')
      assert.ok(await page.locator('#cards .num').count() >= 7)
      const refresh = page.waitForResponse((response) => response.url().endsWith('/api/stats') && response.status() === 200)
      await page.getByRole('button', { name: '刷新', exact: true }).click()
      await refresh
      const downloadPending = page.waitForEvent('download')
      await page.getByRole('button', { name: '导出数据', exact: true }).click()
      assert.equal((await downloadPending).suggestedFilename(), 'contextpilot-export.json')
      const screenshots = process.env.CONTEXTPILOT_SCREENSHOT_DIR
      if (screenshots) {
        fs.mkdirSync(screenshots, { recursive: true })
        await page.screenshot({ path: path.join(screenshots, 'dashboard-desktop.png'), fullPage: true })
      }
      await page.setViewportSize({ width: 390, height: 844 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (screenshots) await page.screenshot({ path: path.join(screenshots, 'dashboard-mobile.png'), fullPage: true })
      assert.deepEqual(errors, [], JSON.stringify(failedResources))
      report.checks.push({ name: 'authenticated Chrome Dashboard: desktop/mobile, refresh/export, no console errors', passed: true })
    } finally { await browser.close() }
  }
  report.passed = true
} catch (error) {
  report.passed = false
  report.error = error.message
} finally {
  child.kill()
  // Scrub launch URLs even on a failed assertion before reporting diagnostics.
  report.diagnostics = output.replace(/([?&]token=)[^\s"'<>]+/g, '$1<redacted>').slice(-4000)
  console.log(JSON.stringify(report, null, 2))
  if (!report.passed) process.exitCode = 1
}
