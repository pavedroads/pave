// Does what is still to do, one step after the other for each record. A step looks first whether its work is there already, then does it.
// So it can stop anywhere, and after a restart it goes on without doing anything twice.
import { askedBy } from './github.ts'
import type { Records, Row, Said, Sql } from './records.ts'

export type Job = {
  record: string; row: Row; n: number; name: string; input: any; tries: number
  results: Record<string, any>                                     // what the earlier steps of this record gave, by name
  kept: any                                                        // what this step kept when it waited last
  say: (...said: Said) => void                                     // a line in the record, written together with how far this step came
}
/** `wait`: look again after so many seconds. That is no mistake: something takes its time. `keep` comes back as `job.kept`. */
export type Turn = { done: any } | { wait: number; for: string; keep?: any }
export type Handler = (job: Job) => Promise<Turn>

/** This ask ends here. The words are for the person who asked. */
export class End extends Error {
  readonly state: 'done' | 'refused' | 'taken-back' | 'failed' | 'gone-back'
  readonly data: Record<string, any>
  readonly who: string
  constructor(state: End['state'], message: string, data: Record<string, any> = {}, who = 'pave') { super(message); this.state = state; this.data = data; this.who = who }
}

const AGAIN = [5, 30, 120, 300]                 // seconds until the next try
const GIVE_UP = 24 * 3600                       // a mistake of ours that lasts so long ends the ask
type Waiting = { record: string; n: number; name: string; input: any; result: any; tries: number; first: Date }

export class Steps {
  readonly records: Records
  readonly handlers: Record<string, Handler>
  readonly busy = new Map<string, Promise<void>>()
  readonly log: (line: object) => void
  readonly pace: number                          // 1, and less in tests, where nobody waits for minutes
  stopped = false
  constructor(records: Records, handlers: Record<string, Handler>, log: (line: object) => void = () => {}, pace = 1) { this.records = records; this.handlers = handlers; this.log = log; this.pace = pace }

  /** One look at everything that is due. A record that is worked on already is left alone. When every step is done and only the end is missing, it gets its end. */
  async look(): Promise<void> {
    if (this.stopped) return
    const due = await this.records.sql<{ record: string }[]>`
      select r.record from records r left join lateral (select not_before from steps s where s.record = r.record and s.state <> 'done' order by n limit 1) s on true
      where r.state = 'open' and (s.not_before is null or s.not_before <= ${new Date(Date.now())}) order by s.not_before nulls first limit 40`
    for (const { record } of due) void this.go(record)
  }

  /** Works on one record until it has to wait or has its end. `now`: also when its time has not come. */
  go(record: string, now = false): Promise<void> {
    const had = this.busy.get(record)
    if (had) return now ? had.then(() => this.go(record, true)) : had
    const work = this.work(record, now).catch(error => this.log({ level: 'error', record, text: String(error?.stack ?? error) })).finally(() => { this.busy.delete(record) })
    this.busy.set(record, work)
    return work
  }

  private async work(record: string, now: boolean): Promise<void> {
    while (!this.stopped) {
      const row = await this.records.row(record)
      if (row?.state !== 'open') return
      const all = await this.records.sql<(Waiting & { state: string; not_before: Date })[]>`select * from steps where record = ${record} order by n`
      const next = all.find(step => step.state !== 'done')
      if (!next) { await this.records.end(record, 'done', 'pave'); return }
      if (next.not_before.getTime() > Date.now() && !now) return
      if (!await this.step(row, next, Object.fromEntries(all.filter(s => s.state === 'done').map(s => [s.name, s.result])))) return
      now = false
    }
  }

