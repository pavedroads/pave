// Figures and times in the words of the pages. No imports, so that Node can test this file as it is.

const london = 'Europe/London'
/** Pave does not know everything on the first day. A figure or a time that is missing must never break a page. */
const unknown = 'not known'
export const isTime = (at?: string): at is string => !Number.isNaN(Date.parse(at ?? ''))
const part = (at: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: london, ...options }).format(new Date(at))
const dayNumber = (at: string) => {
  const [day, month, year] = part(at, { day: '2-digit', month: '2-digit', year: 'numeric' }).split('/').map(Number)
  return Date.UTC(year, month - 1, day) / 86_400_000
}

export const count = (n?: number) => (n === undefined ? unknown : new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(n))

/** £38, £1,500, and £6.40 when the pence matter. */
export const pounds = (n?: number) =>
  n === undefined ? unknown : `£${new Intl.NumberFormat('en-GB', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n)}`

/** Never rounds up to a promise that was not kept: 99.996 is 99.99, not 100. */
export const percent = (n: number) => `${Math.floor(n * 100 + 1e-6) / 100}%`

/** 310 ms, 2.5 s, 5 minutes, 1 hour 20 minutes. */
export function duration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${Math.round(ms / 100) / 10} s`
  const minutes = Math.round(ms / 60_000)
  if (minutes < 60) return some(minutes, 'minute')
  const rest = minutes % 60
  return rest ? `${some(Math.floor(minutes / 60), 'hour')} ${some(rest, 'minute')}` : some(minutes / 60, 'hour')
}

export const some = (n: number, thing: string) => `${count(n)} ${thing}${n === 1 ? '' : 's'}`

export const clock = (at?: string) => (isTime(at) ? part(at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : unknown)

const HOUR = 3_600_000
/** The times below a chart: 0, 6, 12 and 18 o'clock in London, each at its place between the points (`n` counts them, 1.5 is half way from the second to the third).
 *  A chart that is too young for two of these says when it begins and when it ends. */
export function hours(points: { at: string }[]): { n: number; says: string }[] {
  const at = points.map(p => Date.parse(p.at)), marks: { n: number; says: string }[] = []
  for (let n = 1; n < at.length; n++) {
    for (let hour = Math.floor(at[n - 1] / HOUR) * HOUR + HOUR; hour <= at[n]; hour += HOUR) {
      const says = clock(new Date(hour).toISOString())
      if (/^(00|06|12|18):/.test(says)) marks.push({ n: n - 1 + (hour - at[n - 1]) / (at[n] - at[n - 1]), says })
    }
  }
  return marks.length > 1 || at.length < 2 ? marks : [{ n: 0, says: clock(points[0].at) }, { n: at.length - 1, says: clock(points[at.length - 1].at) }]
}

/** 4 March 2027 */
export const date = (at?: string) => (isTime(at) ? part(at, { day: 'numeric', month: 'long', year: 'numeric' }) : unknown)

/** "today", "yesterday" or the date, seen from the day on which Pave answered. */
export function day(at: string | undefined, asOf: string): string {
  if (!isTime(at)) return unknown
  const days = dayNumber(asOf) - dayNumber(at)
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : date(at)
}

/** "06:00 today", "03:12 yesterday", "16:30 on 6 September 2027". */
export function moment(at: string | undefined, asOf: string): string {
  if (!isTime(at)) return unknown
  const when = day(at, asOf)
  return `${clock(at)} ${when === 'today' || when === 'yesterday' ? when : `on ${when}`}`
}

/** The time alone when it was today, else with its day. */
export const shortMoment = (at: string, asOf: string) => (day(at, asOf) === 'today' ? clock(at) : moment(at, asOf))

/** A month counts to its last day: "30 September 2027, in 16 days", and far away only "August 2028". */
export function ending(month: string, asOf: string): string {
  const [year, number] = month.split('-').map(Number)
  const last = new Date(Date.UTC(year, number, 0, 12)).toISOString()
  const days = dayNumber(last) - dayNumber(asOf)
  if (days > 90) return part(last, { month: 'long', year: 'numeric' })
  return `${date(last)}, ${days < 0 ? 'over' : days === 0 ? 'today' : `in ${some(days, 'day')}`}`
}

/** "8 minutes", for something that is still going on. */
export const since = (at: string, asOf: string) => (isTime(at) ? duration(Math.max(60_000, Date.parse(asOf) - Date.parse(at))) : unknown)

/** checkout is Checkout. */
export const title = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, ' ')

/** leila-haddad is Leila Haddad. */
export const person = (account: string) => account.split('-').map(large).join(' ')

/** Some lines in a record are written by a program of ours, and not by a person. */
export const program = (who: string) =>
  who.startsWith('letterbox-') ? `The letterbox of ${who.slice(10)}` : ({ 'org-admin': 'The program of company-org', porthos: 'Porthos', pave: 'Pave', 'pave-releases': 'Pave', 'look-door': 'The door for looks', 'pave-approval': 'The approval page' } as Record<string, string>)[who]

/** "partner/card-processor" is "card processor". */
export const plain = (name: string) => (name.startsWith('partner/') ? name.slice(8).replace(/-/g, ' ') : name)

/** No app may be called like this. So a run record with such a name is about one of our own repositories, and that has no page here. */
export const isOurs = (name: string) => /^(company|platform|security|team)-|^\.github$/.test(name)

/** "a", "a and b", "a, b and c". */
export const list = (names: string[], word = 'and') =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`

