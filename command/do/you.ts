// The commands about yourself.
import { isApp, ownName } from '../../api/apps.ts'
import type { Input, Output } from '../commands.ts'
import { yours } from '../ends.ts'
import { step, type RunRecord } from '../follow.ts'
import { get } from '../pave.ts'
import { bold, clock, columns, day, dim, list, person, pounds, sinceStart, title } from '../say.ts'
import { remember } from '../seen.ts'
import * as signIn from '../sign-in.ts'

type Me = { account: string, name: string, teams: { team: string, role: string }[], onCall?: boolean, guest?: boolean, until?: string }

const inTeams = (teams: { team: string, role: string }[]) => list(teams.map(t => `${t.role} in ${t.team}`)) || 'in no team'
const teamsOf = (groups: string[]) => Object.entries(signIn.rolesOf(groups)).map(([team, role]) => ({ team, role }))
const until = (at: number) => `until ${clock(at)}${day(at) === 'today' ? '' : ' tomorrow'}`

export async function login({ flags, json, say }: Input): Promise<Output> {
  // A person has to see the address and the code, also when a script reads the answer.
  const me = await signIn.login({ github: 'github' in flags, ...('code' in flags ? { code: true } : {}), say: json ? line => console.error(line) : say })
  const teams = teamsOf(me.groups)
  return { body: { account: me.account, name: me.name, teams, until: new Date(me.until).toISOString() }, lines: [`Signed in as ${me.name}, ${inTeams(teams)}, ${until(me.until)}`] }
}

export async function logout(): Promise<Output> {
  await signIn.logout()
  return { body: { signedIn: false }, lines: ['Signed out on this computer. A sign-in on another one stays until it ends there.'] }
}

export async function whoami(): Promise<Output> {
  const me = await get<Me>('/v1/me')
  const ends = signIn.signedIn()?.until
  return {
    body: me,
    lines: [
      `${me.name}, ${me.guest ? 'a guest' : inTeams(me.teams)}${ends ? `, ${until(ends)}` : ''}`,
      ...(me.onCall ? ['You are on call this week.'] : []),
      ...(!me.guest && !me.teams.length ? ['A team lead adds you with: pave team add ' + me.account] : []),
    ],
  }
}

type Waiting = { waits: { record: string, what: string, app?: string, since?: string, page?: string }[] }
export async function todo(): Promise<Output> {
  const { waits } = await get<Waiting>('/v1/waiting')
  remember('records', waits.map(w => w.record))
  if (!waits.length) return { body: { waits }, lines: ['Nothing waits for you.'] }
  return {
    body: { waits },
    lines: [...columns(waits.map(w => [w.record, w.what, w.since ? dim(`since ${clock(w.since)} ${day(w.since)}`) : ''])), '', `Read one and decide: pave approve ${waits[0].record}`],
  }
}

type Reason = {
  name: string, what: string, why: string, since?: string
  asked: { by: string, at: string, with?: string }, agreed?: { by: string, change?: string }
  live?: { version: string, asked: string, agreed?: string }, rules?: { passed: number, exceptions: number }
  cost?: number, team?: string, backup?: { every: string, tested?: string }, used?: string, records: string[]
}
export async function why({ args: { thing }, flags }: Input): Promise<Output> {
  if (!thing) throw yours('About what?', 'Type an app, a part of it or a run record. For example: pave why refunds/db')
  if (/^(R|P|E|INC)-\d+$/i.test(thing)) return record(thing.toUpperCase())
  const place = flags.env ? `&environment=${flags.env}` : ''
  const said = await get<{ parts: Reason[] }>(`/v1/records?about=${encodeURIComponent(ownName(thing))}${place}`)
  return { body: said, lines: said.parts.flatMap((part, k) => [...(k ? [''] : []), ...reason(part, said.parts.length > 1)]) }
}

/** One run record, from the ask to its end. */
async function record(number: string): Promise<Output> {
  const it = await get<RunRecord>(`/v1/records/${number}`), start = Date.parse(it.asked.at)
  // What begins with a version is a sentence already: "v1.1.0 gets 10 of 100 calls".
  // What a program saw and strangers may not read, line by line. Pave gives this record only to those who may.
  const saw = it.entries.find(entry => entry.what === 'asked')?.data?.details as string[] | undefined
  const ends = { open: /^v\d/.test(it.waitsFor ?? '') ? it.waitsFor : `waits for ${it.waitsFor ?? 'its next step'}`, done: 'done', refused: 'refused', 'taken-back': 'taken back', failed: 'failed', 'gone-back': 'went back' }
  return {
    body: it,
    lines: [
      `${title(it.ask)} ${number}${it.app ? `, ${it.app}` : ''}: ${ends[it.state]}`, '',
      ...columns([
        ...(it.reason ? [['Why', it.reason]] : []),
        ['Asked', `${person(it.asked)}, ${day(it.asked.at)} ${clock(it.asked.at)}`],
        ...(it.agreed ?? []).map(yes => ['Agreed', `${person(yes)}, ${day(yes.at)} ${clock(yes.at)}${yes.note ? `, ${yes.note}` : ''}`]),
      ]), '',
      ...(saw?.length ? [...saw, ''] : []),
      ...it.entries.filter(entry => entry.what !== 'asked').map(entry => `${sinceStart(Date.parse(entry.at) - start)} ${step(entry)}`),
    ],
  }
}

/** With several parts below each other, each one begins with its name. One of our own repositories never goes live, and nothing here says why it exists: its run records are the answer. */
function reason(r: Reason, named: boolean): string[] {
  const rows: string[][] = [
    ...(r.why ? [['Why', r.why]] : []),
    ['Asked', `${r.asked.by}, ${day(r.asked.at)}${r.asked.with ? `, with ${r.asked.with}` : ''}`],
    ...(r.agreed ? [['Agreed', [r.agreed.by, r.agreed.change].filter(Boolean).join(', ')]] : []),
    ...(r.live ? [['Live', `${r.live.version}, asked by ${r.live.asked}`], ...(r.live.agreed ? [['', `approved by ${r.live.agreed}`]] : [])] : isApp(r.name) ? [['Live', 'not yet']] : []),
    ...(r.rules ? [['Rules', `${r.rules.passed} passed, ${r.rules.exceptions} exceptions`]] : []),
    ...(r.cost === undefined ? [] : [['Cost', `${pounds(r.cost)} a month${r.team ? `, paid by ${title(r.team)}` : ''}`]]),
    ...(r.backup ? [['Backup', `every ${r.backup.every}${r.backup.tested ? `, last restore test ${day(r.backup.tested)}` : ''}`]] : []),
  ]
  return [named ? `${bold(r.name)}, ${r.what.charAt(0).toLowerCase()}${r.what.slice(1)}` : r.what, ...(r.since ? [`since ${day(r.since)}`] : []), '', ...columns(rows), '', ...(r.used ? [`Still used: ${r.used}`] : []), `Run records ${r.records.join(', ')}`]
}
