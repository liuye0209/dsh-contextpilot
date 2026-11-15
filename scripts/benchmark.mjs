import { compactMessages, estimateTokens } from '../lib/engine.js'

const messages = [
  { role: 'system', content: 'Keep system constraints and current request intact.' },
  ...Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `Repeated project context ${i % 5}: preserve D:\\repo\\src\\index.js, run tests, and record the decision. `.repeat(8) })),
  { role: 'user', content: 'Current request: continue the project and keep the file path and test constraints.' }
]
const result = compactMessages(messages, { maxTokens: 900, recentMessages: 8 })
const before = estimateTokens(messages)
const report = { before, after: result.afterTokens, saved: result.savedTokens, reduction: Number(((1 - result.afterTokens / before) * 100).toFixed(2)), strategy: result.strategy, archived: result.archived.length, estimated: true, budgetExceeded: result.budgetExceeded }
console.log(JSON.stringify(process.argv.includes('--export-sample') ? { ...report, beforeMessages: messages, afterMessages: result.messages } : report, null, 2))
