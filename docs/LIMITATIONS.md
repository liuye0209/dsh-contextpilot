# Remaining limitations

The fixed issues and evidence are listed in [SAFETY-STATUS.md](SAFETY-STATUS.md). Trust failures now deny requests, backups include originals, matching deletion/reset clean managed disk copies, and budget overflow is explicit.

- Supported host: Windows with official DSH 0.2.2-rc.1; engines.dsh pins this tested version. Older Electron Desktop builds and other profiles are not declared compatible.
- Authenticated Chrome desktop/mobile checks pass. Native command execution now passes in Phase 1; Electron and all browser engines are not covered.
- The official DeepSeek-V3 tokenizer comparison covers synthetic message content only. Runtime API estimates are still heuristic; real provider billing, templates, tool schemas and task-quality comparisons remain to verify.
- Phase 1 uses official agent/pre-step, Session events and optional user-role context. Real host acceptance uses a deterministic local Provider, not a remote model or billing comparison. Original frozen requests are not rewritten.
- Directory relocation has no public rebinding operation. Existing Session membership is preserved; a new path gets a separate official Workspace. No inferred aliasing by directory name/Git remote.
- Capture and conflict detection are conservative lexical rules, not semantic guarantees. Review is the default; imported/legacy records require local approval before automatic recall. Reference boundaries cannot guarantee immunity to model prompt injection.
- Clearing/deleting plugin memory stops new retrieval and invalidates caches; previously persisted DSH conversation snapshots and external backups are separate data owned by their respective systems.
- Safe compression preserves all unique messages. If exact deduplication cannot meet the budget, HTTP 422 requires caller action; no arbitrary history is silently truncated.
- Full backups contain sensitive raw local archives. Import validates shape/IDs and ignores stored filesystem paths. Legacy metadata-only archive exports require the missing original files.
- HTTP request bodies are limited to 4 MiB; larger backups can use the public storage API offline.
- Forget discovers dependent records by matching text or explicit IDs; provenance-free paraphrases cannot be inferred reliably. Reset clears managed data, not external backups or SSD remnants.
- Adjacent exclusive write locks and reload-before-write have a two-process append regression. Contention fails fast; crashes may leave a lock requiring operator review after all writers stop. Network filesystem behavior, forced process termination mid-swap and power-loss recovery remain unverified.
- Raw archives/imported content are not fully redacted. Do not expose them publicly; keep host authorization and local filesystem access appropriately restricted.
