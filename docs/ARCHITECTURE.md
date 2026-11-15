# ContextPilot 架构

```text
DSH Cordis host
   │ public services: webServer / connection / commands
   ▼
lib/index.js ───── Dashboard + API + command adapter
   │
   ├── lib/storage.js ── atomic JSON store, archive files, recovery
   │       ├── memories (L1-L3 metadata)
   │       ├── projects
   │       ├── sessions / compression log
   │       └── archives (original source)
   └── lib/engine.js ── redaction, estimation, retrieval, dedupe,
                       tool-output optimization, bounded compaction
```

The plugin does not own or edit host L0 instructions. Explicit `/compact` inputs, including any supplied system/developer messages, are archived; callers must understand that this is raw local data. The compactor protects system, developer, explicit protected messages and the last message. API compaction archives the source before recording statistics; callers using the pure engine must provide their own archive lifecycle. Recovery is manual. The store uses a temporary file followed by rename, and a malformed database is copied to `contextpilot.corrupt.json` before starting from an empty schema.

The engine has no network dependency and no model call. It performs exact deduplication and preserves unique input; an impossible budget produces an explicit refusal rather than a summary or truncation. HTTP compaction/tool-output refusal uses 422. Runtime estimates stay labeled; the optional official tokenizer comparator is a separate offline measurement.

Exports include `archive_contents`; imports validate before staging a replacement directory and never trust imported filesystem paths. Forget resolves matching text and referenced IDs through memories/archives, then rebuilds the managed directory without deleted files or recovery debris. Reset replaces it with an empty store. These operations support ordinary error rollback, not proven multi-process or power-loss recovery. Trusted requests are required; missing/throwing/invalid trust checks return 503 before request processing.

Current official DSH exposes assembly, `agent/pre-step`, Session and LLM middleware APIs. Integration must respect durable history and deeply frozen requests; it is a separate adapter project rather than arbitrary wire mutation. See `SAFETY-STATUS.md`.

The real DSH 0.2.2-rc.1 WebServer uses segment boundaries for prefix matching. The adapter registers `/dsh-contextpilot` as the API prefix (without a trailing slash), alongside the exact Dashboard route. `scripts/verify-dsh.mjs` verifies the packaged adapter through the official CLI and launch-token authentication, rather than a simulated host. See `DSH-INTEGRATION.md` and `verification-results.json` for scope and observed results.
