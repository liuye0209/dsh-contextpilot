# Known limitations

Verified on 2026-11-15: official DSH CLI 0.2.2-rc.1 installation, isolated web startup, authenticated plugin HTTP endpoints, memory persistence across restart and explicit compaction. See [DSH-INTEGRATION.md](DSH-INTEGRATION.md). This does not establish compatibility with the older Desktop build or every profile.

- No public DSH context-builder or tool-result hook was found; automatic per-turn interception is not enabled.
- Token counts are estimates (`CJK ≈ 1.7 chars/token`, other text `≈ 4 chars/token`) until a verified tokenizer is supplied.
- Summaries are deterministic extractive summaries; they do not infer facts or call an LLM.
- The JSON store is single-process oriented. Atomic writes protect crashes, but a future multi-process lock is needed for concurrent writers.
- The dashboard is served by the DSH web server and was not visually tested in a logged-in desktop session.
- `/context compact` cannot read the current host message list; use the API with an explicit `messages` array.
- Command registration is tested with a local harness. Real DSH invocation arguments and return-value contracts are unverified.
- Raw archives and imported data are not fully redacted. JSON exports include archive metadata, not the archive contents. Back up the entire data directory to preserve originals.
- Keyword deletion and reset do not erase original archives or derived references. Use `-PurgeData` after stopping DSH for a full local deletion.
- The request trust guard currently fails open if the host service is missing or throws. Keep the host on a trusted local connection; do not expose these routes to an untrusted network.
- Extractive summaries may truncate facts or code; complete retention and task continuity are not proven by the synthetic reduction benchmark.
