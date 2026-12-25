// A look inside a running app, for an hour at most. Pave writes down who asked, who agreed and each word that is typed, before it goes anywhere.
// Pave can start nothing in a cluster. The door for looks there (`look-door/` in `clusters`) fetches the look, checks the permit itself, and starts the tool.
import { callFor, wrongWithAsk } from '@pavedroads/specs/api'
import { begin, mine, teamOf } from './calls.ts'
import { sentence } from './forms.ts'
import { halted, somebodyElse } from './halt.ts'
import { limit, No, notThere, notYou, ours, wrong } from './no.ts'
import { target } from './orders.ts'
import type { Pave } from './pave.ts'
import { called, firstName } from './rights.ts'
import type { Answer, Call } from './server.ts'
import { End, type Handler } from './steps.ts'
import { tooPrivate } from './words.ts'

type Row = { record: string; app: string; environment: string; component: string; minutes: number; person: string; state: string; permit: object | null; until: Date | null; over: string | null }
/** Which places a door for looks may open: only those of its own cluster. */
const PLACES: Record<string, string[]> = { nonprod: ['development', 'staging'], production: ['production'] }
const MOST_WORDS = 500, SILENT = 3 * 60_000, LATE = 90_000
/** The tool shows no password and has no way into the database, so nobody has learned one. The record says that it stays. */
const STAYS = 'The tool shows no password and has no way into the database, so its password stays as it is'
const OVER: Record<string, string> = { time: 'its time has come', end: 'it was ended', gone: 'the copy of the app that it looked into has stopped', silence: 'the cluster heard nothing from Pave for a minute, and what can\'t be written down doesn\'t happen' }
/** London time, as on every page and in the command. */
const clock = (at: Date): string => at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

const rowOf = async (pave: Pave, record: string): Promise<Row | undefined> => (await pave.records.sql<Row[]>`select l.*, r.person, r.state from looks l join records r using (record) where l.record = ${record}`)[0]

export async function access(call: Call): Promise<Answer> {
  const { pave, org, who, body } = call, app = String(body.app ?? ''), team = teamOf(org, app), environment = String(body.environment ?? 'production'), live = environment === 'production'
  mine(call, team, `A look inside ${app}`, { onCall: true })
  const reason = sentence(body.reason, 'why, such as INC-209'), { stand } = await target(pave, app, environment, body.component), parts = Object.entries(stand.wish.release.parts).filter(([, part]) => part.kind !== 'job').map(([name]) => name)
  const component = body.component === undefined ? ['api', 'web'].find(name => parts.includes(name)) ?? parts[0] : String(body.component)
  if (!component || !parts.includes(component)) throw wrong(`${app}/${component ?? ''} runs only at its times, so there is nothing to look into. Its lines: pave app logs ${app}`)
  // The permit comes from the approval machine, in every environment. While it is silent nobody can agree, and going back needs nobody.
  // A Pave that has just started has heard nobody yet. Three minutes count from its start.
  const heard = pave.good.get('approval') ?? pave.began
  if (Date.now() - heard > SILENT) throw ours(`The approval machine does not answer. Platform is on it. Going back still works: pave release rollback ${app}`)
  // One look at a time in one place. Whoever asks again gets into the look they have.
  const [open] = await pave.records.sql<Row[]>`select l.*, r.person, r.state from looks l join records r using (record) where l.app = ${app} and l.environment = ${environment} and r.state = 'open'`
  if (open && open.person !== who.name) throw new No(409, `${called(open.person)} ${open.until ? `looks into ${app} in ${environment} until ${clock(open.until)}` : `has asked to look into ${app} in ${environment} already`}. One look at a time`, '/no/already-under-way/', { owner: called(open.person), record: open.record })
  const what = open ? { environment, component: open.component, minutes: open.minutes } : { environment, component, minutes: Number(body.minutes ?? 60) }, { minutes } = what
  const waits = live ? somebodyElse(org, team, who.name) : 'the permit of the approval machine'
  return begin(call, {
    ask: 'access', app, team, reason, what, yes: live, usually: live ? 'as long as the yes takes' : 'half a minute', done: 'your ask is written down', notYet: 'the look',
    steps: [{ name: 'yes', input: { kind: 'look', environment, minutes, waits, text: `${called(who.name)} asks to look into ${app} in ${environment} for ${minutes} minutes: ${reason}` } }, { name: 'look-inside', input: { environment } }],
    would: [`a tool beside ${app} in ${environment} for ${minutes} minutes`, 'every word goes into the record', live ? `needs ${waits}` : 'needs nobody else', STAYS],
    also: (sql, record) => sql`insert into looks ${sql({ record, app, environment, component: what.component, minutes })}`,
  })
}

