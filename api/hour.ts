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

/** A line each ten minutes for each of GitHub's counts, and one for each hour that is over. Platform hears of it when a tenth is left of one of them. */
export function watchTheHour(pave: Pave): () => Promise<void> {
  let said = 0, before: Hour[] = []
  return async () => {
    const now = Date.now(), hours = pave.github.hours.filter(one => one.until > now)
    for (const one of before) if (!hours.includes(one)) pave.log({ level: 'info', text: `The hour is over. ${sayHour(one)}` })
    before = hours
    if (!hours.length) return
    if (now - said >= 10 * 60_000) { said = now; for (const one of hours) pave.log({ level: 'info', text: sayHour(one) }) }
    const tight = hours.find(one => one.left < one.of / 10)
    if (tight) await alarm(pave, NEARLY, 'platform', { lines: [sayHour(tight)] })
    else if (hours.every(one => one.left > one.of / 2)) await fineAgain(pave, NEARLY)
  }
}
