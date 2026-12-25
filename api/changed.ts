// What is new between two versions of an app: each merged change in one sentence, who wrote it, and who read it.
import type { Pave } from './pave.ts'
import { called, type Org } from './rights.ts'

export type Change = { what: string; wrote?: string; read?: string; change?: string }
const known = new WeakMap<Pave, Map<string, Change[]>>()

/** Two commits never change, and nobody reads a change after it was merged, so GitHub is asked once. */
export async function changesOf(pave: Pave, org: Org, app: string, from: string | undefined, to: string): Promise<Change[]> {
  const had = known.get(pave) ?? new Map<string, Change[]>(), key = `${app} ${from}...${to}`
  known.set(pave, had)
  if (from === to) return []
  if (!had.has(key)) {
    const repo = pave.github.with(app, { contents: 'read', pull_requests: 'read' }), all: any[] = from ? (await repo.get(`/compare/${from}...${to}`))?.commits?.reverse() ?? [] : await repo.get(`/commits?sha=${to}&per_page=20`) ?? []
    had.set(key, await Promise.all(all.slice(0, 20).map(async one => {
      const first = String(one.commit.message).split('\n')[0]!, number = /\(#(\d+)\)$/.exec(first)?.[1], author = one.author?.login, reviews: any[] = number ? await repo.get(`/pulls/${number}/reviews?per_page=100`) ?? [] : []
      const read = [...new Set(reviews.filter(review => review.state === 'APPROVED' && review.user?.login !== author).map(review => person(org, review.user?.login)))]
      return { what: first.replace(/ \(#\d+\)$/, ''), ...(author ? { wrote: person(org, author) } : {}), ...(read.length ? { read: read.join(', ') } : {}), change: number ? `https://github.com/pavedroads/${app}/pull/${number}` : `https://github.com/pavedroads/${app}/commit/${one.sha}` }
    })))
  }
  return had.get(key)!
}
/** The name for people. An account that stands in no team keeps its own. */
const person = (org: Org, login = ''): string => {
  const one = org.accounts.get(login.toLowerCase()), bot = /^(?:pavedroads-)?(.+)\[bot\]$/.exec(login)?.[1]
  return one ? called(one) : bot ? called(bot) : login
}
/** All names once: "Leila Haddad, Owen Price". */
export const names = (all: Change[], which: 'wrote' | 'read'): string => [...new Set(all.flatMap(one => one[which]?.split(', ') ?? []))].join(', ')
