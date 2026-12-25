// What the figures say about an app, as the pages show it: each goal and how well it is kept, the calls of a day, and which parts work.
// Without figures a card says what it waits for. A 0 stands here only where somebody counted.
import { seconds, type Cell, type Part } from '../cells/cells.ts'
import type { AppFile } from './cell.ts'
import type { Bill } from './costs.ts'
import { DAYS, type Does } from './figures.ts'
import type { Pave } from './pave.ts'

export type Goal = { what: 'answered' | 'slowest' | 'oldest' | 'finished'; goal: number; is?: number; allowed?: number; used?: number }
type Waits = { waitsFor: string }
type Old = { at?: string; silent?: { turn: string; incident?: string } }
const NO_FIGURES: Waits = { waitsFor: 'the figures of this app' }, FIRST: Waits = { waitsFor: 'the first call' }

const kindOf = (thing: { type: string }): string => thing.type.split(' ')[0]!
const answers = (part: Part): boolean => ['api', 'web', 'custom'].includes(kindOf(part))
/** Rounded down, so that 100 % means that nothing failed. */
const down = (n: number, places: number): number => Math.floor(n * 10 ** places + 1e-6) / 10 ** places

/** What an app does in one place. Undefined: nobody can say it now. */
export async function doesOf(pave: Pave, app: string, environment: string): Promise<Does | undefined> {
  try { return await pave.figures?.of(app, environment) } catch (error: any) { pave.log({ level: 'error', app, text: String(error.stack ?? error) }); return undefined }
}

/** The goals of one component. `is` stands there once somebody counted. */
export function goalsOf(name: string, part: Part, does?: Does): Goal[] {
  const { availability, within } = part.objectives ?? {}, count = does?.month.get(name), run = does?.runs.get(name), goals: Goal[] = [], type = kindOf(part)
  if (availability) {
    const goal = Number.parseFloat(availability)
    goals.push({ what: 'answered', goal, ...(count?.all ? { is: down(100 * (1 - count.failed / count.all), 3), allowed: down(count.all * (100 - goal) / 100, 0), used: Math.round(count.failed) } : {}) })
  }
  if (within) {
    const what = type === 'worker' ? 'oldest' : type === 'job' ? 'finished' : 'slowest', goal = seconds(within) * 1000
    // A run without a good end took at least as long as it lasts now. While that is within the goal, nobody knows yet.
    const took = run && ((run.good ?? 0) >= run.began ? run.good! - run.began : does!.at - run.began > goal ? does!.at - run.began : undefined)
    const is = what === 'slowest' ? does?.slowest.get(name) : what === 'oldest' ? does?.oldest.get(name) : took
    goals.push({ what, goal, ...(is === undefined ? {} : { is: Math.round(is) }) })
  }
  return goals
}
export const kept = (goals: Goal[]): boolean | undefined => { const known = goals.filter(goal => goal.is !== undefined); return known.length ? known.every(({ what, is, goal }) => (what === 'answered' ? is! >= goal : is! <= goal)) : undefined }

/** "error budget 82% left": whoever asks for a release reads what the app can still afford this month. Nothing, while nobody has counted enough calls. */
export async function budgetLeft(pave: Pave, app: string, live: Cell | undefined): Promise<string | undefined> {
  const first = live && firstOf(live), goal = first && goalsOf(...first, await doesOf(pave, app, 'production')).find(one => one.what === 'answered' && one.allowed)
  return goal ? `error budget ${Math.max(0, Math.round(100 * (1 - (goal.used ?? 0) / goal.allowed!)))}% left` : undefined
}

/** Old figures come with their time, and with whose turn it is. */
export async function old(pave: Pave, does?: Does): Promise<Old> {
  if (!does?.silent) return {}
  const [row] = await pave.records.sql<{ record: string }[]>`select r.record from records r join entries e on e.record = r.record and e.n = 1 where r.ask = 'alarm' and r.state = 'open' and e.data->>'text' ilike 'no figures arrive%' order by r.asked_at limit 1`
  return { at: new Date(does.at).toISOString(), silent: { turn: 'Platform', ...(row ? { incident: row.record } : {}) } }
}