/** A version keeps its small v. */
export const large = (text: string) => (/^v\d/.test(text) ? text : text.charAt(0).toUpperCase() + text.slice(1))

/** Ends with one full stop, whether Pave sent one or not. */
export const sentence = (text: string) => (/[.?!]$/.test(text) ? text : `${text}.`)

/** Nobody here is late: "GitHub asks us to wait until 06:40", "Porthos does not answer". */
export const silence = (what = '') => /^GitHub (asks|wants) |^[^,]+ (does|did) not answer\b/.test(what)

/** "Waits for the database". What is a sentence already stays as it is: "v1.1.0 gets 10 of 100 calls". Our check on GitHub has the name that the page for a yes gives it. */
export const waits = (what: string) => (/^v\d/.test(what) || silence(what) ? what : `Waits for ${what === 'the check of pave-approval' ? 'our own check' : what}`)

/** The mark of one place. Red says that something is wrong, and a version that only starts is not ill. */
export const wellIn = (place: { healthy?: boolean; says?: string }) => (place.healthy === false && /^v\S+ starts\b/.test(place.says ?? '') ? undefined : place.healthy)

/** What something waits for and since when. A check often says more: "pave-approval, which says: Leila asked for it. Sofia can say yes." */
export function waiting(what: string, since?: string): string {
  if (silence(what)) return `${sentence(what)} It goes on by itself after that.`
  const [, who = what, said] = what.match(/^(.+?), which says: (.+)$/s) ?? []
  // The check on GitHub is called pave-approval. People know the page behind it.
  return `${sentence(waits(who === 'pave-approval' ? 'the approval page' : who) + (since ? `, since ${since}` : ''))}${said ? ` It says: ${sentence(said)}` : ''}`
}

/** What is under way, in front of what it waits for: "Test copy: Waits for room for one more". An ask that has no word here goes without. */
const ASKS: Record<string, string> = {
  create: 'New app', image: 'New version', preview: 'Test copy', release: 'Release', rollback: 'Going back', pause: 'Stop', resume: 'Going on', 'go-on': 'Going on', start: 'Run by hand', access: 'Look inside', secret: 'Secret',
  partner: 'Partner', exception: 'Exception', move: 'Move to another team', retire: 'End of the app', security: 'Flaw', dependabot: 'Newer parts', 'agent-task': 'Task for an agent', block: 'Blocked image',
}
export const about = (ask?: string) => (ask && ASKS[ask] ? `${ASKS[ask]}: ` : '')

/** Who has to say yes. Names alone are a choice: "Marta or Ravi". A team, or a choice of its own, is one more turn: "Security and Sofia or Yuki". */
export const whoSays = (who: string[]) => list(who.map(w => w.replace(/ and from /g, ' and ')), who.some(w => w === 'Security' || / or /.test(w)) ? 'and' : 'or')

/** "Last day: 17 September 2027." A flaw that nobody has mended yet has no last day, and Pave says so in words. */
export const lastDay = (day: string) => (isTime(day) ? `Last day: ${date(day)}.` : sentence(large(day)))

/** What one goal is about, how far it is, and what is left. `part` is how much of the limit is used, from 0 to 1. */
export function goal(g: { what: string; goal: number; is?: number; allowed?: number; used?: number }) {
  const inTime = g.what !== 'answered'
  const says = {
    answered: 'Answers without an error',
    slowest: 'Slowest 1 in 100',
    oldest: 'Oldest message waits',
    finished: 'Finished after',
  }[g.what] ?? g.what
  const figure = (n: number) => (inTime ? duration(n) : percent(n))
  if (g.is === undefined) return { says, goal: `goal ${figure(g.goal)}`, kept: true }
  const kept = inTime ? g.is <= g.goal : g.is >= g.goal
  const used = g.used ?? 0
  const allowed = g.allowed ?? 0
  return {
    says,
    is: figure(g.is),
    goal: `goal ${figure(g.goal)}`,
    kept,
    part: inTime ? g.is / g.goal : allowed ? used / allowed : kept ? 0 : 1,
    left: inTime
      ? kept ? `${duration(g.goal - g.is)} to spare` : `${duration(g.is - g.goal)} too slow`
      : allowed ? `${count(used)} of ${count(allowed)} allowed failures used` : '',
  }
}

/** "taken back at 03:12 by Chloe Dubois, INC-209, R-1093" */
export const takenBack = (back: { at: string; by: string; incident?: string; record: string }, asOf: string) =>
  `taken back at ${shortMoment(back.at, asOf)} by ${back.by}, ${[back.incident, back.record].filter(Boolean).join(', ')}`

/** "41 calls a minute at 14:05. No newer figures. Platform knows: INC-214" */
export const noNewer = (at: string, asOf: string, silent: { turn: string; incident?: string }) =>
  `at ${shortMoment(at, asOf)}. No newer figures. ${silent.turn} knows${silent.incident ? `: ${silent.incident}` : '.'}`

/** "asked by Owen Price, approved by Sofia Marques", with "no second person" or "rehearsal" where it is so. */
export const askedBy = (yes: { asked: string; agreed?: string; note?: string }) =>
  [yes.asked && `asked by ${yes.asked}`, yes.agreed && `approved by ${yes.agreed}`, yes.note].filter(Boolean).join(', ')
