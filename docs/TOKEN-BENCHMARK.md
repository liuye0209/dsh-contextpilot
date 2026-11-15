# Token benchmark

Run `node scripts/benchmark.mjs` from the repository root.

Historical baseline, confirmed again during release preparation: 7,634 estimated input tokens, 783 after transformation, 6,851 saved, 89.74% reduction. The sample uses 40 synthetic historical messages plus a system constraint and a current request, with repeated project descriptions and file paths. The same input and fixed local configuration are used for the before/after comparison.

These values use the local character heuristic. They are not provider API usage, official tokenizer results, or measurements of live DSH traffic. The benchmark makes no model calls and adds no model-call cost; it does not test model task quality, arbitrary fact retention or long-running DSH behavior. Compression archives support manual inspection, not an implemented automatic rollback endpoint.

The refreshed machine-readable counts are in [verification-results.json](verification-results.json). That file also records real CLI HTTP checks; the 89.74% figure still belongs solely to this synthetic benchmark, not the live host checks.
