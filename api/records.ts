// Every ask gets a number and a record before anything happens. An entry in it is never changed: each one carries the digest of the one before.
import { createHash } from 'node:crypto'
import postgres from 'postgres'
import { called } from './rights.ts'
import { saysOf } from './says.ts'

export type Prefix = 'R' | 'P' | 'E' | 'INC'
export type RecordState = 'open' | 'done' | 'refused' | 'taken-back' | 'failed' | 'gone-back'
export type Entry = { n: number; at: string; who: string; what: string; data: Record<string, any>; before: string | null; digest: string }
export type Row = { record: string; ask: string; app: string | null; team: string | null; person: string; reason: string | null; state: RecordState; asked_at: Date; ended_at: Date | null }
export type Sql = postgres.Sql<{}>
export type Inside = postgres.TransactionSql<{}>
export type Plan = { name: string; input?: Record<string, any> }[]
export type Said = [who: string, what: string, data?: Record<string, any>]
export type NewAsk = {
  prefix?: Prefix; ask: string; app?: string; team?: string; person: string; reason?: string
  what: Record<string, any>                       // the ask itself: with the kind of ask it says whether two asks are the same
  caller: string; key: string                     // the caller's own key: the same key is done once
  request?: string; answer?: Record<string, any>  // what came in with the key, and what is said to it
  steps: Plan | ((record: string) => Plan)
  also?: (sql: Inside, record: string) => Promise<unknown>          // what has to lie ready before the first step, written with the ask or not at all
}

/** Somebody used a key twice for two different asks. */
export class OtherAsk extends Error {
  readonly status = 409
}

export function openDatabase(url: string): Sql {
  return postgres(url, { max: 10, idle_timeout: 60, connect_timeout: 10, onnotice: () => {}, types: {} })
}

