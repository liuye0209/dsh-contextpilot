# Changelog

## Safety and integrity follow-up — 2026-11-15

- Trust-service failure now rejects with 503; authenticated operation and unauthenticated 401 behavior remain verified.
- Full backups include original archive payloads; validated import ignores supplied paths and stages replacement with rollback on ordinary rename failure.
- Forget cascades matching references into archives/summaries; reset removes managed disk archives/recovery copies. Empty forget queries are rejected.
- Removed lossy history summarization/truncation. Exact dedupe preserves unique messages and code, with HTTP 422 for an impossible budget.
- Verified the official DeepSeek-V3 tokenizer: 7,783 → 4,873 content tokens (37.39%). Retired the old lossy 89.74% headline; the current heuristic figure is 37.33%.
- Authenticated isolated Chrome desktop/mobile refresh/export and console checks pass. Added 13 safety regressions; 33 unit tests pass.
- Re-audited current public DSH extension points and documented the durable Session/agent integration still to implement.

## 1.0.0 integration follow-up — 2026-11-15

- Fixed the API prefix route boundary for the official DSH WebServer; repacked and reinstalled the local package to verify the fix.
- Added `scripts/verify-dsh.mjs`, which boots the real CLI with an isolated home, exchanges the launch token through the official authentication route and runs live HTTP checks without model calls.
- Verified official DSH CLI 0.2.2-rc.1 installation, plugin loading, authenticated status/stats/Dashboard, unauthenticated rejection, synthetic memory writes, project isolation, restart persistence, explicit compaction and uninstall.
- Updated bilingual README, environment/compatibility notes, test report and V1.1 plan. Added reproducible integration instructions and sanitized structured verification results.
- Raw runtime data, user memories, credentials and the local tgz package remain excluded from Git.

## 1.0.0 — 2026-11-09

- Added local-first memory storage with project isolation, source metadata, pinning and confidence fields.
- Added keyword retrieval with project, importance, freshness and token-budget limits.
- Added secret redaction, duplicate removal, protected compaction and tool-output signal extraction.
- Added atomic JSON persistence, corruption recovery, archives, import/export and reset.
- Added DSH public-service adapter using `webServer.register`, `connection.requestRejection` and `ctx.commands.register`.
- Added `/context` and `/memory` command adapters plus the `/dsh-contextpilot` Dashboard and HTTP API.
- Added PowerShell 7 install/uninstall scripts, architecture documentation and reproducible tests.
- Documented the DSH public-hook limitation and the fact that token counts are estimates until a verified tokenizer is available.
