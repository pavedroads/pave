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

/** A value that nobody may see: unseen from the keyboard, or from standard input for a script. */
export async function hidden(question: string): Promise<string> {
  const { stdin, stdout } = process
  if (!stdin.isTTY) {
    let all = ''
    for await (const part of stdin.setEncoding('utf8')) all += part
    return all.replace(/\r?\n$/, '')
  }
  stdout.write(`${bold(question)} `)
  stdin.setRawMode(true).setEncoding('utf8').resume()
  try {
    return await new Promise((done, failed) => {
      let value = ''
      stdin.on('data', (piece: string) => {
        // What somebody pastes comes in one piece, and some terminals put a mark before and after it.
        for (const letter of piece.replace(/\x1b\[20[01]~/g, '')) {
          if (letter === '\r' || letter === '\n' || letter === '\x04') return done(value)
          if (letter === '\x03') return failed(stopped())
          if (letter === '\x7f' || letter === '\b') value = value.slice(0, -1)
          else if (letter >= ' ') value += letter
        }
      })
    })
  } finally {
    stdin.setRawMode(false).pause().removeAllListeners('data')
    stdout.write('\n')
  }
}
