// What is true right now: are the programs up, are the shares in place, how did the calls end, and how did a run end.
import { linesOf, namesIn, shareOf } from '../cells/cells.ts'
import type { State, Thing, Wish } from '../cells/cells.ts'
import { cellNamespace } from '../cells/names.ts'
import { changing } from './releases.ts'
import type { Calls, Count, Facts } from './releases.ts'

/** What the platform cluster holds: bindings and doors by their names, and what OpenRiti made of a binding by the binding's uid. */
export type Seen = { bindings: Map<string, Thing>; doors: Map<string, Thing>; rendered: Map<string, Thing> }
export type Figures = (query: string) => Promise<{ labels: Record<string, string>; value: number }[]>

/** True, and said about the object as it stands now, not about the one before. */
const says = (thing: Thing | undefined, type: string) =>
  !!thing?.status?.conditions?.some((c: any) => c.type === type && c.status === 'True' && c.observedGeneration === thing.metadata.generation)

/** OpenRiti did not look at this yet, or could not write it into the app's cluster. That says nothing about the program. */
const unheard = (thing: Thing | undefined, made: Thing | undefined) => {
  const written = made?.status?.conditions?.find((c: any) => c.type === 'ResourcesApplied')
  return !thing?.status?.conditions?.some((c: any) => c.observedGeneration === thing.metadata.generation)
    || written?.reason === 'ApplyFailed' || (!!made && written?.observedGeneration !== made.metadata.generation)
}

export function standingOf(state: State, wish: Wish, seen: Seen): Pick<Facts, 'engine' | 'mainReady' | 'nextReady' | 'shared'> {
  let engine = true
  const runs = (binding: string, release?: string) => {
    if (!release) return true
    const thing = seen.bindings.get(`${binding}-${wish.environment}`), made = seen.rendered.get(thing?.metadata.uid)
    if (unheard(thing, made)) engine = false
    // OpenRiti says Ready for a moment about the release before, so we also look at what it wrote into the app's cluster.
    const up = made?.status?.resources?.every((r: any) => r.kind !== 'Deployment' || ['Healthy', 'Suspended'].includes(r.healthStatus))
    return thing?.spec.releaseName === release && says(thing, 'Ready') && says(made, 'ResourcesApplied') && !!up
  }
  const names = namesIn(state).filter(name => !state.paused.includes(name)).map(name => ({ full: `${wish.project}-${name}`, lines: linesOf(state, name), fresh: state.next?.parts[name]?.main }))
  const main = names.map(n => runs(n.full, n.lines.main)), next = names.map(n => runs(`${n.full}-next`, n.lines.next))
  const doors = Object.entries(state.open ? wish.doors : {}).map(([door, name]) => {
    const thing = seen.doors.get(`${door}-${wish.environment}`), share = shareOf(state, name)
    if (unheard(thing, seen.rendered.get(thing?.metadata.uid))) engine = false
    const weight = (line: string) => thing?.spec.backendOverrides?.find((b: any) => b.name === line)?.weight
    return weight('main') === 100 - share && weight('next') === share && says(thing, 'Ready')
  })
  return { engine, mainReady: main.every(up => up), nextReady: names.every((n, i) => next[i] && (n.lines.main !== n.fresh || main[i])), shared: doors.every(up => up) }
}

/** What Kubernetes says about the CronJob of a component. OpenRiti copies it into the platform cluster. */
export function cronOf(wish: Wish, name: string, seen: Seen): any {
  const binding = seen.bindings.get(`${wish.project}-${name}-${wish.environment}`)
  return seen.rendered.get(binding?.metadata.uid)?.status?.resources?.find((r: any) => r.kind === 'CronJob')?.status
}

/** The end of the run that was asked for last. */
export function runOf(now: Date, asked: string, within: number, cron?: any): 'going' | 'good' | 'bad' {
  const start = Date.parse(cron?.lastScheduleTime ?? ''), end = Date.parse(cron?.lastSuccessfulTime ?? '')
  if (!(start >= Date.parse(asked))) return now.getTime() - Date.parse(asked) > 15 * 60_000 ? 'bad' : 'going'
  if (end >= start) return end - start <= within * 1000 ? 'good' : 'bad'
  const late = now.getTime() - start > (within + 60) * 1000
  return late || (!cron.active?.length && now.getTime() - start > 90_000) ? 'bad' : 'going'
}

/** Besides the whole step, the last five minutes are looked at by themselves. */
const LATELY = 300

/** The name of a pod without its last two pieces is the name of the line: refunds-api or refunds-api-next. */
const POD = '[a-z0-9]+-[a-z0-9]{5}'

