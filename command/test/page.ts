// Reads docs/start.md for the tests: what somebody types, and what the page says that they read then.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const page = readFileSync(join(import.meta.dirname, '../../docs/start.md'), 'utf8')

/** What stands on the screen, without colours and the moves of the cursor. */
export const plain = (text: string) => text.replace(/\x1b\[[\d;]*[A-Za-z]/g, '').replace(/\r/g, '')
const fits = (line: string) => new RegExp(line.split('…').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ +/g, ' +')).join('.*'))

/** Every line of the page stands in the answer, in the same order. … is whatever changes from day to day. */
export function compare(typed: string, wanted: string[], said: string): void {
  let from = 0
  for (const line of wanted.filter(line => line.trim() && line !== '…')) {
    const found = fits(line).exec(said.slice(from))
    assert.ok(found, `$ ${typed}\nThe page says: ${line}\nThe command said:\n${said}`)
    from += found.index + found[0].length
  }
}

/** The commands of one grey box, each with the lines below it. */
export const typedIn = (box: string) => box.split(/^\$ /m).slice(1).map(block => { const [typed, ...wanted] = block.trimEnd().split('\n'); return { typed, wanted } })
/** What the page answers to the questions of a command. */
export const answersOn = (wanted: string[]) => wanted.map(line => /^(What is it for\? |How much .*: |What data .*: |Create it\? )(.+)$/.exec(line)).filter(found => found !== null).map(([, question, answer]): [string, string] => [question, answer])
