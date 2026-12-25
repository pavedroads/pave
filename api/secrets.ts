// A secret passes through here sealed: only the letterbox in its cluster can open it. For production another person says yes to exactly this seal.
import { createHash } from 'node:crypto'
import { aYes, halted } from './halt.ts'
import { No, wrong } from './no.ts'
import type { Pave } from './pave.ts'
import type { AppFile } from './cell.ts'
import { list } from './rights.ts'
import { End, type Handler } from './steps.ts'
import { meant } from './words.ts'

export type Secret = { component: string; name: string; environment: string; sealed: string }
export const sealOf = (sealed: string): string => `sha256:${createHash('sha256').update(sealed).digest('hex')}`
/** The first 16 letters of the seal, which both people compare. `pave-approval` shows the same ones. */
export const numberOf = (seal: string): string => seal.slice(7, 23)

/** Every secret that app.yaml lists, with its components. */
export const listed = (file: AppFile): { component: string; name: string }[] => Object.entries(file.components).flatMap(([component, part]) => (part.secrets ?? []).map(name => ({ component, name })))

/** `plan`: nothing is sealed yet, because nobody typed a value yet. */
export function readSecret(app: string, file: AppFile, body: any, plan = false): Secret {
  const { component, name, environment, sealed } = body ?? {}, all = listed(file)
  if ('value' in (body ?? {})) throw wrong('Never send the value. The command seals it on your laptop: pave secret set', '/no/looks-like-a-secret/')
  if (!all.some(one => one.name === name)) {
    const close = meant(String(name), all.map(one => one.name))
    throw wrong(`${app} has no secret called ${name}.${close ? ` Did you mean ${close}?` : all.length ? ` It has ${list([...new Set(all.map(one => one.name))])}` : ' Its app.yaml lists none'}`, '/no/not-found/', close ? { hint: close } : {})
  }
  const parts = all.filter(one => one.name === name).map(one => one.component)
  if (!parts.includes(component)) throw wrong(`${name} belongs to ${list(parts)}, not to ${component}`, '/no/not-found/')
  if (!['development', 'staging', 'production'].includes(environment)) throw wrong('Say where: development, staging or production')
  if (plan && sealed === undefined) return { component, name, environment, sealed: '' }
  // 32 bytes of a fresh public key, 12 to begin with, 16 to check it, and at least one letter between them.
  if (typeof sealed !== 'string' || !/^[A-Za-z0-9_-]{82,90000}$/.test(sealed)) throw wrong('This is not a sealed value. Update the command, then try again: pave secret set')
  return { component, name, environment, sealed }
}

export function secretSteps(pave: Pave): Record<string, Handler> {
  const { sql } = pave.records
  /** Lies in the box until the letterbox of its cluster took it. */
  const letter: Handler = async job => {
    const no = await halted(pave, job.record)
    if (no) throw no
    const [row] = await sql<{ taken_at: Date | null; permit: unknown }[]>`select taken_at, permit from letters where record = ${job.record}`
    if (!row) throw new End('failed', 'The sealed value is gone. Set it again')
    if (row.taken_at) return { done: {} }
    if (job.input.environment === 'production' && !row.permit) {
      const { permit } = job.results.yes
      if (!permit) throw new End('failed', 'The yes came without a permit, and production takes nothing without one')
      await sql`update letters set permit = ${sql.json(permit)} where record = ${job.record}`
    }
    return { wait: 30, for: `the letterbox in ${job.input.environment}` }
  }
  return { yes: aYes(pave), letter }
}

export type Letter = { record: string; app: string; component: string; name: string; sealed: string; permit?: unknown }
/** What waits for the letterbox of this environment. A production secret shows up only with its permit. */
export async function letters(pave: Pave, environment: string): Promise<Letter[]> {
  const rows = await pave.records.sql<(Letter & { permit: unknown })[]>`
    select l.record, l.app, l.component, l.name, l.sealed, l.permit from letters l join records r using (record)
    where l.environment = ${environment} and l.taken_at is null and l.sealed is not null and r.state = 'open' and (${environment} <> 'production' or l.permit is not null) order by r.asked_at limit 50`
  return rows.map(({ permit, ...row }) => ({ ...row, ...(permit ? { permit } : {}) }))
}
/** The letterbox took it, or refused it. The sealed text goes in both cases. */
export async function answerLetter(pave: Pave, record: string, environment: string, body: any): Promise<void> {
  const who = `letterbox-${environment}`, [row] = await pave.records.sql<{ name: string; taken_at: Date | null }[]>`select name, taken_at from letters where record = ${record} and environment = ${environment}`
  if (!row) throw new No(404, 'There is no such letter', '/no/not-found/')
  if (row.taken_at) return
  // Each answer goes down whole or not at all. A no that was cut off must never look like a yes.
  if (body?.done !== true) return void await pave.records.end(record, 'refused', who, { text: String(body?.refused ?? 'The letterbox refused it').slice(0, 300) })
  await pave.records.together(record, [[who, 'taken', { environment, name: row.name }]], sql => sql`update letters set sealed = null, taken_at = ${new Date(Date.now())} where record = ${record}`)
  void pave.steps.go(record, true)
}

/** Names, where they are set, and since when. Never a value. */
export async function secretsOf(pave: Pave, app: string, file: AppFile): Promise<{ component: string; name: string; places: Record<string, string> }[]> {
  const rows = await pave.records.sql<{ component: string; name: string; environment: string; taken_at: Date }[]>`
    select l.component, l.name, l.environment, max(l.taken_at) as taken_at from letters l join records r using (record) where l.app = ${app} and l.taken_at is not null and r.state = 'done' group by 1, 2, 3`
  return listed(file).map(one => ({ ...one, places: Object.fromEntries(rows.filter(row => row.component === one.component && row.name === one.name).map(row => [row.environment, row.taken_at.toISOString()])) }))
}
