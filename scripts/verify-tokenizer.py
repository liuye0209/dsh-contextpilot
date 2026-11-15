"""Count the shared synthetic benchmark with an official tokenizer JSON.

Install tokenizers==0.22.1 in an isolated environment. No model/API calls.
Usage: node scripts/benchmark.mjs --export-sample | python scripts/verify-tokenizer.py tokenizer.json REVISION
"""
import hashlib
import json
import sys
from importlib.metadata import version
from pathlib import Path
from tokenizers import Tokenizer

tokenizer_path = Path(sys.argv[1])
revision = sys.argv[2]
sample = json.load(sys.stdin)
tokenizer = Tokenizer.from_file(str(tokenizer_path))

def count(messages):
    # Content only: not the provider's chat template, tool schemas or billing.
    return sum(len(tokenizer.encode(message['content'], add_special_tokens=False).ids) for message in messages)

before = count(sample['beforeMessages'])
after = count(sample['afterMessages'])
print(json.dumps({
    'model': 'deepseek-ai/DeepSeek-V3',
    'revision': revision,
    'source': f'https://huggingface.co/deepseek-ai/DeepSeek-V3/resolve/{revision}/tokenizer.json',
    'tokenizer_sha256': hashlib.sha256(tokenizer_path.read_bytes()).hexdigest(),
    'library': f'tokenizers=={version("tokenizers")}',
    'scope': 'synthetic message content only; no chat template, schemas or provider API billing',
    'before_tokens': before, 'after_tokens': after,
    'saved_tokens': before - after,
    'reduction_percent': round((1 - after / before) * 100, 2),
    'strategy': sample['strategy'],
    'estimated': False,
    'api_usage': False,
}, indent=2))
