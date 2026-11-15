# Reproducible token comparisons

Run node scripts/benchmark.mjs from the repository root.

## Current conservative strategy

The fixed sample contains 40 synthetic historical messages, a system constraint and a current user request. Current exact deduplication keeps all user messages and unique assistant content, including code case/whitespace and tool-call metadata. If the result cannot fit the requested 900-token budget, it reports budgetExceeded instead of truncating facts.

- Heuristic content counts: 7,634 before; 4,784 after; 2,850 saved (37.33%).
- Official DeepSeek-V3 tokenizer content counts: 7,783 before; 4,873 after; 2,910 saved (37.39%).

The old 89.74% figure came from lossy summaries/truncation. It is retired and must not be used as the current product result.

## Official tokenizer artifact

Model: deepseek-ai/DeepSeek-V3.
Revision: e815299b0bcbac849fa540c768ef21845365c9eb.
Artifact: [tokenizer.json](https://huggingface.co/deepseek-ai/DeepSeek-V3/resolve/e815299b0bcbac849fa540c768ef21845365c9eb/tokenizer.json).
SHA-256: 621ac2e32d0dba658404412318818aaa8ce8cda492e59830109d8da6b517fb41.
Reader: tokenizers==0.22.1, Python 3.12.14. No model weights, remote code or model API was loaded.

In an isolated Python environment, install tokenizers==0.22.1, download the pinned artifact as tokenizer.json, and run:

```powershell
node scripts/benchmark.mjs --export-sample | python scripts/verify-tokenizer.py tokenizer.json e815299b0bcbac849fa540c768ef21845365c9eb
```

The script counts each message's content with add_special_tokens=False. Thus these are real tokenization counts for that content and artifact, not chat-template, schema, cached-token or provider billing totals. Runtime HTTP estimates retain estimated:true because their counting method is still heuristic.

Results are in [tokenizer-results.json](tokenizer-results.json). Live host check results in [verification-results.json](verification-results.json) do not establish provider savings or model task quality.