/**
 * How much each counter grew. One that is new counts from 0. `increase` would miss its first calls, and one failed call alone for ever.
 * When Cilium starts again its counters do too. Then too few calls are counted for a while, and never too many.
 */
const grown = (counter: (when: string) => string, over: number, label = 'destination_pod', name = `(.+)-${POD}`) =>
  `label_replace(clamp_min(${counter('')} - (${counter(` offset ${over}s`)} or ${counter('')} * 0), 0), "line", "$1", "${label}", "${name}")`

/** Cilium's proxy counts the calls that it sent on, those that ended with an answer, and those that are still open. What is missing was given up by the caller. */
const givenUp = (which: string) => (when: string) => `(${['total', 'completed', 'active'].map(what => `envoy_cluster_upstream_rq_${what}{${which}}${when}`).join(' - ')})`

/**
 * The calls to each line since the step began, and in the last five minutes, and how they ended.
 * The called end counts every call that got an answer once, whoever sent it. A call between apps that never got one, because the program hangs, stands only at the caller's end, with 5xx.
 * So the caller's end is asked for failures alone, and only what it has beyond the called end is added. A call through the gateway has no caller's end.
 * A caller of ours hangs up after two seconds, and no end counts a call without any answer. So the proxy between them is asked as well.
 * The gateway gives up after 15 seconds and counts that itself. Without it, a page that never answers its visitors would look like one that nobody opens.
 */
export async function callsOf(state: State, wish: Wish, now: Date, ask: Figures): Promise<Calls> {
  const names = changing(state)
  if (names.length === 0) return {}
  // While the new one starts there is only the old one to look at, so the last five minutes say how it does.
  const over = state.step === 'starting' ? LATELY : Math.max(30, Math.round((now.getTime() - Date.parse(state.since)) / 1000))
  const [whole, lately] = await Promise.all([within(over), over > LATELY + 30 ? within(LATELY) : undefined])
  return Object.fromEntries(names.map(name => [name, { ...whole(name), goal: wish.goals[name] ?? 1, ...(lately ? { lately: lately(name) } : {}) }]))

  async function within(seconds: number): Promise<(name: string) => { old: Count; fresh: Count }> {
    const lines = names.flatMap(name => [`${wish.project}-${name}`, `${wish.project}-${name}-next`]).join('|'), cell = cellNamespace(wish.project, wish.environment)
    const which = `destination_namespace="${cell}",destination_pod=~"(${lines})-${POD}"`
    const calls = (more: string) => ask(`sum by (line) (${grown(when => `hubble_http_requests_total{${which},${more}}${when}`, seconds)})`)
    const [all, bad, badBetweenApps, badAtCaller, gone, slow] = await Promise.all([
      calls('reporter="server"'),
      calls('reporter="server",status=~"5.."'),
      calls('reporter="server",status=~"5..",source_namespace!="openriti-data-plane"'),
      calls('reporter="client",status=~"5.."'),
      ask(`sum by (line) (${grown(givenUp(`envoy_cluster_name=~"${cell}/(${lines})_[0-9]+"`), seconds, 'envoy_cluster_name', '.+/(.+)_[0-9]+')} or ${grown(when => `envoy_cluster_upstream_rq_timeout{envoy_cluster_name=~"kube_${cell}_(${lines})_[0-9]+"}${when}`, seconds, 'envoy_cluster_name', 'kube_[^_]+_(.+)_[0-9]+')})`),
      ask(`histogram_quantile(0.95, sum by (line, le) (${grown(when => `hubble_http_request_duration_seconds_bucket{${which},reporter="server"}${when}`, seconds)}))`)
    ])
    const value = (answer: Awaited<ReturnType<Figures>>, line: string) => {
      const found = answer.find(one => one.labels.line === line)?.value ?? 0
      return Number.isFinite(found) ? found : 0
    }
    const count = (line: string): Count => {
      const unanswered = Math.max(0, value(badAtCaller, line) - value(badBetweenApps, line)) + value(gone, line)
      return { all: value(all, line) + unanswered, bad: value(bad, line) + unanswered, slow: value(slow, line) }
    }
    return name => ({ old: count(`${wish.project}-${name}`), fresh: count(`${wish.project}-${name}-next`) })
  }
}

/** Did the figures of the app's cluster arrive in the last five minutes, from every node? */
export async function figuresCome(cluster: string, ask: Figures): Promise<boolean> {
  const answer = await ask(`min(max_over_time(up{job="hubble-metrics",cluster="${cluster}"}[5m]))`)
  return answer[0]?.value === 1
}
