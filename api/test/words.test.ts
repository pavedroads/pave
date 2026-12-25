import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { noWords } from '@pavedroads/specs/words'
import { tooPrivate } from '../words.ts'

test('Every no names a page that the handbook has', () => {
  const here = new URL('../', import.meta.url), named = readdirSync(here).filter(name => name.endsWith('.ts')).flatMap(name => [...readFileSync(new URL(name, here), 'utf8').matchAll(/['"`]\/no\/([a-z-]+)\//g)].map(hit => `${name}: ${hit[1]}`))
  assert.ok(named.length > 20)
  assert.deepEqual(named.filter(one => !(noWords as readonly string[]).includes(one.split(': ')[1]!)), [])
})

test('What looks private is written nowhere, and the answer never repeats it', () => {
  for (const text of ['card 4111 1111 1111 1111', 'password: hunter2hunter2', 'write to somebody@bank.example', `hvs.${'a1B2'.repeat(8)}`, `key ${'aB3dE6gH'.repeat(5)}`]) assert.match(tooPrivate(text) ?? '', /^This looks like .+ Nothing was written\./, text)
  for (const text of ['The bank asks us to wait', 'INC-209, stuck refunds', 'refunds v1.4.0 failed 6 of 150 calls', 'Take 120 days instead of 90']) assert.equal(tooPrivate(text), undefined, text)
})
