import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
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
