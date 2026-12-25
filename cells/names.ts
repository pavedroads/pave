// Names that more than one program has to know. OpenRiti makes the name of a cell by a rule, so the rule stands here a second time.
import { createHash } from 'node:crypto'

const LIMIT = 63
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/** The namespace of an app in one environment. `names.test.ts` compares it with names from OpenRiti's own tests. */
export function cellNamespace(project: string, environment: string, space = 'pavedroads'): string {
  const parts = ['dp', space, project, environment]
  const room = LIMIT - 8 - parts.length
  const each = Math.floor(room / parts.length)
  const cut = parts.map((part, i) => part.slice(0, each + (i < room % parts.length ? 1 : 0)))
  return `${cut.join('-')}-${sha256(parts.join('-')).slice(0, 8)}`
}

/** Each partner has a port of its own at the gateway to partners, so that a wall can open one partner and not all. */
export function partnerPort(name: string): number {
  return 20000 + (parseInt(sha256(name).slice(0, 6), 16) % 10000)
}

/** The same content gives the same ten letters, whatever the order of its keys. */
export function mark(value: unknown): string {
  return sha256(JSON.stringify(sorted(value))).slice(0, 10)
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  if (value === null || typeof value !== 'object') return value
  const pairs = Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
  return Object.fromEntries(pairs.map(([k, v]) => [k, sorted(v)]))
}
