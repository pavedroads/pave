#!/usr/bin/env node
// The command `pave`. It signs in, sends the ask and shows the answer. Every decision is made by Pave, not here.
import type { Output } from './commands.ts'
import { End, ours, type Refusal } from './ends.ts'
import { help } from './help.ts'
import { read } from './read.ts'
import { dim, red, somebodyLooks, yellow } from './say.ts'
import { version } from './version.ts'

const print = (lines: string[]) => { if (lines.length) process.stdout.write(`${lines.join('\n')}\n`) }
/** JSON writes out most letters that steer a terminal. These are the others. */
const json = (body: unknown) => (JSON.stringify(body, null, 2) ?? 'null').replace(/[\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, letter => `\\u${letter.charCodeAt(0).toString(16).padStart(4, '0')}`)
const all = (value: string | string[]) => Array.isArray(value) ? value.join(', ') : value
const dot = (text: string) => /[.?!:]$/.test(text) ? text : `${text}.`

/** A no in words: what happened, then what to do now, then where to read more. */
export function refusalLines(exit: number, no: Refusal): string[] {
  const where = no.file && !no.message.startsWith(no.file) ? `${no.file}${no.line ? ` line ${no.line}` : ''}: ` : ''
  const paint = exit === 6 || exit === 10 ? yellow : red
  return [
    paint(`${where}${dot(no.message)}`),
    ...(no.limit && !no.message.includes(no.limit) ? [dot(no.limit)] : []),
    ...(no.hint && !no.message.includes(no.hint) ? [no.hint] : []),
    ...(no.incident && !no.message.includes(no.incident) ? [`It is not you. Platform is on it: ${no.incident}`] : []),
    ...(no.done?.length ? [`Done: ${all(no.done)}`] : []),
    ...(no.notYet?.length ? [`Not yet: ${all(no.notYet)}`] : []),
    ...(exit === 9 && no.done?.length ? ['Run the same command again. It carries on.'] : []),
    ...(no.fix ? [`Fix: ${no.fix}`] : []),
    ...(no.ask ? [`Ask: ${no.ask}`] : []),
    ...(no.owner ? [`Owner: ${no.owner}`] : []),
    ...(no.page ? [dim(`More: ${no.page}`)] : []),
  ]
}

async function start(words: string[]): Promise<number> {
  // The Tab key asks here. It never shows a mistake.
  if (words[0] === '__next') return print((await import('./complete.ts')).next(words.slice(2))), 0
  const typed = read(words)
  if (typed.version) return print([version]), 0
  if (typed.help) return print(help(typed.command, typed.topic)), 0
  const run = await typed.command!.run()
  if (typed.json) (await import('./pave.ts')).nobodyIsThere()
  const output: Output = await run({
    args: typed.args,
    flags: typed.flags,
    plan: 'plan' in typed.flags,
    wait: 'wait' in typed.flags,
    json: typed.json,
    asks: !typed.json && somebodyLooks(),
    say: line => { if (!typed.json) print([line]) },
  })
  print(typed.json ? [json(output.body)] : output.lines)
  return output.exit ?? 0
}

function fail(error: unknown): number {
  const end = error instanceof End ? error : ours('The command itself broke. It is not you.', `Tell Platform what you typed, and this: ${(error as Error)?.stack ?? error}`)
  if (asJson) print([json(end.refusal)])
  else process.stderr.write(`${refusalLines(end.exit, end.refusal).join('\n')}\n`)
  return end.exit
}

// "pave app list | head" closes the pipe early. That is no mistake.
process.stdout.on('error', (error: NodeJS.ErrnoException) => { if (error.code === 'EPIPE') process.exit(0) })
// Whatever breaks while nobody waits for it is said in our words too, with our number.
process.on('uncaughtException', error => process.exit(fail(error)))
const words = process.argv.slice(2), asJson = words.includes('--json') || words.join(' ').includes('--output json') || words.includes('--output=json')
try {
  process.exitCode = await start(words)
} catch (error) {
  process.exitCode = fail(error)
}
