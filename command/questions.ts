// Asks the person in front of the terminal. Plain lines, so it works over SSH, without colours and with a screen reader.
import { createInterface } from 'node:readline/promises'
import type { Input } from './commands.ts'
import { yours } from './ends.ts'
import { meant } from './read.ts'
import { bold } from './say.ts'

/** Takes what was typed after the command, or else asks for it. A script is told which flag is missing. */
export async function need(input: Input, flag: string, question: string, words?: readonly string[]): Promise<string> {
  const given = input.flags[flag]
  if (given) return given
  if (!input.asks) throw yours(`--${flag} is missing. ${question}`, `Add --${flag} ${words ? words.join(' or ') : '"…"'}`)
  return words ? await choose(question, words) : await line(question)
}

export async function line(question: string): Promise<string> {
  for (;;) {
    const said = (await typed(`${bold(question)} `)).trim()
    if (said) return said
  }
}

export async function choose(question: string, words: readonly string[]): Promise<string> {
  for (;;) {
    const said = (await typed(`${bold(question)} ${words.join(', ')}: `)).trim().toLowerCase()
    const right = words.filter(word => said && word.startsWith(said))
    const one = right.length === 1 ? right[0] : meant(said, [...words])
    if (one) return one
    console.log(`Type one of these words: ${words.join(', ')}.`)
  }
}

/** A day that is in the calendar and still to come, written as 2027-01-20. */
export function dayToCome(typed: string): string {
  let day: Temporal.PlainDate | undefined
  try { if (/^\d{4}-\d\d-\d\d$/.test(typed)) day = Temporal.PlainDate.from(typed, { overflow: 'reject' }) } catch { /* said below */ }
  const today = Temporal.Now.plainDateISO('Europe/London')
  if (!day) throw yours(`${typed} is not a day.`, `Write year, month and day: ${today.add({ days: 7 })}`)
  if (Temporal.PlainDate.compare(day, today) <= 0) throw yours(`${typed} is not a day to come. Today is ${today}.`)
  return typed
}

export async function yes(question: string): Promise<boolean> {
  for (;;) {
    const said = (await typed(`${bold(question)} `)).trim().toLowerCase()
    if (['y', 'yes'].includes(said)) return true
    if (['n', 'no'].includes(said)) return false
    console.log('Type yes or no.')
  }
}

async function typed(question: string): Promise<string> {
  const door = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return await new Promise((done, failed) => {
      door.on('SIGINT', () => failed(stopped()))
      door.on('close', () => failed(stopped()))
      door.question(question).then(done, failed)
    })
  } finally { door.close() }
}
const stopped = () => yours('You stopped it. Nothing was changed.')

/** Collects what somebody types or pastes and can't see. Terminals put a mark before and after what is pasted, so a line end in there is a letter like any other. */
export class Unseen {
  private letters: string[] = []
  private rest = ''
  private pasted = false
  /** Enter was pressed, and this is what came behind it. A person types nothing there: it is the second line of something pasted. */
  behind: string | undefined
  // An arrow or another special key sends several letters that belong together.
  private static keys = /\x1b\[\[?[0-?]*[ -/]*[@-~]|\x1bO.|\x1b[^[O]|[^\x1b]/gsu
  private static begun = /\x1b(\[\[?[0-?]*[ -/]*|O)?$/

  take(piece: string): void {
    // The key Esc alone sends the one letter with which the others begin.
    const text = (this.rest === '\x1b' && !/^[[O]/.test(piece) ? '' : this.rest) + piece
    this.rest = Unseen.begun.exec(text)?.[0] ?? ''
    for (const key of text.slice(0, text.length - this.rest.length).match(Unseen.keys) ?? []) this.press(key)
  }
  private press(key: string): void {
    if (this.behind !== undefined) this.behind += key
    else if (key === '\x1b[200~') this.pasted = true
    else if (key === '\x1b[201~') this.pasted = false
    else if (key.startsWith('\x1b')) return
    else if (this.pasted) { if (key >= ' ' && key !== '\x7f' || '\r\n\t'.includes(key)) this.letters.push(key) }
    else if (key === '\x03') throw stopped()
    else if ('\r\n\x04'.includes(key)) this.behind = ''
    else if (key === '\x7f' || key === '\b') this.letters.pop()
    else if (key === '\x15') this.letters = []
    else if (key >= ' ' || key === '\t') this.letters.push(key)
  }
  get value(): string { return this.letters.join('').replace(/\r\n?/g, '\n').replace(/\n+$/, '') }
  /** Enter was pressed, and more has come, or more has to come: the first line of a key or of a list is never all of it. */
  get goesOn(): boolean { return !!this.behind || /^(-----BEGIN |[{[]\s*$)/.test(this.value) }
}

/** A value that nobody may see: unseen from the keyboard, or from standard input for a script. `file` says how to give one with several lines. */
export async function hidden(question: string, file: string): Promise<string> {
  const { stdin, stdout } = process
  if (!stdin.isTTY) {
    let all = ''
    for await (const part of stdin.setEncoding('utf8')) all += part
    return all.replace(/\r?\n$/, '')
  }
  // This asks the terminal to mark what is pasted.
  const marks = (on: boolean) => process.env.TERM === 'dumb' ? '' : `\x1b[?2004${on ? 'h' : 'l'}`
  // First the terminal stops showing what comes in, then it asks. The other way round, a busy computer showed the first lines of a key that somebody pasted at once.
  stdin.setRawMode(true).setEncoding('utf8').resume()
  stdout.write(`${bold(question)} ${marks(true)}`)
  const unseen = new Unseen()
  try {
    return await new Promise((done, failed) => {
      let quiet: NodeJS.Timeout | undefined
      stdin.on('data', (piece: string) => {
        try { unseen.take(piece) } catch (error) { return failed(error) }
        if (unseen.behind === undefined) return
        // An old terminal marks nothing, and sends the next line right behind. All of it ends here, not in the shell. On a busy computer or a slow line the rest comes late, so this waits a second for it.
        clearTimeout(quiet)
        quiet = setTimeout(() => unseen.behind ? failed(yours('This value has several lines, and only the first one fits here. Nothing was changed.', `Give it from its file: ${file}`)) : done(unseen.value), unseen.goesOn ? 1000 : 60)
      })
    })
  } finally {
    stdin.setRawMode(false).pause().removeAllListeners('data')
    stdout.write(`${marks(false)}\n`)
  }
}
