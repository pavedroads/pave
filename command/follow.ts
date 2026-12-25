// Stays with an ask until it is over, and prints what happens as it happens.
import { End, ours, type Exit } from './ends.ts'
import { get, type Accepted } from './pave.ts'
import { sinceStart, title, took } from './say.ts'

/** The run record of an ask, as GET /v1/records/R-1077 gives it. */
export type RunRecord = {
  record: string
  ask: string
  app?: string
  team?: string
  state: 'open' | 'done' | 'refused' | 'taken-back' | 'failed' | 'gone-back'
  asked: { person: string, number?: string, at: string }
  reason?: string
  agreed?: { person: string, number?: string, at: string, note?: string }[]
  waitsFor?: string
  since?: string
  usually?: string
  page?: string
  incident?: string
  address?: string
  entries: { n: number, at: string, who: string, what: string, data?: any }[]
  [more: string]: any
}

const seconds = Number(process.env.PAVE_LOOK_EVERY ?? 2)
const patience = seconds * 1000 * 90                      // three minutes: longer than a new Pave or a new door needs to start
const endOf: Partial<Record<RunRecord['state'], Exit>> = { refused: 6, 'taken-back': 6, 'gone-back': 6, failed: 9 }

/** Everything that was written down along the way, such as the version and the address, in one place. */
export const facts = (record: RunRecord): RunRecord => ({ ...Object.assign({}, ...record.entries.map(entry => entry.data)), ...record })

type Entry = RunRecord['entries'][number]
/** `entry`: what the line is about, when Pave wrote it down. */
type Say = (line: string, entry?: Entry) => void
/** What Pave wrote about one step, as a line. */
export const step = (entry: Entry): string => entry.data?.says ?? (entry.data?.text ? `${entry.what}: ${entry.data.text}` : entry.what)

/** Prints each new step with its time, until the ask has ended. The ask goes on in Pave, so neither a short silence nor Ctrl+C ends it. */
export async function follow(accepted: Accepted, say: Say): Promise<RunRecord> {
  const leave = () => { console.error(`\n${accepted.record} goes on by itself. Look again: pave why ${accepted.record}`); process.exit(10) }
  process.once('SIGINT', leave)
  try { return await toItsEnd(accepted, say) } finally { process.off('SIGINT', leave) }
}

async function toItsEnd(accepted: Accepted, say: Say): Promise<RunRecord> {
  let shown = 0, waits = '', page = '', silent = 0
  for (;;) {
    let now: RunRecord
    try { now = await get<RunRecord>(`/v1/records/${accepted.record}`); silent = 0 } catch (error) {
      if (!(error instanceof End) || error.exit !== 9) throw error
      if (!silent) { silent = Date.now(); if (patience) say(`      Pave does not answer just now. ${accepted.record} goes on without us, and I go on asking`) }
      if (Date.now() - silent >= patience) throw ours(`Pave does not answer. ${accepted.record} goes on by itself, so do not ask again.`, `Come back to it later: pave why ${accepted.record}`)
      await new Promise(done => setTimeout(done, seconds * 1000))
      continue
    }
    const start = Date.parse(now.asked.at)
    // The last step is what the command says itself.
    for (const entry of now.entries.slice(shown).filter(e => e.what !== 'done')) say(`${sinceStart(Date.parse(entry.at) - start)} ${entry.what === 'asked' ? `accepted, run record ${now.record}` : step(entry)}`, entry)
    shown = now.entries.length
    if (now.state !== 'open') {
      const bad = endOf[now.state]
      if (bad) throw new End(bad, { message: `${title(now.ask)} ${now.record}: ${now.entries.at(-1) ? step(now.entries.at(-1)!) : now.state}`, page: now.page, incident: now.incident })
      return now
    }
    if (now.waitsFor && now.waitsFor !== waits) say(`      waiting for: ${waits = now.waitsFor}${!now.usually ? '' : /[.!?]$/.test(waits) ? ` Usually ${now.usually}.` : `, usually ${now.usually}`}`)
    if (now.yes && now.yes !== page) say(`      the yes is given here: ${page = now.yes}`)
    await new Promise(done => setTimeout(done, seconds * 1000))
  }
}

/** The answer when somebody does not wait: accepted, and how to look again. */
export function acceptedLines(said: Accepted, again: string): string[] {
  return [
    `Accepted. Run record ${said.record}`,
    ...(said.waitsFor ? [`Waiting for: ${said.waitsFor}`] : []),
    ...(said.usually ? [`Usually takes: ${said.usually}`] : []),
    ...(said.page ? [`Page: ${said.page}`] : []),
    `Look again: ${again}`,
  ]
}

export const lasted = (record: RunRecord) => took(Date.parse(record.entries.at(-1)?.at ?? record.asked.at) - Date.parse(record.asked.at))
