# Test report

Release preparation verification: 2026-11-15 (Asia/Shanghai).

| Check | Result |
| --- | --- |
| `npm test` | 20 passed, 0 failed; existing tests preserved |
| `npm run check` | All three library modules passed syntax checks |
| PowerShell AST parse | Both install and uninstall scripts passed |
| `node scripts/benchmark.mjs` | 7,634 → 783 estimated tokens, 89.74% reduction |

The 100-message test is synthetic and does not represent 100 live DSH model turns. The command test proves registration only. No real DSH installation, logged-in Dashboard acceptance, tokenizer verification, task-quality benchmark or complete rollback workflow is claimed. See `LIMITATIONS.md` for remaining security and data-management boundaries.

The test suite uses Node's built-in test runner and temporary directories. It covers multilingual token estimation, secret redaction, duplicate preservation rules, tool-output retention, bounded compaction, memory ranking, project isolation, import/export, corruption recovery, archive durability and host registration.

Run:

```powershell
npm test
npm run check
```

The suite is deterministic and does not call a model, network service or DSH process. Real DSH loading and real API token counts remain unverified because the `dsh` CLI is absent from the current `PATH` and the public plugin surface does not expose a tokenizer contract.
