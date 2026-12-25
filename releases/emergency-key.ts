// The emergency key (`by-hand` in platform-clusters) puts an app back inside its cell, also while Pave is off. It tells everybody what it did at /v1/uses.
// The release controller reads that and takes it over. Otherwise the next thing that OpenRiti writes would bring the bad version back.
import type { State } from '../cells/cells.ts'
import type { Ask } from './releases.ts'

type Use = { app: string; do: string; who: string; at: string; state: string }

/** The last use for each app in production. When nobody answers, there is nothing to take over, and the next look asks again. */
export async function usesOfTheKey(where: string | undefined): Promise<Map<string, Use>> {
  if (!where) return new Map()
  try {
    const answer = await fetch(where, { signal: AbortSignal.timeout(3_000) }), { uses } = await answer.json() as { uses: Use[] }
    // An entry that lacks a field is no use of the key, and must not stop the orders of its app.
    return new Map(uses.filter(use => use && [use.app, use.do, use.who, use.at, use.state].every(field => typeof field === 'string')).map(use => [use.app, use]))
  } catch { return new Map() }
}

/** The order that follows from it. Each use counts once, only when it really ended, and only when nothing happened to the release since. */
export function orderOf(use: Use | undefined, state: State): Ask | undefined {
  if (!use || use.at === state.key || !(Date.parse(use.at) > Date.parse(state.since))) return undefined
  if (use.do === 'back' && use.state.startsWith('back at')) return { id: state.asked, do: 'gone-back', by: use.who }
  if (use.do === 'stop' && use.state.startsWith('stopped')) return { id: state.asked, do: 'pause', by: use.who }
}
