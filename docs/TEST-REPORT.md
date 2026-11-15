# Test report

This is the V1.0 safety baseline (33 tests). The latest unreleased Phase 1 result is **53/53**, plus real automatic lifecycle acceptance: [V1.1-PHASE1-TEST-REPORT](V1.1-PHASE1-TEST-REPORT.md).

Verified on 2026-11-15 (Asia/Shanghai).

| Check | Result |
| --- | --- |
| npm test | 33 passed, 0 failed |
| npm run check | Library JavaScript syntax passed |
| node --check scripts/verify-dsh.mjs | Real-host/browser runner syntax passed |
| PowerShell AST parse | Install/uninstall syntax passed |
| Real CLI | Official DSH 0.2.2-rc.1, isolated web profile, authenticated HTTP checks passed |
| Chrome UI | 1365×900 and 390×844; meaningful content, refresh/export, no app console errors or horizontal overflow |
| Conservative heuristic benchmark | 7,634 → 4,784 estimated content tokens; 37.33% |
| Official DeepSeek-V3 tokenizer | 7,783 → 4,873 content tokens; 37.39%, no API billing |

The 13 added regressions were run before their fixes and failed on the original behavior. They cover missing/throwing/invalid trust decisions, full backup restore, dependent deletion, reset, malformed import, exact code preservation, explicit budget refusal, error-stack retention and unfenced code structure.

Two existing compaction checks were updated for the stronger contract: instead of requiring lossy shortening of unique history, they now require every unique message to survive and an explicit over-budget result. No tests were deleted. The 100-message scenario is synthetic, not 100 paid model turns.

Run the unit suite with npm test. Reproduce real host and browser checks using [DSH-INTEGRATION.md](DSH-INTEGRATION.md); tokenizer instructions are in [TOKEN-BENCHMARK.md](TOKEN-BENCHMARK.md).

Machine-readable check results: [verification-results.json](verification-results.json) and [tokenizer-results.json](tokenizer-results.json). These contain no personal memories, credentials, launch tokens, cookies or raw archives.

Not claimed: arbitrary-profile compatibility, native command invocation, model task quality, real API savings, a complete automatic context lifecycle integration, or power-loss/multi-process database safety.
