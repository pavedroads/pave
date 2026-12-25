// What runs in one place, for every page that says it: which version has how many of 100 calls, how each one is, what starts beside it, and what was taken back.
// The page of an app, `pave app status`, the page of a team and the tab Releases all ask here, so none of them can say something else.
import type { Release, State } from '../cells/cells.ts'
import { changing, returns } from '../releases/releases.ts'
import type { Stand } from './maps.ts'
import { list } from './rights.ts'

/**
 * The version that has the calls comes first. `share` stands here only in production.
 * `healthy` is left out while a version starts, and while nobody can say it. `says` is a whole sentence, `waitsFor` ends "Waits for ...".
 */
export type Runs = { version: string; share?: number; healthy?: boolean; since?: string; says?: string; waitsFor?: string }
/** What stands in place of a version while the cluster in which Pave keeps all this is silent. */
export const NOBODY_KNOWS = 'the platform cluster, which does not answer'

const MINUTE = 60_000, age = (at: string): number => Date.now() - Date.parse(at)
export const clock = (at: number): string => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

/**
 * How the version is that the release controller watches in this step. `ill` says since when it is not up, and every step begins with it.
 * What ran before the step counts as up for its first minute, because only its doors still move. What starts is neither well nor ill for ten minutes.
 */
function watched({ ill, since, falls, mute }: State, starts = false): boolean | undefined {
  if (mute) return undefined
  if (!ill) return true
  if (falls > 0) return false
  if (!starts && ill === since && age(ill) < MINUTE) return true
  return age(ill) < 10 * MINUTE ? undefined : false
}
/** During a release the controller watches only the new version. The old one ran healthy before, and it is ill when a component that answers calls has no copy left. */
const beside = (state: State, main: Release, copies?: Map<string, number>): boolean | undefined =>
  Object.entries(main.parts).some(([name, { kind }]) => !['worker', 'job'].includes(kind) && !state.paused.includes(name) && copies?.get(name) === 0) ? false : state.healthy.some(one => one.id === main.id) || undefined

/** `copies`: how many copies of each component are ready in the first line, as far as somebody counted them. */
export function runsNow({ environment, state, wish, says }: Stand, copies?: Map<string, number>): Runs[] {
  const said = says && { says: says.text }, asked = wish.release.version
  const line = ({ version }: { version: string }, share: number | undefined, healthy: boolean | undefined, more: Pick<Runs, 'says' | 'waitsFor'> = {}): Runs => ({ version, ...(healthy === undefined ? {} : { healthy }), ...(environment === 'production' && share !== undefined ? { share } : {}), ...(state ? { since: state.since } : {}), ...more })
  if (!state?.main) return [line(wish.release, state && 0, undefined, said ?? { says: `${asked} starts` })]
  const { step, main, paused, mute } = state, next = state.next ?? main, moved = ['all', 'settling', 'moving', 'returned'].includes(step), old = mute ? undefined : beside(state, main, copies)
  if (step === 'retired') return [line(main, 0, undefined, said)]
  if (paused.includes('*')) return [line(moved ? next : main, 0, false, { waitsFor: 'somebody to let it go on' })]
  // Somebody goes back after a release had ended: the good version runs in the second line, and the first one is what they leave.
  const again = !returns(state) ? {} : next.version === main.version ? said : { says: `every call goes to ${next.version} again, and ${main.version} was taken back` }
  const quiet = mute ? { says: `nobody can say how it is, because OpenRiti hears nothing from its cluster${environment === 'production' ? '. The calls stay where they are' : ''}` } : undefined
  const lines = ((): Runs[] => {
    switch (step) {
      case 'closed': {
        const healthy = watched(state, true)
        return [line(main, 0, healthy, healthy ? { says: `nobody can call it yet. It opens at ${clock(Date.parse(state.since) + 10 * MINUTE)}, after ten healthy minutes` } : quiet ?? said)]
      }
      case 'latest': {
        // Git names another version: it waits for its turn, or it was taken back and Git does not say so yet.
        const about = asked !== main.version && says?.text.includes(asked) ? said : asked !== main.version && state.held ? { says: `${asked} was taken back` } : {}
        return [line(main, 100, !state.ill || (state.ill === state.since && age(state.ill) < MINUTE), about)]
      }
      case 'starting': case 'returning': return [line(main, 100, old), line(next, 0, watched(state, true), quiet ?? said)]
      case 'silent': return [line(main, 100, old), line(next, 0, undefined, said)]
      case 'ten': case 'fifty': return [line(main, 100 - state.share, old), line(next, state.share, watched(state), quiet)]
      case 'all': return [line(next, 100, watched(state), quiet)]
      // The second line has every call and was up when the step began. What is awaited now is the first line, or the doors.
      case 'settling': case 'moving': case 'returned': return [line(next, 100, mute ? undefined : !state.ill || state.falls === 0, quiet ?? again)]
      case 'back': return [line(main, 100, age(state.since) < 5 * MINUTE && old, said)]
      // Development and staging. A version that was healthy there and is not any more is ill. While its jobs run their trial it is neither.
      case 'healthy': return [mute && age(state.ill) >= MINUTE ? line(main, undefined, undefined, quiet) : line(main, undefined, true)]
      case 'unhealthy': return [line(main, undefined, false, said)]
      case 'checking': return [line(main, undefined, paused.length || Object.values(state.runs).some(run => run.once) ? undefined : state.healthy[0]?.id === main.id ? false : watched(state, true), said)]
      default: return [line(main, undefined, undefined, said)]
    }
  })()
  return paused.length ? [{ ...lines[0]!, waitsFor: `somebody to let ${list(paused)} go on` }, ...lines.slice(1)] : lines
}