  private async step(row: Row, step: Waiting, results: Record<string, any>): Promise<boolean> {
    const { sql } = this.records, { record, n, name } = step, said: Said[] = [], at = (seconds: number) => new Date(Date.now() + seconds * 1000 * this.pace)
    await sql`update steps set state = 'running' where record = ${record} and n = ${n}`
    try {
      const handler = this.handlers[name]
      if (!handler) throw new Error(`nobody knows the step ${name}`)
      const turn = await askedBy(`step ${name}`, () => handler({ record, row, n, name, input: step.input, tries: step.tries, results, kept: step.result?.keep, say: (...line) => { said.push(line) } }))
      if (this.stopped) return false
      if ('done' in turn) { await this.records.together(record, said, sql => sql`update steps set state = 'done', result = ${sql.json(turn.done ?? {})}, tries = 0 where record = ${record} and n = ${n}`); return true }
      await this.wait(step, at(turn.wait), { for: turn.for, keep: turn.keep }, 0, said)
      return false
    } catch (error: any) {
      if (this.stopped) return false
      if (error instanceof End) { await this.records.end(record, error.state, error.who, { text: error.message, ...error.data }, said); return false }
      const silent = error?.status === 503, tries = step.tries + 1, since = step.result?.failing ?? new Date(Date.now()).toISOString()
      const why = silent ? error.message : 'Something of ours does not work. It is not you'
      this.log({ level: silent ? 'warn' : 'error', record, step: name, tries, text: String(silent ? error.message : error?.stack ?? error) })
      if (!silent && Date.now() - Date.parse(since) > GIVE_UP) { await this.records.end(record, 'failed', 'pave', { step: name, text: why }); return false }
      await this.wait(step, at(AGAIN[Math.min(tries, AGAIN.length) - 1]!), { for: why, keep: step.result?.keep, failing: since }, tries, tries === AGAIN.length ? [['pave', 'waits', { step: name, for: whoIsSilent(why) }]] : [])
      return false
    }
  }

  private async wait(step: Waiting, until: Date, about: { for: string; keep?: any; failing?: string }, tries: number, said: Said[]): Promise<void> {
    // A source that is silent for a while only interrupts a wait. When it answers again, the wait goes on from its first minute.
    const had = step.result ?? {}, before = about.failing ? had.failing ? had.before : had.for && { for: had.for, since: had.since } : undefined
    const since = [had, ...(had.failing ? [had.before ?? {}] : [])].find(one => one.for === about.for)?.since ?? new Date(Date.now()).toISOString()
    await this.records.together(step.record, said, sql => sql`update steps set state = 'waiting', not_before = ${until}, tries = ${tries}, result = ${sql.json(JSON.parse(JSON.stringify({ ...about, since, before })))} where record = ${step.record} and n = ${step.n}`)
  }

  /** What an open record waits for, and since when. While something is silent, `says` is the whole sentence about it. */
  async waitsFor(record: string): Promise<{ step: string; for: string; since?: string; failing?: true; says?: string } | undefined> {
    const [next] = await this.records.sql<{ name: string; result: any }[]>`select name, result from steps where record = ${record} and state in ('waiting', 'running') order by n limit 1`
    const { for: what, since, failing } = next?.result ?? {}
    return next && { step: next.name, for: (failing ? whoIsSilent(what) : what) || 'its next step, which begins in a few seconds', ...(since ? { since } : {}), ...(failing ? { failing: true as const, says: what } : {}) }
  }

  /** Lets what is under way come to its end, and begins nothing new. */
  async stop(): Promise<void> { this.stopped = true; await Promise.allSettled(this.busy.values()) }
}

/** "GitHub does not answer" is a sentence. After "Waits for" stands a thing: "GitHub, which does not answer". */
export function whoIsSilent(says: string): string {
  const [, who, does] = /^(.+?) ((?:does not|asks us|gives|says|answers|has) .+)$/s.exec(says) ?? []
  return who ? `${who.replace(/^(The|Our|Something) /, word => word.toLowerCase())}, which ${does!.replace(/^asks us to wait until /, 'answers us again at ')}` : says
}

/** Only one Pave works at a time, also while a new one starts beside the old one. `mine` is false while another one works. */
export type Lock = { mine: boolean; alive: () => Promise<void>; release: () => Promise<void> }
export async function onlyOne(sql: Sql): Promise<Lock> {
  const held = await sql.reserve(), [row] = await held<{ mine: boolean }[]>`select pg_try_advisory_lock(5047) as mine`
  if (!row?.mine) { held.release(); return { mine: false, alive: async () => {}, release: async () => {} } }
  return {
    mine: true, release: async () => { await held`select pg_advisory_unlock(5047)`; held.release() },
    // The lock lives as long as this one connection. When that is gone, somebody else may work, so we have to begin anew.
    alive: async () => {
      const [still] = await held<{ still: boolean }[]>`select exists (select 1 from pg_locks where locktype = 'advisory' and objid = 5047 and pid = pg_backend_pid()) as still`
      if (!still?.still) { console.error('The lock is gone'); process.exit(1) }
    },
  }
}
