// GitHub answers an App only so often in an hour. When that is used up, Pave stands still until the hour is over. So it says how much is left and who asked most, before that happens.
import { alarm, fineAgain } from './clock.ts'
import type { Hour } from './github.ts'
import type { Pave } from './pave.ts'

const NEARLY = 'Pave has nearly used up its questions to GitHub for this hour'
const clock = (at: number): string => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })
export function sayHour({ left, of, until, free, most }: Hour): string {
  const all = [...most].sort(([, a], [, b]) => b - a), asked = all.reduce((sum, [, n]) => sum + n, 0)
  return `GitHub counted ${asked} questions of this program and ${free} were free, because nothing had changed. ${left} of ${of} are left until ${clock(until)}. Most came from: ${all.slice(0, 8).map(([who, n]) => `${who} ${n}`).join(', ')}`
}

/** A line each ten minutes and one for each hour that is over. Platform hears of it when a tenth is left. */
export function watchTheHour(pave: Pave): () => Promise<void> {
  let said = 0, before: Hour | undefined
  return async () => {
    const { hour } = pave.github, now = Date.now()
    if (before && before !== hour) pave.log({ level: 'info', text: `The hour is over. ${sayHour(before)}` })
    before = hour
    if (!hour || hour.until < now) return
    if (now - said >= 10 * 60_000) { said = now; pave.log({ level: 'info', text: sayHour(hour) }) }
    if (hour.left < hour.of / 10) await alarm(pave, NEARLY, 'platform', { lines: [sayHour(hour)] })
    else if (hour.left > hour.of / 2) await fineAgain(pave, NEARLY)
  }
}
