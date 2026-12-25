// A schedule in words, and when it runs next. A job keeps the time of London, also when the clocks change there.
import { yours } from './ends.ts'

export const zone = 'Europe/London'
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const months = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const reach = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]]

/** The numbers that one field of cron means: 1-5 is 1, 2, 3, 4, 5. */
function numbers(field: string, [low, high]: number[]): number[] {
  const found = new Set<number>()
  for (const piece of field.split(',')) {
    const [, from, to, step] = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(piece) ?? []
    const start = from === '*' ? low : Number(from), end = from === '*' || (step && !to) ? Number(to ?? high) : Number(to ?? from)
    if (from === undefined || start < low || end > high || start > end || step === '0') throw yours(`schedule: ${field} is no such time.`, 'Write five fields: minute, hour, day, month, day of the week. Such as "30 2 * * 1-5"')
    for (let n = start; n <= end; n += Number(step ?? 1)) found.add(n)
  }
  return [...found].sort((a, b) => a - b)
}

function read(schedule: string) {
  const fields = schedule.trim().split(/\s+/)
  if (fields.length !== 5) throw yours(`schedule: "${schedule}" has ${fields.length} fields, not five.`, 'Write minute, hour, day, month and day of the week, such as "30 2 * * 1-5", or: by hand')
  const [minutes, hours, dates, inMonths, week] = fields.map((field, k) => numbers(field, reach[k]))
  return { fields, minutes, hours, dates, inMonths, week: new Set(week.map(day => day % 7)) }
}

/** The next start after `now`, in London. */
export function nextRun(schedule: string, now = Temporal.Now.zonedDateTimeISO(zone)): Temporal.ZonedDateTime | undefined {
  const { fields, minutes, hours, dates, inMonths, week } = read(schedule)
  // As in every cron: with a day of the month and a day of the week, one of them is enough.
  const fits = (date: Temporal.PlainDate) => {
    const byDate = dates.includes(date.day), byWeek = week.has(date.dayOfWeek % 7)
    return inMonths.includes(date.month) && (fields[2] !== '*' && fields[4] !== '*' ? byDate || byWeek : byDate && byWeek)
  }
  for (let date = now.toPlainDate(), k = 0; k < 4 * 366; date = date.add({ days: 1 }), k++) {
    if (!fits(date)) continue
    for (const hour of hours) for (const minute of minutes) {
      const at = date.toZonedDateTime({ timeZone: zone, plainTime: { hour, minute } })
      // Once a year an hour does not exist.
      if (at.hour === hour && Temporal.ZonedDateTime.compare(at, now) > 0) return at
    }
  }
}

const runs = (numbers: number[]) => numbers.length > 2 && numbers.every((n, k) => k === 0 || n === numbers[k - 1] + 1)
const names = (numbers: number[], words: string[]) => runs(numbers) ? `${words[numbers[0]]} to ${words[numbers.at(-1)!]}` : numbers.map(n => words[n]).join(numbers.length === 2 ? ' and ' : ', ')
const two = (n: number) => String(n).padStart(2, '0')

/** "02:30, Monday to Friday, London time" */
export function inWords(schedule: string): string {
  const { fields, minutes, hours, dates, inMonths } = read(schedule)
  const every = /^\*\/(\d+)$/.exec(fields[0])
  const time = every && fields[1] === '*' ? `every ${every[1]} minutes`
    : fields[0] === '*' ? 'every minute'
    : fields[1] === '*' ? `every hour at ${minutes.map(m => `:${two(m)}`).join(', ')}`
    : hours.length * minutes.length <= 4 ? hours.flatMap(h => minutes.map(m => `${two(h)}:${two(m)}`)).join(', ')
    : `${hours.length * minutes.length} times a day, first at ${two(hours[0])}:${two(minutes[0])} and last at ${two(hours.at(-1)!)}:${two(minutes.at(-1)!)}`
  const week = fields[4] === '*' ? [] : numbers(fields[4], reach[4]), onDate = fields[2] !== '*'
  const when = [
    ...(week.length ? [names(week, days)] : []),
    ...(onDate ? [`day ${dates.join(', ')} of the month`] : []),
  ].join(' or ') || (fields[1] === '*' ? '' : 'every day')
  return [time, when, fields[3] === '*' ? '' : `in ${names(inMonths, months)}`, 'London time'].filter(Boolean).join(', ').replace(/^e/, 'E')
}

/** "today", "tomorrow", "Monday", "5 March" */
export function nextInWords(schedule: string, now = Temporal.Now.zonedDateTimeISO(zone)): string {
  const next = nextRun(schedule, now)
  if (!next) return 'never. Is there such a day?'
  const far = now.toPlainDate().until(next.toPlainDate()).days
  return far === 0 ? 'today' : far === 1 ? 'tomorrow' : far < 7 ? days[next.dayOfWeek] : `${next.day} ${months[next.month]}${next.year === now.year ? '' : ` ${next.year}`}`
}
