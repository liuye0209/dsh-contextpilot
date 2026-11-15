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

The engine has no network dependency and no model call. Estimates use a documented character heuristic; API output marks these values as estimated. A future public DSH context hook can call the same pure engine functions without changing storage or dashboard contracts.

The real DSH 0.2.2-rc.1 WebServer uses segment boundaries for prefix matching. The adapter registers `/dsh-contextpilot` as the API prefix (without a trailing slash), alongside the exact Dashboard route. `scripts/verify-dsh.mjs` verifies the packaged adapter through the official CLI and launch-token authentication, rather than a simulated host. See `DSH-INTEGRATION.md` and `verification-results.json` for scope and observed results.