/** After the yes the look lies ready for the door of its cluster. It is over when the door says so, or a moment after its time. */
export function lookSteps(pave: Pave): Record<string, Handler> {
  const look: Handler = async job => {
    const no = await halted(pave, job.record), row = await rowOf(pave, job.record), { environment } = job.input
    if (no) throw no
    if (!row) throw new End('failed', 'This look is gone. Ask once more')
    if (!row.permit) {
      const { permit } = job.results.yes ?? {}
      if (!permit) throw new End('failed', 'The yes came without a permit, and no cluster opens anything without one')
      await pave.records.sql`update looks set permit = ${pave.records.sql.json(permit)} where record = ${job.record}`
    }
    const says = (why: string) => `The look is over: ${why}. ${STAYS}`
    if (row.over) { job.say('look-door', 'closed', { says: says(OVER[row.over] ?? 'it was ended') }); await forget(pave, job.record); return { done: { over: row.over } } }
    if (row.until && Date.now() > row.until.getTime() + LATE) { job.say('pave', 'closed', { says: says(OVER.time!) }); await forget(pave, job.record); return { done: { over: 'time' } } }
    const since = job.kept?.since ?? Date.now()
    if (!row.until && Date.now() - since > SILENT) throw new End('failed', `The door for looks in ${environment} does not answer, so there was no look. Platform sees it. Ask once more in a few minutes`)
    return row.until ? { wait: 30, for: `the end of the look at ${clock(row.until)}`, keep: { since } } : { wait: 10, for: `the tool beside ${row.app} in ${environment}`, keep: { since } }
  }
  return { 'look-inside': look }
}
/** What somebody saw is gone with the look. The words stand in the record. */
const forget = async (pave: Pave, record: string): Promise<void> => { await pave.records.sql`delete from look_words where record = ${record}` }

/** Only the person who asked sees a look. Everybody of the team reads its record. */
async function own({ pave, who, params }: Call): Promise<Row> {
  const row = await rowOf(pave, params[0]!)
  if (!row) throw notThere(`There is no look ${params[0]}`)
  if (row.person !== who.name) throw notYou(`${firstName(row.person)} asked for this look, and only ${firstName(row.person)} sees it. You can ask for one of your own`, { owner: row.person })
  return row
}
const isOver = (row: Row): boolean => row.state !== 'open' || !!row.over || (!!row.until && Date.now() >= row.until.getTime())

export async function look(call: Call): Promise<Answer> {
  const { pave } = call, row = await own(call), { record, app, environment, component, until } = row, over = isOver(row)
  const words = await pave.records.sql<{ number: number; word: string; lines: string[] | null }[]>`select n as number, word, lines from look_words where record = ${record} order by n`
  const waits = over || until ? undefined : (await pave.steps.waitsFor(record))?.for, last = over ? (await pave.records.entries(record)).at(-1)?.data : undefined
  return { body: {
    record, app, environment, component, state: over ? 'over' : until ? 'open' : 'waits', ...(until ? { until: until.toISOString() } : {}), ...(waits ? { waitsFor: waits } : {}),
    ...(over ? { says: String(row.state !== 'open' && (last?.text ?? last?.says) || `The look is over: ${OVER[row.over ?? 'time']}`) } : {}), words: words.map(({ lines, ...one }) => ({ ...one, ...(lines ? { lines } : {}) })),
  } }
}

