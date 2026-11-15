# Changelog

## 1.0.0 — 2026-11-09

- Added local-first memory storage with project isolation, source metadata, pinning and confidence fields.
- Added keyword retrieval with project, importance, freshness and token-budget limits.
- Added secret redaction, duplicate removal, protected compaction and tool-output signal extraction.
- Added atomic JSON persistence, corruption recovery, archives, import/export and reset.
- Added DSH public-service adapter using `webServer.register`, `connection.requestRejection` and `ctx.commands.register`.
- Added `/context` and `/memory` command adapters plus the `/dsh-contextpilot` Dashboard and HTTP API.
- Added PowerShell 7 install/uninstall scripts, architecture documentation and reproducible tests.
- Documented the DSH public-hook limitation and the fact that token counts are estimates until a verified tokenizer is available.
