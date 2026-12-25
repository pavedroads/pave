// How things look in a terminal. Colours only help the eye: every word says the same without them.
import { styleText } from 'node:util'

type Look = Parameters<typeof styleText>[0]
// styleText leaves colours out by itself when nobody looks (a pipe, a file) and when NO_COLOR is set.
const paint = (look: Look) => (text: string) => styleText(look, text, { stream: process.stdout })
export const bold = paint('bold')
export const dim = paint('dim')
export const green = paint('green')
export const yellow = paint('yellow')
export const red = paint('red')

/** Words of somebody else, for the eye only. A letter that steers the terminal could hide half of a reason or write into the clipboard, so a sign stands in its place. */
export const plain = (text: string): string => text.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, letter =>
  letter === '\n' || letter === '\t' ? letter : letter < ' ' ? String.fromCharCode(0x2400 + letter.charCodeAt(0)) : '\ufffd')

/** Is a person looking, so that we may ask something? */
export const somebodyLooks = () => !!process.stdin.isTTY && !!process.stdout.isTTY

/** Columns with two spaces between them. Colours may stand in the cells. */
export function columns(rows: string[][], indent = ''): string[] {
  const bare = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '')
  const wide = (rows[0] ?? []).map((_, k) => Math.max(...rows.map(row => bare(row[k] ?? '').length)))
  return rows.map(row => indent + row.map((cell, k) => k === row.length - 1 ? cell : cell + ' '.repeat(wide[k] - bare(cell).length + 2)).join('').trimEnd())
}

/** £38, and £6.40 when the pence matter. */
export const pounds = (n: number) => `£${Number.isInteger(n) ? n.toLocaleString('en-GB') : n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** checkout is Checkout. */
export const title = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)
/** Whoever stands in a run record: leila-haddad is Leila Haddad. One with a number is a real account, and that is shown as it is. */
export const person = ({ person: name, number }: { person: string, number?: string }) => number ? name : name.split('-').map(title).join(' ')

/** "a", "a and b", "a, b and c" */
export const list = (names: readonly string[], word = 'and') => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`

/** 41 s, 1 min 20 s, 7 min 46 s, 2 h 5 min */
export function took(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return seconds % 60 ? `${minutes} min ${seconds % 60} s` : `${minutes} min`
  return minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes / 60} h`
}

/** 00:09, 04:58, since somebody asked */
export const sinceStart = (ms: number) => [Math.floor(ms / 60_000), Math.floor(ms / 1000) % 60].map(n => String(Math.max(0, n)).padStart(2, '0')).join(':')

/** All of us read the time of London, here and on our pages. */
const london = { timeZone: 'Europe/London' }
/** 14:05 */
export const clock = (at: string | number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...london })

/** today, yesterday, or 4 March, with the year when it is another one */
export function day(at: string | number, now = Date.now()): string {
  const date = (n: string | number) => new Date(n).toLocaleDateString('sv-SE', london) // 2027-03-04
  const days = (Date.parse(date(now)) - Date.parse(date(at))) / 86_400_000
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(date(at).slice(0, 4) !== date(now).slice(0, 4) ? { year: 'numeric' } : {}), ...london })
}

/** 14:05 today, 03:12 yesterday, 16:30 on 6 September */
export const moment = (at: string | number, now = Date.now()) => `${clock(at)} ${/^\d/.test(day(at, now)) ? 'on ' : ''}${day(at, now)}`