/** The word goes into the record and into the queue together, or into neither. The same key again is the same word. */
export async function word(call: Call): Promise<Answer> {
  const { pave, who, body, key } = call, row = await own(call), { record, app, environment } = row
  if (isOver(row)) throw new No(409, `The look is over. Ask once more: pave access request ${app} --env ${environment}`, '/no/already-under-way/')
  if (!row.until) throw new No(409, `The look is not open yet. It waits for ${(await pave.steps.waitsFor(record))?.for ?? 'the tool'}`, '/no/already-under-way/')
  const had = async () => (await pave.records.sql<{ n: number }[]>`select n from look_words where record = ${record} and key = ${key}`)[0]?.n
  let number = await had()
  if (number === undefined) {
    if ((await pave.records.sql<{ many: number }[]>`select count(*)::int as many from look_words where record = ${record}`)[0]!.many >= MOST_WORDS) throw limit(`${MOST_WORDS} words are enough for one look`, '/no/already-under-way/')
    try {
      await pave.records.together(record, [[who.name, 'typed', { word: body.word, says: `typed ${body.word}` }]], async sql => {
        const [{ n }] = await sql<{ n: number }[]>`select coalesce(max(n), 0) + 1 as n from look_words where record = ${record}`
        await sql`insert into look_words ${sql({ record, n, word: body.word, key })}`
        await sql`update look_words set lines = null where record = ${record} and n < ${n}`           // whoever asks for more has read what came before
        number = n
      })
    } catch (error: any) { if (error?.code !== '23505' || (number = await had()) === undefined) throw error }
  }
  return { body: { record, number } }
}

/** The door comes with its own account in its own cluster, and sees only the looks of that cluster. */
const places = (caller: any): string[] => {
  if (caller.namespace !== 'look-door' || caller.name !== 'look-door' || !PLACES[caller.cluster]) throw notYou('Only the door for looks in its own cluster asks for looks')
  return PLACES[caller.cluster]!
}

export async function looks({ pave }: Call, caller: any): Promise<Answer> {
  const all = await pave.records.sql<(Row & { words: { number: number; word: string }[] })[]>`
    select l.record, l.app, l.environment, l.component, r.person, l.permit, coalesce((select json_agg(json_build_object('number', w.n, 'word', w.word) order by w.n) from look_words w where w.record = l.record and w.answered_at is null), '[]') as words
    from looks l join records r using (record) where r.state = 'open' and l.permit is not null and l.over is null and l.environment in ${pave.records.sql(places(caller))} order by r.asked_at limit 50`
  return { body: all }
}

export async function answerLook({ pave, body, params }: Call, caller: any): Promise<Answer> {
  const own = places(caller), record = params[0]!, row = await rowOf(pave, record), { sql } = pave.records
  if (!row || !own.includes(row.environment)) throw notThere(`There is no look ${record} here`)
  const [bad] = wrongWithAsk(callFor('POST', `/v1/looks/${record}`)!.call, body)
  if (bad) throw wrong(bad)
  if (row.state !== 'open' || row.over) throw notThere(`${record} is over`)
  if (body.open && !row.until) {
    const until = new Date(Math.min(Date.parse(body.until), Date.now() + row.minutes * 60_000 + 60_000))
    await pave.records.together(record, [['look-door', 'opened', { says: `${called(row.person)} looks into ${row.app}/${row.component} in ${row.environment} until ${clock(until)}`, until: until.toISOString() }]], sql => sql`update looks set until = ${until} where record = ${record}`)
  }
  if (body.refused) await pave.records.end(record, 'refused', 'look-door', { text: body.refused })
  // A second look at each line. The tool hides secrets, and what still looks like one goes no further than here.
  if (body.number) await sql`update look_words set lines = ${sql.json(body.lines.map((line: string) => tooPrivate(line) ? '(hidden: it looks like something private)' : line))}, answered_at = ${new Date(Date.now())} where record = ${record} and n = ${body.number} and answered_at is null`
  if (body.over) await sql`update looks set over = ${body.over} where record = ${record}`
  if (body.refused) await forget(pave, record)
  else if (!body.number) void pave.steps.go(record, true)
  return { body: { record, state: (await pave.records.row(record))!.state } }
}