/** The figures at the head of the app's page are those of its first component that answers calls. */
export const firstOf = (cell: Pick<Cell, 'components'>): [string, Part] | undefined => { const all = Object.entries(cell.components); return all.find(([, part]) => answers(part)) ?? all[0] }

export async function promiseOf(pave: Pave, cell: Cell | undefined, does?: Does): Promise<object> {
  const first = cell && firstOf(cell)
  if (!first) return { waitsFor: 'the first version' }
  if (cell.environment === 'production' && !does) return NO_FIGURES
  const live = cell.environment === 'production' ? does : undefined
  return { days: DAYS, goals: goalsOf(...first, live), ...await old(pave, live) }
}

export async function callsOf(pave: Pave, cell: Cell | undefined, does?: Does): Promise<object> {
  const first = cell && firstOf(cell)
  if (first && !answers(first[1])) return { waitsFor: 'a component that answers calls' }      // a job is never called
  if (!first || cell.environment !== 'production') return FIRST
  if (!does) return NO_FIGURES
  if (!does.month.get(first[0])?.all && !does.day.has(first[0])) return FIRST
  const day = does.day.get(first[0]), points = does.halves.map(at => ({ at, all: 0, failed: 0, ...day?.get(at) })), all = points.reduce((sum, one) => sum + one.all, 0), failed = points.reduce((sum, one) => sum + one.failed, 0)
  return { perMinute: down(does.minute.get(first[0]) ?? 0, 1), answered: Math.round(all - failed), failed: Math.round(failed), points: points.map(one => ({ at: new Date(one.at).toISOString(), perMinute: down(one.all / 30, 1), failed: Math.round(one.failed) })), ...await old(pave, does) }
}

/** Components, and what the app keeps. `healthy` and `copies` only when somebody counted: before that the circle on the page stays empty.
 *  `file` counts only while the app runs nowhere: a database that main names already is no part of what runs. */
/** A database whose copies leave: when the last whole one was made. Undefined: it sends none, or nobody knows. */
const copyOf = (at?: number): object | undefined => (at === undefined ? undefined : at > 0 ? { at: new Date(at).toISOString() } : { waitsFor: 'its first whole copy' })
export function partsOf(cell: Cell | undefined, file: AppFile | undefined, bill: Bill | undefined, does?: Does): object[] {
  const now = does?.silent ? undefined : does, cost = (name: string) => bill?.parts.find(line => line.name === name)?.pounds, some = (more: Record<string, unknown>) => Object.fromEntries(Object.entries(more).filter(([, value]) => value !== undefined))
  const works = (name: string, part: Part): boolean | undefined => {
    if (kindOf(part) !== 'job') { const ready = now?.ready.get(name); return ready === undefined ? undefined : ready > 0 }
    const run = now?.runs.get(name), [goal] = goalsOf(name, part, now)
    return !run ? undefined : (run.good ?? 0) >= run.began ? true : goal?.is === undefined ? undefined : false
  }
  const components = Object.entries(cell?.components ?? file?.components ?? {} as Record<string, Part>).map(([name, part]) => {
    const paused = (part as Part).paused ?? cell?.paused
    return { name, type: kindOf(part), ...some({ healthy: paused ? undefined : works(name, part as Part), copies: kindOf(part) === 'job' ? undefined : now?.ready.get(name), size: (part as Part).size, cost: cost(name), paused }), ...(cell?.environment === 'production' && now ? { goals: goalsOf(name, part as Part, now) } : {}) }
  })
  const kept = Object.entries((cell ?? file)?.resources ?? {}).map(([name, store]) => { const ready = now?.ready.get(name); return { name, type: kindOf(store), ...some({ healthy: ready === undefined ? undefined : ready > 0, size: (store as { size?: string }).size, cost: cost(name), copied: copyOf(now?.copied.get(name)) }) } })
  return [...components, ...kept]
}
