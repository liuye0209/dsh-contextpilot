# Real DSH CLI integration verification

Date: 2026-11-15 (Asia/Shanghai). Platform: Windows x64, Node 26.7.0, PowerShell 7.

Sanitized live check results and benchmark counts are published in [verification-results.json](verification-results.json). This data was refreshed with two consecutive real CLI processes; only an allowlist of check fields is retained. Original logs, local paths, cookies, launch tokens, credentials and runtime memory files are excluded.

## Environment and scope

Installed official npm package `@deepseek-ai/dsh@0.2.2-rc.1` (the registry's `latest` tag at verification time). Its engine requirement is Node >=24.9.0. The CLI and all test profile data are in a separate workspace-side directory; personal DSH settings, credentials and sessions were not copied. No global PATH or existing desktop profile was changed. No model credentials or paid API calls were needed.

Official references: [CLI help](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cli-help.md), [CLI behavior](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/reference/README.md).

## Observed results

| Check | Result |
| --- | --- |
| Official CLI `--version`, `--help`, `plugin --help`, `web --help` | PASS, version 0.2.2-rc.1 |
| Project `install.ps1 -Profile web` | PASS, official plugin manager installed local tgz and added bundle |
| Real web startup on loopback with OS-selected port and `--no-open` | PASS |
| Official launch-token exchange | HTTP 303, authenticated cookie issued |
| `/dsh-contextpilot/api/status` | HTTP 200, plugin version 1.0.0 |
| `/dsh-contextpilot/api/stats` | HTTP 200, estimates labeled |
| `/dsh-contextpilot` | HTTP 200, Dashboard HTML returned |
| Unauthenticated plugin status request | HTTP 401 |
| Synthetic memory write and project-filtered search | HTTP 201 and correct recall |
| Different project search | No synthetic memory leaked |
| Process restart and same memory write | Existing record merged, proving disk recovery |
| Explicit compaction | Current request retained, duplicate input reduced, archive written |
| Project `uninstall.ps1 -Profile web` | PASS, dependency and bundle removed from isolated profile |

## Compatibility fix discovered by the real host

The original prefix `/dsh-contextpilot/` returned 404 on API subpaths. The official WebServer matches a prefix using `pathname === prefix` or `pathname.startsWith(prefix + '/')`; registering a trailing slash therefore introduces a double-slash boundary. The adapter now registers `/dsh-contextpilot` while retaining the separate exact Dashboard route. The existing route test was corrected and the real installed package was repacked and reinstalled before the successful checks. No official runtime source was modified.

## Reproduce

From the repository root in PowerShell 7, choose a dedicated validation directory:

```powershell
$validation = Join-Path (Split-Path (Get-Location) -Parent) '.contextpilot-dsh-validation'
npm install --prefix "$validation\cli" --no-audit --no-fund --registry=https://registry.npmjs.org @deepseek-ai/dsh@0.2.2-rc.1
$env:DSH_HOME = Join-Path $validation 'home'
$env:DSH_CLI_ENTRY = Join-Path $validation 'cli\node_modules\@deepseek-ai\dsh\lib\bin.js'
$env:PATH = (Join-Path $validation 'cli\node_modules\.bin') + ';' + $env:PATH
npm pack
.\scripts\install.ps1 -Profile web
node scripts/verify-dsh.mjs
node scripts/verify-dsh.mjs # second independent host process checks persisted synthetic memory
```

The smoke script prints sanitized checks, never launch tokens or cookies. It starts a real CLI process, exchanges the official launch token for a cookie, calls live HTTP routes, and terminates its child. It writes only synthetic test data into the explicitly selected DSH_HOME. Do not point it at a personal production home. For teardown use `uninstall.ps1 -Profile web` with that same DSH_HOME; `-PurgeData` additionally deletes ContextPilot's data there.

## Remaining boundaries

This verifies installation and runtime HTTP behavior, not browser rendering, native command invocation, model quality, tokenizer billing, or transparent context interception. The old Desktop 0.2.1-rc.3 environment is not covered. Optional native dependency lifecycle scripts were not approved by npm during CLI installation; these checks do not claim PowerShell subprocess, native terminal or shell-runtime validation. Existing fail-open behavior when the trust service is missing/throws remains a separate hardening task.
