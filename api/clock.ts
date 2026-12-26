// Everything timed starts here, because GitHub's own timer can come hours late. Each run once, also after a night without Pave, and never when the timer began it already.
import { cardSteps } from './card.ts'
import { isMissing } from './github.ts'
import type { Pave } from './pave.ts'
import { called, type Org } from './rights.ts'
import type { Handler } from './steps.ts'
import { siteSteps } from './site.ts'

export type Timed = {
  name: string
  every: 'hour' | 'day' | 'week'
  at?: string                                   // London time, 05:00
  on?: number                                   // the day of a week, 1 is Monday
  repository: string; event: string             // the workflow of `repository` that starts on this event
  workflow: string                              // its file, to find a run that GitHub's timer began
  payload?: Record<string, unknown>
}
export const TIMED: Timed[] = [
  { name: 'people', every: 'hour', repository: 'company-org', event: 'people', workflow: 'people.yml' },
  { name: 'settings', every: 'hour', repository: 'company-org', event: 'settings', workflow: 'settings.yml' },
  { name: 'porthos', every: 'day', at: '05:00', repository: 'security-scanning', event: 'look', workflow: 'look.yml', payload: { all: true } },
  { name: 'tests of agents', every: 'week', on: 1, at: '04:00', repository: 'platform-agents', event: 'tests', workflow: 'tests.yml' },
  { name: 'site', every: 'day', at: '04:00', repository: 'company-handbook', event: 'site', workflow: 'site.yml' },
  { name: 'copies of the bases', every: 'day', at: '03:00', repository: 'platform-images', event: 'copy', workflow: 'copy.yml' },
  { name: 'does anybody look from outside', every: 'hour', repository: 'security-guardrails', event: 'nobody-looks', workflow: 'nobody-looks.yml' },
]
const HOUR = 3600_000

/** The hour and the day in London, whatever the clock of this machine says. */
function london(at: number): { day: string; time: string; weekday: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(at).map(part => [part.type, part.value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday!) }
}

/** The last moment at which this run was due, at `now` or before. */
export function lastDue({ every, at = '00:00', on }: Timed, now: number): number {
  if (every === 'hour') return Math.floor(now / HOUR) * HOUR
  for (let back = 0; back < 9; back++) {
    const { day } = london(now - back * 24 * HOUR)
    for (const summer of [0, HOUR]) {
      const then = Date.parse(`${day}T${at}:00Z`) - summer, here = london(then)
      if (then <= now && here.day === day && here.time === at && (every === 'day' || here.weekday === on)) return then
    }
  }
  throw new Error(`nobody knows when ${every} at ${at} is`)
}

const RANGE = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]] as const, DAY = 24 * HOUR
const numbers = (field: string, [low, high]: readonly [number, number]): Set<number> => new Set(field.split(',').flatMap(piece => {
  const [, from, to, step] = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(piece) ?? [], first = Number(from ?? low), last = Number(to ?? (from && !step ? from : high)), all = []
  for (let n = first; n <= last; n += Number(step ?? 1) || 1) all.push(n)
  return all
}))
/** The last time between two moments at which a job was due: the five fields of cron, in London time. */
export function dueBetween(schedule: string, from: number, to: number): number | undefined {
  const fields = schedule.trim().split(/\s+/)
  if (fields.length !== 5) return undefined                                                      // by hand
  const [minutes, hours, days, months, weekdays] = fields.map((field, i) => numbers(field, RANGE[i]!)) as [Set<number>, Set<number>, Set<number>, Set<number>, Set<number>]
  let last: number | undefined
  for (let near = to; near > from - DAY && last === undefined; near -= DAY / 2) {
    const { day, weekday } = london(near), [, month, date] = day.split('-').map(Number) as [number, number, number]
    const inMonth = days.has(date), inWeek = weekdays.has(weekday) || (weekday === 0 && weekdays.has(7)), fits = fields[2] === '*' ? inWeek : fields[4] === '*' ? inMonth : inMonth || inWeek
    if (!months.has(month) || !fits) continue
    for (const hour of hours) for (const minute of minutes) for (const summer of [0, HOUR]) {
      const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, then = Date.parse(`${day}T${time}:00Z`) - summer, here = london(then)
      if (then > from && then <= to && here.day === day && here.time === time && then > (last ?? 0)) last = then
    }
  }
  return last
}