/** What a step waits for when the release controller says it. Every page puts "Waits for" in front of a thing, and leaves alone what begins with a version: "v1.1.0: no figures for five minutes, so every call goes to v1.0.0". */
export const told = (version: string, says: string): string => (/^v\d/.test(says) ? says : `${version}: ${says}`)

/** What the next step brings, and when: ten good minutes with 10 of 100 calls, ten with 50, and half an hour with all. Its last two steps take only as long as its programs need. While it is not up nobody knows when, and a moment that is over is not named: then the version waits for something else. */
export function whatComes(state: State): string | undefined {
  const { step, since, ill } = state, after = (minutes: number): string | undefined => { const at = Date.parse(since) + minutes * MINUTE; return !ill && at > Date.now() ? clock(at) : undefined }
  if (step === 'all') { const end = after(30); return end && `Latest from ${end} on` }
  const at = ['ten', 'fifty'].includes(step) ? after(10) : undefined
  return at && `${step === 'ten' && changing(state).length > 0 ? '50 of 100' : 'Every call'} from ${at} on`
}

/** The same for one line in a list of apps: the version with most of the calls, and in a sentence what is beside it. */
export function runsInShort(stand: Stand, copies?: Map<string, number>): Runs {
  const [{ since, ...first }, other] = runsNow(stand, copies) as [Runs, Runs?]
  return { ...first, ...(other ? { says: other.says ?? `${other.version} gets ${other.share} of 100 calls${other.healthy === false ? ', and is not healthy' : ''}` } : {}) }
}

/** How many of 100 calls each version gets in production. A version that is not here gets none. */
export function sharesOf(stand: Stand | undefined): Map<string, number> {
  const all = new Map<string, number>()
  for (const { version, share = 0 } of stand ? runsNow(stand) : []) all.set(version, (all.get(version) ?? 0) + share)
  return all
}
/** The version that every customer had last, and has again as soon as somebody went back. */
export const latestOf = (state: State | undefined): string | undefined => (state && returns(state) && state.step !== 'returning' ? state.next : state?.main)?.version