/** JSON with sorted keys, so the same thing always gives the same text. */
export function sorted(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sorted).join(',')}]`
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${sorted(v)}`).join(',')}}`
}
export const digestOf = (value: unknown): string => `sha256:${createHash('sha256').update(sorted(value)).digest('hex')}`

export class Records {
  readonly sql: Sql
  /** What an entry calls whoever did it. Only `company-org` knows which names are real accounts, so Pave sets this. */
  named: (who: string) => string = called
  constructor(sql: Sql) { this.sql = sql }

  /** Writes an ask down with its number and its steps, or gives back the record of the same ask. `joined`: it was there already. */
  async begin(ask: NewAsk): Promise<{ record: string; joined: boolean }> {
    const digest = digestOf({ ask: ask.ask, app: ask.app, team: ask.team, what: ask.what })
    return this.sql.begin(async sql => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${`${ask.caller} ${ask.key}`}, 0)), pg_advisory_xact_lock(hashtextextended(${digest}, 1))`
      const [had] = await sql<{ record: string; ask_digest: string }[]>`select record, ask_digest from keys where caller = ${ask.caller} and key = ${ask.key}`
      if (had && had.ask_digest !== digest) throw new OtherAsk('This key was used for another ask. Take a new one')
      if (had) return { record: had.record, joined: true }
      const [open] = await sql<{ record: string }[]>`select r.record from keys k join records r using (record) where k.ask_digest = ${digest} and r.state = 'open' limit 1`
      const record = open?.record ?? await this.number(sql, ask.prefix ?? 'R')
      if (!open) {
        await sql`insert into records ${sql({ record, ask: ask.ask, app: ask.app ?? null, team: ask.team ?? null, person: ask.person, reason: ask.reason ?? null, asked_at: new Date(Date.now()) })}`
        await this.add(sql, record, ask.person, 'asked', { ...ask.what, ...(ask.reason ? { reason: ask.reason } : {}) })     // the entries say all that the top says, so nobody can change it unseen
        await this.plan(sql, record, typeof ask.steps === 'function' ? ask.steps(record) : ask.steps)
        await ask.also?.(sql, record)
      }
      await sql`insert into keys ${sql({ caller: ask.caller, key: ask.key, ask_digest: digest, record, request: ask.request ?? null, answer: ask.answer ? sql.json(JSON.parse(JSON.stringify(ask.answer))) : null })}`
      return { record, joined: open !== undefined }
    }) as Promise<{ record: string; joined: boolean }>
  }

  private async number(sql: Inside, prefix: Prefix): Promise<string> {
    const [{ n }] = await sql<{ n: string }[]>`select nextval(${`seq_${prefix.toLowerCase()}`}::regclass) as n`
    return `${prefix}-${n}`
  }

  private async plan(sql: Inside, record: string, steps: Plan, after = 0): Promise<void> {
    if (steps.length > 0) await sql`insert into steps ${sql(steps.map(({ name, input = {} }, i) => ({ record, n: after + i + 1, name, input: sql.json(input), not_before: new Date(Date.now()) })))}`
  }

  private async add(sql: Inside, record: string, who: string, what: string, given: Record<string, any> = {}): Promise<Entry> {
    const says = saysOf(what, given, who, this.named), data = says === undefined ? given : { ...given, says }
    await sql`select 1 from records where record = ${record} for update`
    const [last] = await sql<{ n: number; digest: string }[]>`select n, digest from entries where record = ${record} order by n desc limit 1`
    const entry = { n: (last?.n ?? 0) + 1, at: new Date(Date.now()).toISOString(), who, what, data: JSON.parse(JSON.stringify(data)), before: last?.digest ?? null }
    const digest = digestOf(entry)
    await sql`insert into entries ${sql({ record, ...entry, data: sql.json(entry.data), digest })}`
    return { ...entry, digest }
  }

  say(record: string, who: string, what: string, data?: Record<string, any>): Promise<Entry> {
    return this.sql.begin(sql => this.add(sql, record, who, what, data)) as Promise<Entry>
  }

  /** The same, unless this person said it here before. The look and the line are one piece of work: two calls at the same moment would both find nothing, and both write. */
  once(record: string, who: string, what: string, data?: Record<string, any>): Promise<void> {
    return this.sql.begin(async sql => {
      await sql`select 1 from records where record = ${record} for update`
      const [had] = await sql`select 1 from entries where record = ${record} and who = ${who} and what = ${what} limit 1`
      if (!had) await this.add(sql, record, who, what, data)
    }) as Promise<void>
  }

  /** What a step said and how far it came go down together, or neither does. So a step that was cut off says nothing twice. */
  together(record: string, said: Said[], change: (sql: Inside) => Promise<unknown>): Promise<void> {
    return this.sql.begin(async sql => { for (const [who, what, data] of said) await this.add(sql, record, who, what, data); await change(sql) }) as Promise<void>
  }

  /** The record has its end. What was still to do is left. */
  async end(record: string, state: Exclude<RecordState, 'open'>, who: string, data?: Record<string, any>, said: Said[] = []): Promise<boolean> {
    return this.sql.begin(async sql => {
      const changed = await sql`update records set state = ${state}, ended_at = ${new Date(Date.now())} where record = ${record} and state = 'open'`
      if (changed.count === 0) return false
      await sql`update steps set state = 'failed' where record = ${record} and state in ('waiting', 'running')`
      await sql`update letters set sealed = null where record = ${record}`                       // no sealed text of an ask that ended
      for (const [who, what, data] of said) await this.add(sql, record, who, what, data)
      await this.add(sql, record, who, state, data)
      return true
    }) as Promise<boolean>
  }

  /** What was asked with this key before, or what was first said about this record. */
  async known(by: { caller: string; key: string } | { record: string }): Promise<{ record: string; request: string | null; answer: Record<string, any> | null } | undefined> {
    const { sql } = this, rows = 'record' in by ? await sql<any[]>`select record, request, answer from keys where record = ${by.record} and answer is not null limit 1` : await sql<any[]>`select record, request, answer from keys where caller = ${by.caller} and key = ${by.key}`
    return rows[0]
  }

  /** More to do, after what was planned first. */
  more(record: string, steps: Plan): Promise<void> {
    return this.sql.begin(async sql => {
      await sql`select 1 from records where record = ${record} for update`
      const [{ last }] = await sql<{ last: number }[]>`select coalesce(max(n), 0) as last from steps where record = ${record}`
      await this.plan(sql, record, steps, last)
    }) as Promise<void>
  }

  async row(record: string): Promise<Row | undefined> { return (await this.sql<Row[]>`select * from records where record = ${record}`)[0] }

  async entries(record: string): Promise<Entry[]> {
    const rows = await this.sql<(Omit<Entry, 'at'> & { at: Date; record: string })[]>`select n, at, who, what, data, before, digest from entries where record = ${record} order by n`
    return rows.map(row => ({ ...row, at: row.at.toISOString() }))
  }

  /** The record as everybody reads it. */
  async read(record: string): Promise<Record<string, any> | undefined> {
    const row = await this.row(record)
    if (!row) return undefined
    const entries = await this.entries(record), named = (what: string) => entries.filter(e => e.what === what).map(e => ({ person: e.who, at: e.at, ...(e.data.note ? { note: e.data.note } : {}) }))
    const people = (key: 'wrote' | 'read') => [...new Map(entries.flatMap(e => (Array.isArray(e.data[key]) ? e.data[key] as (string | { person: string })[] : [])).map(one => (typeof one === 'string' ? { person: one } : one)).map(one => [one.person, one])).values()]
    return {
      apiVersion: 'pavedroads.dev/v1', kind: 'RunRecord', record, ask: row.ask, ...(row.app ? { app: row.app } : {}), ...(row.team ? { team: row.team } : {}), state: row.state,
      asked: { person: row.person, at: row.asked_at.toISOString() }, wrote: people('wrote'), read: people('read'), agreed: named('agreed'), ...(row.reason ? { reason: row.reason } : {}),
      ...(row.ended_at ? { ended: row.ended_at.toISOString() } : {}), entries,
    }
  }
}

/** Which entry does not fit any more, or undefined when every one is as it was written. */
export function broken(entries: Entry[]): number | undefined {
  let before: string | null = null
  for (const [i, { digest, ...entry }] of entries.entries()) {
    if (entry.n !== i + 1 || entry.before !== before || digestOf(entry) !== digest) return i + 1
    before = digest
  }
  return undefined
}
