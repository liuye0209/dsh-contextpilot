// Explicit opt-in acceptance against the installed official CLI's real Web profile.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'

const root = process.env.CONTEXTPILOT_TEST_PACKAGE_ROOT ? path.resolve(process.env.CONTEXTPILOT_TEST_PACKAGE_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const entry = process.env.DSH_CLI_ENTRY
const home = process.env.CONTEXTPILOT_PHASE1_HOME
if (!entry || !home || !path.isAbsolute(home) || fs.existsSync(home)) throw new Error('Set DSH_CLI_ENTRY and a NEW absolute CONTEXTPILOT_PHASE1_HOME dedicated to synthetic acceptance data')
const modules = path.resolve(entry, '../../../..')
const profile = path.join(home, 'profiles/web')
fs.mkdirSync(profile, { recursive: true })
fs.writeFileSync(path.join(profile, 'package.json'), JSON.stringify({ name: 'contextpilot-isolated-phase1', private: true, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } } }))
fs.writeFileSync(path.join(profile, 'cordis.patch.yml'), '- insert:\n    - id: contextpilot-under-test\n      name: ' + JSON.stringify(path.join(root, 'lib/index.js').replaceAll('\\', '/')) + '\n    - id: contextpilot-phase1-test-only\n      name: ' + JSON.stringify(path.join(root, 'scripts/fixtures/phase1-host.mjs').replaceAll('\\', '/')) + '\n')
const report = { date: new Date().toISOString(), dshVersion: JSON.parse(fs.readFileSync(path.resolve(entry, '../../package.json'))).version, profile: 'real isolated official web', provider: 'local deterministic; no API billing', phases: [] }

async function phase(number) {
  const child = spawn(process.execPath, [entry, 'web', '--host', '127.0.0.1', '--port', '0', '--no-open'], { cwd: home, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, DSH_HOME: home, DSH_NODE_MODULES: modules, DSH_TELEMETRY_DISABLED: '1', CONTEXTPILOT_PHASE1_FIXTURE: 'isolated-local-provider' } })
  let output = ''
  const scrub = text => text.replace(/([?&]token=)[^\s"'<>]+/g, '$1<redacted>')
  try {
    const launch = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('official host readiness timed out')), 45000)
      const accept = chunk => { output += chunk; const url = output.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/); if (url) { clearTimeout(timer); resolve(url[0]) } }
      child.stdout.on('data', accept); child.stderr.on('data', accept)
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`official host exited ${code}`)) })
    })
    const exchange = await fetch(launch, { redirect: 'manual' })
    const cookie = exchange.headers.getSetCookie().map(item => item.split(';')[0]).join('; ')
    assert.ok(cookie)
    const base = new URL(launch).origin
    for (let attempt = 0; attempt < 40; attempt++) {
      const ready = await fetch(base + '/dsh-contextpilot/api/status', { headers: { Cookie: cookie } })
      await ready.arrayBuffer()
      if (ready.status === 200) break
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    const response = await fetch(base + `/__contextpilot_phase1_test?phase=${number}`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(45000) })
    const result = await response.json()
    report.phases.push(result)
    assert.equal(result.passed, true, result.error)
  } catch (error) { error.message += '\n' + scrub(output).slice(-6500); throw error }
  finally {
    child.kill()
    await new Promise(resolve => { const timer = setTimeout(resolve, 3000); child.once('exit', () => { clearTimeout(timer); resolve() }) })
  }
}
try { await phase(1); await phase(2); report.passed = true }
catch (error) { report.passed = false; report.error = error.message; process.exitCode = 1 }
fs.writeFileSync(path.join(home, 'phase1-evidence.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
