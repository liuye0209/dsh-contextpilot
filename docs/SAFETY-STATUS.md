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

## V1.1 Phase 1 follow-up — 2026-11-15

This section supersedes the earlier pending-integration/single-process status without removing that historical repair record. See [API audit](V1.1-PHASE1-API-AUDIT.md), [architecture](ARCHITECTURE.md) and [test report](V1.1-PHASE1-TEST-REPORT.md).

- Automatic memory now uses official Workspace identity, agent/created, agent/pre-step, session/event and optional user-role systemPrompt.context. No private runtime, Shell Runtime, original message, tool-pair or frozen request mutation.
- Unknown project identity never falls back to a global project. Filesystem relocation is not guessed; old official membership persists and new locations are separate until an explicit memory migration.
- Current completed human confirmation statements only; deterministic extraction, no paid model calls. Default review, explicit approval, dedupe, conservative conflict links and no overwriting of old facts. Secrets matching known patterns, quoted/code material, assistants, tools and generated context are excluded. This is not a guarantee of universal secret or semantic-conflict detection.
- Legacy/imported memories cannot self-authorize automatic retrieval. Imported Session claims are unverified; live host identity is checked again. Existing manual search remains available.
- Per-session, revision-checked snapshots and bounded retrieval prevent stale async results after forget/reset/import/update. Health failure, timeouts and unknown association leave the native host conversation running. Debug logs contain counts/timings/status, not original messages.
- Existing fail-closed HTTP trust applies to all new review/approval routes. Review queues and provenance participate in full backup and local cascading deletion/reset.
- All public writes, including save, acquire an adjacent exclusive lock and reload current state. Two real Node processes retain 24 committed records in the concurrency regression. Lock contention degrades automatic features; abandoned locks are not deleted automatically. Directory swap still has no power-loss or forced-termination guarantee.
- 53 tests pass (all 33 original tests preserved). Real official Web/Agent/Session acceptance uses a local deterministic Provider, covering automatic recall, A/B concurrency, commands, retry, tool/result pairing, suppression, failure/cancellation and process restart. This does not establish remote-model quality, billing or Electron compatibility.
- Deleting plugin records does not erase previously committed DSH Session context messages. The host's own supersession wrapper clears the current reference snapshot, but old Session history and external backups require separate user-managed deletion.
- Final review separated candidate identity from memory/archive deletion authority; forged imported provenance and identity collisions cannot delete another project's memory, archives or compression records through native forget. A deterministic constructor read/stat race regression also prevents a startup reader from missing a concurrent committed write; real-writer checks passed 12 repeated trials after repair.
