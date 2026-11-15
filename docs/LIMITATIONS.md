# Remaining limitations

The fixed issues and evidence are listed in [SAFETY-STATUS.md](SAFETY-STATUS.md). Trust failures now deny requests, backups include originals, matching deletion/reset clean managed disk copies, and budget overflow is explicit.

- Supported host: Windows with official DSH 0.2.2-rc.1; engines.dsh pins this tested version. Older Electron Desktop builds and other profiles are not declared compatible.
- Authenticated Chrome desktop/mobile checks pass. Electron/native command invocation and all browser engines are not covered.
- The official DeepSeek-V3 tokenizer comparison covers synthetic message content only. Runtime API estimates are still heuristic; real provider billing, templates, tool schemas and task-quality comparisons remain to verify.
- Current DSH has public assembly, agent lifecycle, Session and LLM middleware APIs. Automatic integration using their durable context contract is not implemented yet. A frozen LLM request cannot be arbitrarily rewritten.
- Safe compression preserves all unique messages. If exact deduplication cannot meet the budget, HTTP 422 requires caller action; no arbitrary history is silently truncated.
- Full backups contain sensitive raw local archives. Import validates shape/IDs and ignores stored filesystem paths. Legacy metadata-only archive exports require the missing original files.
- HTTP request bodies are limited to 4 MiB; larger backups can use the public storage API offline.
- Forget discovers dependent records by matching text or explicit IDs; provenance-free paraphrases cannot be inferred reliably. Reset clears managed data, not external backups or SSD remnants.
- Storage remains single-process. Directory staging supports rollback for ordinary replacement errors, but concurrent writers and power-loss recovery are not validated.
- Raw archives/imported content are not fully redacted. Do not expose them publicly; keep host authorization and local filesystem access appropriately restricted.
