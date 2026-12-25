// Seen with the first real app: the command showed `02:03 name-is-yours`, and `Waiting for:` with nothing behind it.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { SAYS, saysOf } from '../says.ts'
import { database } from './database.ts'
import { openDatabase, Records } from '../records.ts'
import { Steps } from '../steps.ts'

const folder = join(import.meta.dirname, '..'), data = { version: 'v1.1.0', environment: 'production', repository: 'https://github.com/pavedroads/product-api-refunds', from: 'checkout', to: 'settlement', for: 'Porthos', step: 'ten', do: 'rollback', issue: 7, person: 'owen-price' }

test('Whatever Pave writes into a record has a sentence, never only a word of ours', () => {
  const source = readdirSync(folder).filter(file => file.endsWith('.ts')).map(file => readFileSync(join(folder, file), 'utf8')).join('\n')
  const words = new Set([...source.matchAll(/\bsay\('[\w-]+', '([\w-]+)'/g)].map(([, word]) => word!))
  assert.ok(words.size > 15, 'the words are found in the code')
  for (const word of [...words, 'agreed', 'said-no', 'took-back', 'not-me', 'taken', 'asked-for-development', 'asked-for-staging', 'stays-stopped', 'goes-on']) {
    if (word === 'gone' || word === 'done') continue                                              // these two bring their own text
    const says = saysOf(word, data, 'sofia-marques')
    assert.ok(says && says !== word && / /.test(says), `${word}: ${says}`)
  }
})

test('A person has a name, a rehearsal says so, and each step of the calls reads like on the slide', () => {
  assert.equal(saysOf('agreed', { note: 'rehearsal' }, 'ravi-shah'), 'Ravi Shah said yes (rehearsal)')
  assert.equal(saysOf('said-no', { reason: 'Not today' }, 'ravi-shah'), 'Ravi Shah said no: Not today')
  assert.deepEqual(['ten', 'fifty', 'all'].map(step => saysOf('calls', { step }, 'pave-releases')), ['10 of 100 calls', '50 of 100 calls', 'every call'])
  assert.equal(saysOf('calls', { step: 'a-new-one', text: 'v1.1.0 waits for figures' }, 'pave-releases'), 'v1.1.0 waits for figures')
  assert.equal(saysOf('published', {}, 'pave'), undefined, 'better no sentence than one with a hole')
  assert.ok(Object.keys(SAYS).length > 25)
})

test('An ask that waits for its own next step says so', async t => {
  const { url } = await database(t), sql = openDatabase(url), records = new Records(sql), steps = new Steps(records, {})
  t.after(() => sql.end())
  const { record } = await records.begin({ ask: 'image', app: 'refunds', person: 'leila-haddad', what: {}, caller: 'github', key: '1', steps: [{ name: 'proofs' }] })
  assert.equal((await steps.waitsFor(record))!.for, 'its next step, which begins in a few seconds')
})
