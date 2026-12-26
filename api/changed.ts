// What is new between two versions of an app: each merged change in one sentence, who wrote it, and who read it.
import { onGitHub } from './apps.ts'
import { APPROVAL } from './changes.ts'
import type { Pave } from './pave.ts'
import { called, type Org } from './rights.ts'

export type Change = { what: string; wrote?: string; read?: string; change?: string }
const known = new WeakMap<Pave, Map<string, Change[]>>()

/** Two commits never change, and nobody reads a change after it was merged, so GitHub is asked once. */
export async function changesOf(pave: Pave, org: Org, app: string, from: string | undefined, to: string): Promise<Change[]> {
  const had = known.get(pave) ?? new Map<string, Change[]>(), at = onGitHub(org.owned, app), key = `${at} ${from}...${to}`
  known.set(pave, had)
  if (from === to) return []
  if (!had.has(key)) {
    const repo = pave.github.with(app, { contents: 'read', pull_requests: 'read', checks: 'read' }), all: any[] = from ? (await repo.get(`/compare/${from}...${to}`))?.commits?.reverse() ?? [] : await repo.get(`/commits?sha=${to}&per_page=20`) ?? []
    had.set(key, await Promise.all(all.filter(one => !isEmpty(one)).slice(0, 20).map(async one => {
      const first = String(one.commit.message).split('\n')[0]!, number = /\(#(\d+)\)$/.exec(first)?.[1], author = one.author?.login
      if (isStart(one, app)) return { what: 'The starter code', change: one.html_url ?? `${at}/commit/${one.sha}` }
      const head = number && (await repo.get(`/pulls/${number}`))?.head?.sha, said = head ? (await repo.get(`/commits/${head}/check-runs?check_name=${APPROVAL.check}&app_id=${APPROVAL.app}&filter=latest`))?.check_runs?.[0]?.output?.title : undefined
      const { wrote, read } = whoDid(org, said ?? '')
      return { what: first.replace(/ \(#\d+\)$/, ''), ...(wrote.length || author ? { wrote: wrote.join(', ') || person(org, author) } : {}), ...(read.length ? { read: read.join(', ') } : {}), change: `${at}/${number ? `pull/${number}` : `commit/${one.sha}`}` }
    })))
  }
  return had.get(key)!
}

// Two commits of each new repository come from no person: GitHub's first, with a README, and Pave's, with the starter code (`create.ts`).
const isEmpty = (one: any): boolean => /\[bot\]$/.test(one.author?.login ?? '') && one.commit.message === 'Initial commit'
const isStart = (one: any, app: string): boolean => /\[bot\]$/.test(one.author?.login ?? '') && String(one.commit.message).split('\n')[0] === `Start ${app}`

/**
 * Who wrote a change and who read it, in the words of the check `approval`: "Sofia wrote it. Yuki read the rest, Daniel read the line that opens api to partner/card-processor (reply)."
 * GitHub's own list of reviews is empty: a yes is given on our page, and there each one signs with a passkey. Whoever played somebody else is marked, as on that page.
 */
export function whoDid(org: Org, title: string): { wrote: string[]; read: string[] } {
  const [, played = '', said = ''] = /^(?:(Rehearsal|Practice): )?(.*)$/s.exec(title) ?? [], mark = played && ` (${played.toLowerCase()})`
  // Somebody in a team goes by a name there, and a real account that is in none by itself.
  const NAME = `(?:${[String.raw`\p{Lu}[\p{L}'-]*(?: \p{Lu}[\p{L}'-]*)*`, ...org.accounts.keys()].join('|')})`, ALL = String.raw`(${NAME}(?:, ${NAME})*(?: and ${NAME})?)`
  const who = (did: string): string[] => [...said.matchAll(new RegExp(String.raw`(?:^|[.,] )${ALL} ${did}`, 'gu'))].flatMap(([, names]) => names!.split(/, | and /)).map(name => `${inFull(org, name)}${mark}`)
  return { wrote: [...new Set(who('(?:wrote it|asked for it)'))], read: [...new Set(who('read (?:it|the)\\b'))] }
}
/** "Yuki" on the approval page is Yuki Tanaka here, when only one of us has that name. */
function inFull(org: Org, short: string): string {
  const all = [...org.teams.values()].flatMap(team => Object.keys(team.members ?? {})), same = [...new Set(all.map(called).filter(name => name === short || name.startsWith(`${short} `)))]
  return same.length === 1 ? same[0]! : short
}
/** The name for people. An account keeps its own, and a second one leads to the first. */
const person = (org: Org, login = ''): string => {
  const one = org.accounts.get(login.toLowerCase()), bot = /^(?:pavedroads-)?(.+)\[bot\]$/.exec(login)?.[1]
  return one ?? (bot ? called(bot) : login)
}
/** All names once: "Leila Haddad, Owen Price". */
export const names = (all: Change[], which: 'wrote' | 'read'): string => [...new Set(all.flatMap(one => one[which]?.split(', ') ?? []))].join(', ')
export type Named = { person: string; note?: string }
/** Who read them, for a run record: "Owen Price (rehearsal)" is owen-price there, with a note. A name that nobody in `company-org` has is left out. */
export const readersOf = (org: Org, all: Change[]): Named[] => names(all, 'read').split(', ').flatMap(one => {
  const [, name, note] = /^(.*?)(?: \((?:(rehearsal)|.+)\))?$/.exec(one)!, person = [...org.people.keys()].find(id => id === name || called(id) === name)
  return person ? [{ person, ...(note ? { note } : {}) }] : []
})