/** Starts what is due, looks how the last runs ended, and does our own nightly work. */
export async function turnClock(pave: Pave, own: { name: string; at: string; work: () => Promise<unknown> }[] = [], list = TIMED): Promise<string[]> {
  const { sql } = pave.records, started: string[] = [], now = Date.now()
  const last = async (name: string): Promise<{ due: number; at: number } | undefined> => { const [row] = await sql<{ mark: string; at: Date }[]>`select mark, at from seen where source = ${`clock:${name}`}`; return row && { due: Number(row.mark), at: row.at.getTime() } }
  const mark = (name: string, due: number) => sql`insert into seen (source, mark, at) values (${`clock:${name}`}, ${String(due)}, ${new Date(now)}) on conflict (source) do update set mark = excluded.mark, at = excluded.at`

  for (const one of list) {
    const due = lastDue(one, now), had = await last(one.name)
    try {
      if (had && had.due >= due) { await ended(pave, one, had, now); lost.get(pave)?.delete(one.name); continue }
      const repo = pave.github.with(one.repository, { contents: 'write', actions: 'read' }), { data } = await repo.news(`/actions/workflows/${one.workflow}/runs?per_page=20`)
      const already = ((data?.workflow_runs ?? []) as any[]).some(run => run.event === 'schedule' && Date.parse(run.created_at) >= due)
      if (!already) {
        await repo.post('/dispatches', { event_type: one.event, client_payload: { ...one.payload, startedBy: 'pave', due: new Date(due).toISOString() } })
        started.push(one.name)
      }
      await mark(one.name, due)
      lost.get(pave)?.delete(one.name)
    } catch (error: any) {
      pave.log({ level: 'warn', timed: one.name, text: error.message })
      // GitHub answers, and knows no such repository or workflow. That does not mend itself.
      if (!isMissing(error)) continue
      const all = lost.get(pave) ?? new Map<string, number>(), since = all.get(one.name) ?? now
      lost.set(pave, all.set(one.name, since))
      if (now - since >= BEGINS) await alarm(pave, didNotBegin(one), 'platform', { page: pageOf(one), lines: [error.message] })
    }
  }
  for (const { name, at, work } of own) {
    const due = lastDue({ name, every: 'day', at, repository: '', event: '', workflow: '' }, now), had = await last(name)
    if (had && had.due >= due) continue
    await work(); await mark(name, due); started.push(name)
  }
  return started
}

const BEGINS = 10 * 60_000                       // GitHub makes the run within seconds
const lost = new WeakMap<Pave, Map<string, number>>()                                             // since when GitHub knows nothing of a run
const didNotBegin = ({ name, repository }: Timed): string => `The run ${name} of ${repository} did not begin`
const pageOf = ({ repository, workflow }: Timed): string => `https://github.com/pavedroads/${repository}/actions/workflows/${workflow}`

/** Ten minutes after its start there has to be a run, and two hours after its time a good end. Platform hears of it once, not every hour. */
async function ended(pave: Pave, one: Timed, had: { due: number; at: number }, now: number): Promise<void> {
  const { data } = await pave.github.with(one.repository, { actions: 'read' }).news(`/actions/workflows/${one.workflow}/runs?per_page=20`), runs = (data?.workflow_runs ?? []) as any[]
  const good = runs.find(run => run.conclusion === 'success'), first = runs.at(-1), since = Date.parse(good?.updated_at ?? first?.created_at ?? new Date(now).toISOString())
  const most = (good ? { hour: HOUR, day: 24 * HOUR, week: 7 * 24 * HOUR }[one.every] : 0) + 2 * HOUR
  const text = `The run ${one.name} of ${one.repository} has no good end`
  if (now - since > most) await alarm(pave, text, 'platform', { page: runs[0]?.html_url }); else if (good) await fineAgain(pave, text)
  if (runs.some(run => !['push', 'pull_request'].includes(run.event) && Date.parse(run.created_at) >= had.due)) await fineAgain(pave, didNotBegin(one))
  // Twenty newer ones hide it: then nobody knows, and nobody is called for that.
  else if (now - had.at > BEGINS && !(runs.length === 20 && Date.parse(runs.at(-1).created_at) >= had.due)) await alarm(pave, didNotBegin(one), 'platform', { page: pageOf(one) })
}

/** One alarm for one trouble: the same one joins while it is open. Closing the issue ends it. */
export async function alarm(pave: Pave, text: string, team: string, data: { page?: string; soon?: boolean; lines?: string[] } = {}): Promise<string> {
  const { record, joined } = await pave.records.begin({ prefix: 'INC', ask: 'alarm', team, person: 'pave', what: { text }, caller: 'pave', key: `${text} ${new Date(Date.now()).toISOString()}`, steps: [{ name: 'alarm', input: { text, team, ...data } }, { name: 'alarm-over' }] })
  if (!joined) void pave.steps.go(record)
  return record
}

