// Whom a version reaches in production. In development and staging a door opens by itself. Here only app.yaml opens one, and the starter code opens none.
import type { Cell } from '../cells/cells.ts'
import { called, list } from './rights.ts'

type Parts = Pick<Cell, 'components'>
const NAMES: Record<string, string> = { staff: 'our own people' }
const callers = ({ components }: Parts): string[] => [...new Set(Object.values(components).flatMap(part => (Array.isArray(part.openTo) ? part.openTo : Object.keys(part.openTo ?? {}))))]

/** What whoever brings it out has to know. It is no refusal: a first version that nobody can call is a good way to begin. */
export function nobodyCalls(cell: Parts & { app: string }): string | undefined {
  const parts = Object.entries(cell.components).filter(([, { type }]) => ['api', 'web'].includes(type.split(' ')[0]!)).map(([name]) => name)
  if (parts.length === 0 || callers(cell).length > 0) return undefined
  return `Nobody can call ${cell.app} in production: its app.yaml opens ${list(parts)} to nobody. For everybody, write openTo: [public] under ${parts[0]}`
}

/** The last sentence of a release. */
export function reached(cell: Parts & { app: string }, version: string): string {
  const who = callers(cell).sort().map(name => NAMES[name] ?? (name.startsWith('partner/') ? called(name.slice(8)) : name))
  if (who.includes('public')) return `every customer has ${version}`
  return nobodyCalls(cell) ?? (who.length > 0 ? `${list(who)} can call ${version} now. It has no public address, because app.yaml opens nothing to the public` : `${version} does its work now`)
}
