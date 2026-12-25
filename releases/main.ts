// The release controller, a part of Pave. It reads how things are, decides the next step, and writes the state that the cell maker follows.
import { firstState } from '../cells/cells.ts'
import type { State, Thing, Wish } from '../cells/cells.ts'
import { orderOf, usesOfTheKey } from './emergency-key.ts'
import { callsOf, cronOf, figuresCome, runOf, standingOf } from './facts.ts'
import type { Seen } from './facts.ts'
import { apply, list, why } from '../cells/kube.ts'
import { showPromises } from './promises.ts'
import { prometheus } from './prometheus.ts'
import { ask, elsewhere, fromGit, production } from './releases.ts'
import type { Ask, Facts } from './releases.ts'

const ME = 'pave-releases', SPACE = 'pavedroads', API = 'openriti.dev/v1alpha1'
const figures = prometheus(process.env.PROMETHEUS_URL!)
// During a release both versions run. So the memory of the clusters says how many apps may do that at the same time.
const MOST = Number(process.env.MOST_AT_ONCE ?? Infinity), releasing = new Set<string>()
const both = (state: State) => !!state.next && !state.paused.includes('*')
let wishes: Wish[] = []

/** The state was never written, or it is gone. When the app runs what Git says, we take that as Latest and close no door. */
function begin(wish: Wish, seen: Seen, now: Date): State {
  const first = firstState(now.toISOString())
  const parts = Object.entries(wish.release.parts)
  const found = parts.filter(([name]) => seen.bindings.has(`${wish.project}-${name}-${wish.environment}`))
  if (found.length === 0) return first
  if (parts.some(([name, part]) => seen.bindings.get(`${wish.project}-${name}-${wish.environment}`)?.spec.releaseName !== part.main)) {
    throw new Error('the state is gone, and the app does not run what Git says. Restore the ConfigMap from the copy')
  }
  return { ...first, step: 'latest', open: true, main: wish.release, healthy: [wish.release] }
}

/** A spoiled order must not stop a way back. So it counts as one that nobody understands, and that is said once. */
function orderIn(text: string): Ask {
  try {
    const order = JSON.parse(text)
    if (order.id) return order
  } catch { /* the same as an order without an id */ }
  return { id: text, do: text as Ask['do'], by: 'nobody' }
}

async function one(map: Thing, seen: Seen, alive: (cluster: string) => Promise<boolean>, uses: Awaited<ReturnType<typeof usesOfTheKey>>): Promise<void> {
  if (!map.data?.wish || map.metadata.annotations?.['pavedroads.dev/by-hand']) return
  const now = new Date(), wish = JSON.parse(map.data.wish) as Wish
  const kept = map.data.state ? { ...firstState(now.toISOString()), ...JSON.parse(map.data.state) } as State : begin(wish, seen, now)
  const state = fromGit(kept, wish.paused ?? [], now)
  const live = wish.environment === 'production', busy = live && ['starting', 'ten', 'fifty', 'all', 'silent'].includes(state.step)
  const come = !busy || await alive('production')
  const facts: Facts = {
    now, ...standingOf(state, wish, seen), figures: come,
    calls: come && busy && (state.step !== 'starting' || state.next?.record === 'none') ? await callsOf(state, wish, now, figures) : {},
    runs: Object.fromEntries(Object.entries(state.runs).map(([name, run]) => [name, runOf(now, run.asked, wish.goals[name] ?? 3600, cronOf(wish, name, seen))])),
    before: releasing.size >= MOST ? [...releasing] : []
  }
  const asked = map.data.ask ? orderIn(map.data.ask) : undefined, use = live ? uses.get(wish.app) : undefined, byKey = orderOf(use, state)
  const turn = byKey ? ask({ ...state, key: use!.at }, byKey, facts)
    : asked && asked.id !== state.asked ? ask(state, asked, facts)
    : live ? production(state, wish.release, facts) : elsewhere(state, wish.release, facts, wish.environment !== 'preview')
  if (live && both(turn.state)) releasing.add(wish.app); else if (live) releasing.delete(wish.app)
  // The last thing it said stands beside the state, so that Pave can say why a release waits.
  const before = map.data.says ? (JSON.parse(map.data.says) as { text: string }).text : undefined
  const news = !!turn.say && (turn.say !== before || turn.state.asked !== state.asked || !!byKey)
  if (news) console.log(JSON.stringify({ at: now.toISOString(), app: wish.app, environment: wish.environment, step: turn.state.step, says: turn.say }))
  const text = JSON.stringify(turn.state), says = news ? JSON.stringify({ at: now.toISOString(), text: turn.say }) : map.data.says
  if (text === map.data.state && says === map.data.says) return
  await apply({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: map.metadata.name, namespace: SPACE }, data: { state: text, ...(says ? { says } : {}) } }, ME)
}

async function round(): Promise<void> {
  const [uses, maps, bindings, doors, rendered] = await Promise.all([
    usesOfTheKey(process.env.USES_OF_THE_KEY),
    list('v1', 'ConfigMap', SPACE, 'pavedroads.dev/release=yes'), list(API, 'ReleaseBinding', SPACE), list(API, 'EndpointReleaseBinding', SPACE), list(API, 'RenderedRelease', SPACE)
  ])
  const seen: Seen = {
    bindings: new Map(bindings.map(b => [b.metadata.name, b])), doors: new Map(doors.map(d => [d.metadata.name, d])),
    rendered: new Map(rendered.filter(r => r.spec?.targetPlane !== 'observabilityplane').flatMap(r => (r.metadata.ownerReferences ?? []).map((o: { uid: string }) => [o.uid, r])))
  }
  wishes = maps.flatMap(map => { try { return [JSON.parse(map.data.wish) as Wish] } catch { return [] } })
  releasing.clear()
  for (const map of maps) try { if (map.metadata.name.endsWith('-production') && both(JSON.parse(map.data.state))) releasing.add(JSON.parse(map.data.wish).app) } catch { /* it says so itself, below */ }
  const asked = new Map<string, Promise<boolean>>()
  const alive = (cluster: string) => asked.get(cluster) ?? asked.set(cluster, comes(cluster)).get(cluster)!
  for (const map of maps) {
    try { await one(map, seen, alive, uses) } catch (error) { console.error(`${map.metadata.name}: ${why(error)}`) }
  }
}

/** Prometheus itself may give no answer. One refused question is no reason to go back, five minutes of them are. */
const quiet = new Map<string, number>()
async function comes(cluster: string): Promise<boolean> {
  try {
    const yes = await figuresCome(cluster, figures)
    quiet.delete(cluster)
    return yes
  } catch {
    if (!quiet.has(cluster)) quiet.set(cluster, Date.now())
    return Date.now() - quiet.get(cluster)! < 5 * 60_000
  }
}

if (process.env.FIGURES_PORT) showPromises(Number(process.env.FIGURES_PORT), () => wishes)
while (true) {
  try { await round() } catch (error) { console.error(`round: ${why(error)}`) }
  await new Promise(done => setTimeout(done, Number(process.env.EVERY_SECONDS ?? 5) * 1000))
}