const since = new WeakMap<Pave, Map<string, number>>()
const NOT_FINISHED = "The cell maker can't finish "
/** What the cell maker can't finish for two minutes becomes one alarm for Platform. The place is its name, because the words behind it may change. It ends when all is fine again. */
export async function lookAtTroubles(pave: Pave, minutes = 2): Promise<void> {
  const all = await pave.maps.troubles(), had = since.get(pave), now = Date.now(), here = new Map(Object.keys(all).map(what => [what, had?.get(what) ?? now]))
  since.set(pave, here)
  for (const [what, text] of Object.entries(all)) if (now - here.get(what)! >= minutes * 60_000) await alarm(pave, `${NOT_FINISHED}${what}`, 'platform', { lines: [text, ...teamBehind(await pave.org(), what)] })
  await fineAgain(pave, NOT_FINISHED, what => all[what] === undefined)
}
const lastLine = (record: string): string => `Run record: ${record}`
const issueOf = async (pave: Pave, record: string): Promise<any> => (await pave.github.with('platform-clusters', { issues: 'write' }).get('/issues?labels=alarm&state=all&per_page=100') as any[] ?? []).find(one => one.body?.split(/\r?\n/).includes(lastLine(record)))
/** What an alarm was about is well again, so it ends, and its issue closes. Before nine in the morning there is no issue yet, and then none comes. */
export async function fineAgain(pave: Pave, begins: string, well: (rest: string) => boolean = rest => rest === ''): Promise<void> {
  const { sql } = pave.records, open = await sql<{ record: string; text: string }[]>`select r.record, s.input->>'text' as text from records r join steps s using (record) where r.ask = 'alarm' and r.state = 'open' and s.name = 'alarm' and starts_with(s.input->>'text', ${begins})`
  for (const { record, text } of open) {
    if (!well(text.slice(begins.length))) continue
    await pave.steps.busy.get(record)                                                             // its issue may be opening right now, and nobody else would close it
    const [step] = await sql<{ issue: number | null; tries: number }[]>`select (result->>'issue')::int as issue, tries from steps where record = ${record} and name = 'alarm'`
    // After a try that failed GitHub may have it all the same. When it does not say so now, the end does not wait for it: other work may stand behind this.
    const issue = step?.issue ?? (step?.tries ? (await issueOf(pave, record).catch(() => undefined))?.number : undefined)
    if (issue) await pave.github.with('platform-clusters', { issues: 'write' }).patch(`/issues/${issue}`, { state: 'closed', state_reason: 'completed' })
    await pave.records.end(record, 'done', 'pave', { text: 'It is fine again' })
  }
}
const teamBehind = (org: Org, what: string): string[] => { const app = /^apps\/([a-z0-9-]+)\//.exec(what)?.[1], team = app && org.owned.get(app)?.team; return team ? [`${app} belongs to ${called(team)}`] : [] }

/** Nine to five in London, Monday to Friday. What can wait until then does. */
export const working = (at: number): boolean => { const { time, weekday } = london(at); return time >= '09:00' && time < '17:00' && weekday >= 1 && weekday <= 5 }

export function alarmSteps(pave: Pave): Record<string, Handler> {
  const issues = () => pave.github.with('platform-clusters', { issues: 'write' })
  return {
    alarm: async job => {
      const { text, page, soon, lines = [], team } = job.input
      if (!soon && !working(Date.now())) return { wait: 300, for: 'nine in the morning' }
      const made = await issueOf(pave, job.record) ?? await issues().post('/issues', { title: text, labels: ['alarm'], body: [`${text}. ${called(team)} has to look.`, ...lines.map((line: string) => `- ${line}`), ...(page ? ['', page] : []), '', lastLine(job.record)].join('\n') })
      job.say('pave', 'told', { issue: made.number })
      return { done: { issue: made.number } }
    },
    'alarm-over': async job => {
      const issue = await issues().get(`/issues/${job.results.alarm.issue}`)
      return issue?.state === 'open' ? { wait: 300, for: 'somebody to close the alarm' } : { done: {} }
    },
    ...cardSteps(pave), ...siteSteps(pave),       // a card for a team, and the site after a change in a wiki
  }
}
