# Limitation resolution — 2026-11-15

| Original issue | Implemented change | Proof / remaining boundary |
| --- | --- | --- |
| Fail-open trust check | Missing/throwing/invalid trust service returns 503 before body handling | Three denial regressions; live unauthenticated request 401 |
| Metadata-only export | `archive_contents` embeds originals; import validates before replacing data and disregards imported paths | Cross-directory round trip; malformed backup leaves destination intact |
| Forget/reset left raw files | Cascades matching IDs through memories, archives and compression records; rebuilds managed data directory and removes obsolete recovery copies | Disk/reopen tests; unrelated archive retained; external copies remain user-managed |
| Lossy truncation / budget overflow | Exact dedupe of plain assistant messages only; no automatic summary; unique code/messages retained | Case/whitespace/tool-call regression; 100-message refusal; HTTP 422 |
| Tool output discarded error stack | Preserves every unique line and code; only recognized duplicate log/noise lines collapse | Full 80-frame stack retained even over budget |
| No official tokenizer comparison | DeepSeek-V3 artifact pinned to revision and SHA-256, counted by tokenizers 0.22.1 | 7,783 → 4,873 content tokens; not API billing or a chat-template benchmark |
| No authenticated Dashboard test | Real CLI + isolated Chrome profile, desktop/mobile viewports, refresh/export | Browser script and screenshots outside repo; not Electron Desktop verification |
| Unknown public DSH hooks | Re-audited installed official 0.2.2-rc.1 package documentation | Public extension points exist; automatic lifecycle integration remains to implement |

## Public host integration route

The installed official package docs confirm:

- `@deepseek-ai/dsh-system-prompt`: scoped contributions and assembly; plugins must respect host-owned L0 sections.
- `@deepseek-ai/dsh-agent`: `agent/pre-step` admission and scoped agent lifecycle.
- `@deepseek-ai/dsh-session`: durable surface/history owns replayable context changes.
- `@deepseek-ai/dsh-llm`: `llm/stream` is public middleware, but loop requests are deeply frozen and must remain reconstructable from the session log.
- `@deepseek-ai/dsh-token-meter`: `measure()`/`contextPressure()` can expose model windows and provider usage when available; its heuristic estimates are not an official tokenizer.

Sources: [agent](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/agent/README.md), [agent-loop](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/agent-loop/README.md), [LLM](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/llm/llm/README.md). The installed package version, rather than a changing master branch, was used for the interface audit.

The next integration must use durable Session operations at the correct lifecycle boundary, preserve message IDs and tool-call/result pairs, archive before mutation, and measure actual outgoing requests. Registering a middleware name alone is not proof that automatic compression works. No private injection or runtime binary patch is used by the current fixes.

## Data lifecycle guarantees and ceilings

Full backup format 1 includes original archives, not corruption recovery debris. Imports without archives remain compatible; legacy backups containing only archive metadata are rejected when originals are missing. Import/reset/forget stage a validated directory, swap it into place, and attempt rollback on replacement failure. All writers must be stopped except the active single store process; power-loss recovery, concurrent processes and secure erasure of external copies are not proven.

Deletion is explicit and irreversible within the managed directory. Empty keywords are rejected. Dependent records must reference a matching ID or contain the queried text to be discoverable; arbitrary paraphrases with no provenance cannot be reliably inferred. Physical SSD erasure and copies in external backups are outside this operation.

HTTP import bodies have a 4 MiB ceiling. For a larger full backup, stop the host and use the public storage API offline:

```js
import fs from 'node:fs'
import { MemoryStore } from 'dsh-contextpilot/storage'
if (!process.env.CONTEXTPILOT_RESTORE_DIR) throw new Error('Choose an explicit restore directory first')
const store = new MemoryStore(process.env.CONTEXTPILOT_RESTORE_DIR)
store.importData(JSON.parse(fs.readFileSync('backup.json', 'utf8')), 'replace')
```

Use a deliberately selected restore directory and verify it before replacing data. Full backups contain raw local content and must not be committed or shared publicly.
