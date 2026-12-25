// A look inside a running app: waits for the yes, then takes one word after the other, until the look is over.
import { createInterface } from 'node:readline'
import type { Input, Output } from '../commands.ts'
import { ours } from '../ends.ts'
import { acceptedLines, follow, type RunRecord } from '../follow.ts'
import { change, get, type Accepted } from '../pave.ts'
import { meant } from '../read.ts'
import { clock, columns, person } from '../say.ts'

type Look = { record: string, app: string, environment: string, component: string, state: 'waits' | 'open' | 'over', until?: string, waitsFor?: string, says?: string, words: { number: number, word: string, lines?: string[] }[] }

const words: Record<string, string> = {
  state: 'all of the following at once', health: 'what the app says about itself', memory: 'memory, threads, open files, and since when it runs', connections: 'where it listens, and whom it speaks to',
  files: 'what it wrote into /tmp: names and sizes', settings: 'its settings. What could be a secret is hidden', lines: 'where its lines are', end: 'ends this look now',
}
/** What a program in a cluster wrote is plain text here: nothing in it moves the cursor or changes the title of the window. The cluster and Pave look at it too. */
export const plain = (line: string): string => line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')

const every = Number(process.env.PAVE_LOOK_EVERY ?? 2) * 1000
const pause = (ms: number) => new Promise<void>(done => { setTimeout(done, ms) })

export async function lookInside(input: Input, ask: { app: string, environment: string, minutes: number, reason: string }): Promise<Output> {
  const { body: said } = await change('/v1/access', ask)
  if (!input.asks && !input.wait) return { body: said, lines: acceptedLines(said as Accepted, 'the same command once more, with --wait'), exit: 10 }
  const { record } = said as Accepted, look = () => get<Look>(`/v1/access/${record}`)
  input.say(`Accepted. Run record ${record}`)
  let now = await look(), waits = ''
  for (; now.state === 'waits'; now = await look()) {
    if (now.waitsFor && now.waitsFor !== waits) input.say(`Waiting for: ${waits = now.waitsFor}${/^a yes/.test(waits) && said.page ? ` at ${said.page}` : ''}`)
    await pause(every)
  }
  // A no, or a door that refused: its record says why, and how the command ends.
  if (!now.until) return follow(said as Accepted, input.say).then(over => ({ body: now, lines: [now.says ?? over.state] }))
  const { agreed = [], page } = await get<RunRecord>(`/v1/records/${record}`)
  input.say(`${agreed.length ? `${person(agreed.at(-1)!.person)} agreed. ` : ''}Open until ${clock(now.until)}. It ends by itself.`)
  input.say(`Type a word: ${Object.keys(words).join(', ')}. Each one goes into the record.`)
  input.say('The tool shows no password and has no way into the database, so its password stays as it is.')
  if (now.state === 'open') now = await inside(input, now, look)
  return { body: now, lines: [`${(now.says ?? 'The look is over').replace(/\.$/, '')}.`, `Who asked, who agreed and what was typed: ${page ?? record}`] }
}

/** One word after the other, from the keyboard or from a script. When nobody types any more, the look ends too. */
async function inside(input: Input, now: Look, look: () => Promise<Look>): Promise<Look> {
  const { stdin, stdout } = process, seen = !!stdin.isTTY && input.asks, typed: string[] = []
  const door = createInterface({ input: stdin, ...(seen ? { output: stdout, prompt: 'look> ' } : {}) })
  let left = false, wake = () => {}
  door.on('line', line => { typed.push(line); wake() }).on('close', () => { left = true; wake() }).on('SIGINT', () => door.close())
  try {
    for (;;) {
      if (seen && !typed.length && !left) door.prompt()
      while (!typed.length && !left) {
        // Without a word it looks every ten seconds, and right after the end, whether the look is over. This clock holds up nobody who is done.
        await new Promise<void>(done => { wake = done; setTimeout(done, Math.min(10_000, Math.max(0, Date.parse(now.until!) - Date.now()) + 500)).unref() })
        if (!typed.length && !left && (now = await look()).state === 'over') { if (seen) stdout.write('\n'); return now }
      }
      const word = wordOf(typed.shift() ?? 'end', input.say)
      if (!word) continue
      if (!seen) input.say(`look> ${word}`)
      if ((now = await look()).state === 'over') return now
      const { body: { number } } = await change<{ number: number }>(`/v1/access/${now.record}/words`, { word })
      for (const late = Date.now() + 40_000; ; await pause(Math.min(every, 300))) {
        now = await look()
        const { lines } = now.words.find(one => one.number === number) ?? {}
        if (lines) for (const line of lines) input.say(plain(line))
        if (now.state === 'over') return now
        if (lines && word !== 'end') break
        if (Date.now() > late) throw ours('The tool gives no answer. The look ends by itself.', `Look again: the same command once more`)
      }
    }
  } finally { door.close() }
}

/** Only words of the tool leave this computer. Nothing else that somebody types goes anywhere. */
function wordOf(line: string, say: (line: string) => void): string | undefined {
  const word = plain(line).trim().toLowerCase()
  if (!word) return undefined
  if (['exit', 'quit', 'q'].includes(word)) return 'end'
  if (Object.hasOwn(words, word)) return word
  const close = ['help', '?'].includes(word) ? undefined : meant(word, Object.keys(words))
  if (!['help', '?'].includes(word)) say(`There is no word ${word.slice(0, 40)}.${close ? ` Did you mean ${close}?` : ''}`)
  if (!close) for (const row of columns(Object.entries(words), '  ')) say(row)
  return undefined
}
