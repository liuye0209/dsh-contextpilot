# Changelog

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
