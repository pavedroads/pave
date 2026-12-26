// Who somebody is in `company-org` on `main`, and so what they may do. The sign-in only says the name.
import { parse } from 'yaml'
import { day, ownedIn, type List } from './apps.ts'
import { whatOrgSays, type Person } from './org.ts'
import type { Tree } from './ours.ts'

export type Team = { name: string; purpose: string; lead?: string; buddy?: string; budget: number; invented: boolean; members: Record<string, { role: string; away?: string; playedBy?: string }> }
export type Org = {
  commit: string; people: Map<string, Person>; teams: Map<string, Team>
  owned: List                                                         // every app and every repository of ours, with its team, under the name that we use. The line of a retired app stays
  guests: Map<string, { until: string }>
  first?: string; second?: string                                     // on call, and the second call
  owners: Set<string>
  accounts: Map<string, string>                                       // a real account and the person behind it. A second account leads to the first
}

const ROLES = ['engineer', 'approver', 'product', 'platform', 'security']
/** "£1,500 a month" is 1500. */
export const pounds = (text: unknown): number => Number(/£([\d,]+(?:\.\d+)?)/.exec(String(text ?? ''))?.[1]?.replaceAll(',', '') ?? 0)
/** leila-haddad is Leila Haddad. */
export const called = (name: string): string => name.split('-').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(' ')
/** A real account is called as it is, also when it plays somebody. An invented person has a name. */
export const full = (org: Org, name: string): string => (org.accounts.has(name) ? name : called(name))
/** The same, with the first name alone. */
export const short = (org: Org, name: string): string => (org.accounts.has(name) ? name : firstName(name))
export const firstName = (name: string): string => called(name).split(' ')[0]!

export function orgOf(tree: Tree, now = new Date(Date.now())): Org {
  const { commit, files } = tree
  const read = (path: string): Record<string, any> => (files.has(path) ? parse(files.get(path)!) ?? {} : {})
  const teams = new Map<string, Team>()
  for (const path of files.keys()) {
    const name = /^teams\/([a-z0-9-]+)\.yaml$/.exec(path)?.[1]
    if (!name) continue
    const { members = {}, ...team } = read(path)
    teams.set(name, { ...team, name, budget: pounds(team.budget), invented: team.invented === true, members: Object.fromEntries(Object.entries<any>(members).map(([who, line]) => [who, typeof line === 'string' ? { role: line } : line])) } as Team)
  }
  const today = day(now), week = Object.entries<any>(read('rota.yaml')).filter(([from]) => day(from) <= today).sort(([a], [b]) => (a < b ? 1 : -1))[0]?.[1]
  return {
    commit, teams, people: whatOrgSays(files, text => parse(text), now).people,
    owned: ownedIn(tree),
    guests: new Map(Object.entries<any>(read('guests.yaml')).map(([name, line]) => [name, { until: day(line?.until) }])),
    first: typeof week === 'object' ? week?.first : week, second: week?.second,
    accounts: new Map(Object.entries<any>(read('accounts.yaml')).map(([login, line]) => [login.toLowerCase(), String(line?.person ?? login).toLowerCase()])),
    owners: new Set(Object.values<any>(read('strong-accounts.yaml').github ?? {}).filter(name => /^[a-z0-9][a-z0-9-]*$/i.test(String(name))).map(String)),
  }
}

export type Somebody = {
  name: string
  teams: { team: string; role: string }[]
  onCall: boolean
  security: boolean
  platform: boolean
  guest?: string                               // the last day
}

/** Nobody, when `company-org` does not know the name: then every door stays closed. A guest whose time is over is told so by the caller. */
export function somebody(org: Org, name: string): Somebody | undefined {
  const person = org.people.get(name), guest = org.guests.get(name), groups = new Set(person?.groups ?? [])
  if (!person && !guest && !org.owners.has(name)) return undefined
  const teams = [...org.teams.keys()].flatMap(team => ROLES.filter(role => groups.has(`${team}-${role}`)).map(role => ({ team, role })))
  // While these two teams are invented, an owner of the organisation counts as a real person of both.
  const owner = org.owners.has(name) && ['platform', 'security'].every(team => org.teams.get(team)?.invented !== false), is = (role: string) => owner || teams.some(t => t.team === role && t.role === role)
  return { name, teams, onCall: org.first === name || groups.has('on-call'), security: is('security'), platform: is('platform'), ...(teams.length === 0 && !owner && guest ? { guest: guest.until } : {}) }
}

/** Approver of this team. In Platform and Security their own role does the same work. */
export const approves = (who: Somebody, team: string | undefined): boolean =>
  who.teams.some(t => t.team === team && t.role === 'approver') || (team === 'platform' && who.platform) || (team === 'security' && who.security)
export const worksFor = (who: Somebody, team: string | undefined): boolean => approves(who, team) || who.teams.some(t => t.team === team && t.role === 'engineer')

/** Who can say yes for a team, for the sentence "Sofia and Yuki are asked". */
export const approversOf = (org: Org, team: string): string[] => Object.entries(org.teams.get(team)?.members ?? {}).filter(([name, { role }]) => (role === 'approver' || role === team) && !org.people.get(name)?.away).map(([name]) => name)
/** Sofia, Yuki and Owen */
export const list = (words: string[], last = 'and'): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`)
