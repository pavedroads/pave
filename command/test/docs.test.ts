import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { pageAt } from '../address.ts'
import { End } from '../ends.ts'
import { page, place } from '../pages.ts'
import { helpOf } from './words.ts'

const docs = join(import.meta.dirname, '../../docs'), pages = readdirSync(docs).filter(name => name.endsWith('.md')).map(name => ({ name, text: readFileSync(join(docs, name), 'utf8') }))

test('The page of all commands is what the command knows today', () => assert.equal(readFileSync(place, 'utf8'), page(), 'write it again: node command/pages.ts'))

test('Every command in our pages exists, with its flags', () => {
  for (const { name, text } of pages) {
    const typed = [...text.matchAll(/`(pave [^`]+)`/g), ...text.matchAll(/^(?:\$ | {3})?(?:.*\| )?(pave .+)$/gm)].map(found => found[1])
    for (const line of typed.filter(line => !/^pave --|--help|^pave team add your/.test(line))) assert.ok(helpOf(line.replace(/ && .*/, '')), `${name}: ${line}`)
  }
})

test('Every link in our pages leads somewhere', () => {
  for (const { name, text } of pages) for (const [, to] of text.matchAll(/\]\((?!https?:)([^)#]+)/g)) assert.ok(existsSync(join(docs, to)), `${name}: ${to}`)
})

test('Every page that a no names is there', async t => {
  const command = join(docs, '../command'), code = readdirSync(command, { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.ts') && !name.startsWith('test')).map(name => readFileSync(join(command, name), 'utf8')).join('\n')
  const words = [...new Set([...code.matchAll(/\bno\('([a-z-]+)'\)/g)].map(found => found[1]))]
  assert.ok(words.length > 5)
  const named = [...words.map(word => pageAt(`https://pavedroads.dev/no/${word}/`)), ...([3, 4, 5, 6, 9, 10] as const).map(exit => new End(exit, 'x').refusal.page!)]
  const answers = await Promise.all(named.map(async page => ({ page, status: await fetch(page, { signal: AbortSignal.timeout(10_000) }).then(answer => answer.status, () => 0) })))
  if (answers.some(({ status }) => !status || status >= 500)) return t.skip('the handbook does not answer now')
  // Until company-handbook has its name on GitHub, no page is at the new address. The change after this one takes this line out.
  if (answers.every(({ status }) => status === 404)) return t.skip('the handbook has not moved to this address yet')
  assert.deepEqual(answers.filter(({ status }) => status !== 200), [])
})
