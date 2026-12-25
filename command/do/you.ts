// The commands about yourself.
import { issuer } from '../address.ts'
import type { Input, Output } from '../commands.ts'
import { get } from '../pave.ts'
import { clock, columns, day, dim, list, pounds, title } from '../say.ts'
import { remember } from '../seen.ts'
import * as signIn from '../sign-in.ts'

type Me = { account: string, name: string, teams: { team: string, role: string }[], onCall?: boolean, guest?: boolean, until?: string }

const inTeams = (teams: { team: string, role: string }[]) => list(teams.map(t => `${t.role} in ${t.team}`)) || 'in no team'
const teamsOf = (groups: string[]) => Object.entries(signIn.rolesOf(groups)).map(([team, role]) => ({ team, role }))
const until = (at: number) => `until ${clock(at)}${day(at) === 'today' ? '' : ' tomorrow'}`

export async function login({ flags, say }: Input): Promise<Output> {
  const me = await signIn.login(issuer, { github: 'github' in flags, ...('code' in flags ? { code: true } : {}), say })
  const teams = teamsOf(me.groups)
  return { body: { account: me.account, name: me.name, teams, until: new Date(me.until).toISOString() }, lines: [`Signed in as ${me.name}, ${inTeams(teams)}, ${until(me.until)}`] }
}

export async function logout(): Promise<Output> {
  await signIn.logout()
  return { body: { signedIn: false }, lines: ['Signed out here, in the portal and everywhere else.'] }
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
export async function why({ args, flags }: Input): Promise<Output> {
  const place = flags.env ? `&environment=${flags.env}` : ''
  const said = await get<{ parts: Reason[] }>(`/v1/records?about=${encodeURIComponent(args.thing!)}${place}`)
  return { body: said, lines: said.parts.flatMap((part, k) => [...(k ? [''] : []), ...reason(part)]) }
}

function reason(r: Reason): string[] {
  const rows: string[][] = [
    ['Why', r.why],
    ['Asked', `${r.asked.by}, ${day(r.asked.at)}${r.asked.with ? `, with ${r.asked.with}` : ''}`],
    ...(r.agreed ? [['Agreed', [r.agreed.by, r.agreed.change].filter(Boolean).join(', ')]] : []),
    ...(r.live ? [['Live', `${r.live.version}, asked by ${r.live.asked}`], ...(r.live.agreed ? [['', `approved by ${r.live.agreed}`]] : [])] : []),
    ...(r.rules ? [['Rules', `${r.rules.passed} passed, ${r.rules.exceptions} exceptions`]] : []),
    ...(r.cost === undefined ? [] : [['Cost', `${pounds(r.cost)} a month${r.team ? `, paid by ${title(r.team)}` : ''}`]]),
    ...(r.backup ? [['Backup', `every ${r.backup.every}${r.backup.tested ? `, last restore test ${day(r.backup.tested)}` : ''}`]] : []),
  ]
  return [r.what, ...(r.since ? [`since ${day(r.since)}`] : []), '', ...columns(rows), '', ...(r.used ? [`Still used: ${r.used}`] : []), `Run records ${r.records.join(', ')}`]
}
