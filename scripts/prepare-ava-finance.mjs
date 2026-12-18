// Run on a disposable copy of the workspace skill. No network or deployment.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const [root] = process.argv.slice(2)
assert(root, 'Supply a staging directory')
const guide = readFileSync(new URL('../docs/finance/ava-v1.md', import.meta.url), 'utf8')
const path = join(root, 'references/finance.md')
assert(!existsSync(path) || readFileSync(path,'utf8') === guide, 'Unexpected finance guide')
const files = ["SKILL.md","references/commercial.md","references/records.md","references/reviews.md","references/scheduling.md","tool-map.md"]
const changes = files.map(file => {
  const name = join(root,file)
  const original = readFileSync(name,'utf8')
  const note = '## Finance v1\n\nBefore financial reads, writes, reminders or reviews, follow ' +
    (file.startsWith('references/') ? 'finance.md' : 'references/finance.md') +
    '. Its scope, privacy, confirmation and retry rules take priority over legacy task and payment instructions.'
  if (original.includes(note)) return [name, original]
  assert(!original.includes('## Finance v1'))
  let body = original
  if(file.endsWith('commercial.md')) {
    const marker = 'Keep personal receivables and expenses on PERSONAL tasks only'
    assert(body.includes(marker), 'Review changed commercial routing')
    body = body.replace(marker,'For pre-ledger history only, read personal receivables and expenses from PERSONAL tasks')
  }
  return [name, body.trimEnd()+'\n\n'+note+'\n']
})
writeFileSync(path,guide)
for(const [name, body] of changes) writeFileSync(name,body)
