// What an app costs in pounds a month: what its file asks for, times one price list. All figures are estimated: the demo gets no bill.
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import type { Cell } from '../cells/cells.ts'
import type { AppFile } from './cell.ts'
import type { Pave } from './pave.ts'
import type { Org } from './rights.ts'

type Prices = { copy: Record<string, number>; job: Record<string, number>; database: Record<string, number>; files: number; topic: number; shared: Record<string, number> }
export const prices: Prices = parse(readFileSync(new URL('./prices.yaml', import.meta.url), 'utf8'))

export type Bill = { total: number; estimated: true; lines: { what: string; pounds: number }[]; parts: { name: string; what: string; pounds: number }[] }
const kind = (thing: { type: string }): string => thing.type.split(' ')[0]!
const some = (n: number, one: string): string => `${n} ${n === 1 ? one : one === 'copy' ? 'copies' : `${one}s`}`

export function costOf(cell: Pick<Cell, 'components' | 'resources' | 'tier'>): Bill {
  const parts = [
    ...Object.entries(cell.components).map(([name, part]) => {
      const size = part.size ?? 'small', copies = part.copies ?? 1
      return kind(part) === 'job' ? { name, what: `a job, ${size}`, pounds: prices.job[size]!, of: 'running' } : { name, what: `${some(copies, 'copy')}, ${size}`, pounds: copies * prices.copy[size]!, of: 'running' }
    }),
    ...Object.entries(cell.resources ?? {}).map(([name, store]) => {
      const type = kind(store)
      return { name, what: type === 'database' ? `a database, ${store.size ?? 'small'}` : type, pounds: type === 'database' ? prices.database[store.size ?? 'small']! : type === 'files' ? prices.files : prices.topic, of: type }
    }),
  ]
  const shared = prices.shared[cell.tier]!, sums = new Map<string, number>()
  for (const { of, pounds } of parts) sums.set(of, (sums.get(of) ?? 0) + pounds)
  const lines = [...sums, ['shared', shared] as [string, number]].filter(([, pounds]) => pounds > 0).map(([what, pounds]) => ({ what, pounds: Math.round(pounds) }))
  return { total: Math.round([...sums.values()].reduce((a, b) => a + b, shared)), estimated: true, lines, parts: parts.map(({ name, what, pounds }) => ({ name, what, pounds: Math.round(pounds) })) }
}

/** What a new app will cost once it is in production, before anything is made: its component, and what its starter code keeps. */
export const costOfNew = (type: string, tier: AppFile['tier'], keeps: AppFile['resources'] = {}): number =>
  costOf({ tier, components: { [type]: { type, ...(type === 'job' ? {} : { copies: 2 }), size: 'small' } }, resources: keeps as Cell['resources'] }).total

/** What the apps of a team cost, with those that only run in development yet. */
export async function teamCost(pave: Pave, org: Org, team: string): Promise<{ total: number; apps: Map<string, number> }> {
  const apps = new Map<string, number>()
  for (const environment of ['production', 'staging', 'development']) for (const cell of await pave.cells(environment)) {
    if (org.repositories.get(cell.app)?.team === team && !org.repositories.get(cell.app)?.retired && !apps.has(cell.app)) apps.set(cell.app, costOf(cell).total)
  }
  return { total: [...apps.values()].reduce((a, b) => a + b, 0), apps }
}
