# Test report

Release preparation verification: 2026-11-15 (Asia/Shanghai).

| Check | Result |
| --- | --- |
| `npm test` | 20 passed, 0 failed; existing tests preserved |
| `npm run check` | All three library modules passed syntax checks |
| PowerShell AST parse | Both install and uninstall scripts passed |
| `node scripts/benchmark.mjs` | 7,634 → 783 estimated tokens, 89.74% reduction |

The 100-message test is synthetic and does not represent 100 live DSH model turns. The unit command test proves registration only. The separate official CLI integration passes as described below; browser visual acceptance, tokenizer verification, task-quality benchmarks and complete rollback workflows remain unverified. See `LIMITATIONS.md` for security and data-management boundaries.

The test suite uses Node's built-in test runner and temporary directories. It covers multilingual token estimation, secret redaction, duplicate preservation rules, tool-output retention, bounded compaction, memory ranking, project isolation, import/export, corruption recovery, archive durability and host registration.

Run:

```powershell
npm test
npm run check
```

The unit suite is deterministic and does not call a model, network service or DSH process. Separately, `scripts/verify-dsh.mjs` launches the installed official DSH CLI and exercises authenticated live HTTP routes. The Windows DSH 0.2.2-rc.1 integration now passes; see `DSH-INTEGRATION.md`. Real model API token counts remain unverified.

Sanitized machine-readable check results are in [verification-results.json](verification-results.json). They contain observed statuses and synthetic benchmark counts only; no launch token, cookie, raw archive or personal memory is published.
