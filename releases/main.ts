// The release controller, a part of Pave. It reads how things are, decides the next step, and writes the state that the cell maker follows.
import { firstState } from '../cells/cells.ts'
import type { State, Thing, Wish } from '../cells/cells.ts'
import { orderOf, usesOfTheKey } from './emergency-key.ts'
import { callsOf, cronOf, figuresCome, runOf, standingOf } from './facts.ts'
import type { Seen } from './facts.ts'
import { apply, endWhenTold, get, list, why } from '../cells/kube.ts'
import { showPromises } from './promises.ts'
import { prometheus } from './prometheus.ts'
import { ask, elsewhere, fromGit, production } from './releases.ts'
import type { Ask, Facts } from './releases.ts'

const ME = 'pave-releases', SPACE = 'pavedroads', API = 'openriti.dev/v1alpha1'
const figures = prometheus(process.env.PROMETHEUS_URL!)
// During a release both versions run. So the memory of the clusters says how many apps may do that at the same time.
const MOST = Number(process.env.MOST_AT_ONCE ?? Infinity), releasing = new Set<string>(), PATIENCE = Number(process.env.PATIENCE_SECONDS ?? 300)
const both = (state: State) => !!state.next && !state.paused.includes('*')
/** The steps in which the new version has calls, or is about to get some. */
const COUNTED = ['starting', 'ten', 'fifty', 'all', 'settling', 'silent']
let wishes: Wish[] = []

/** The state was never written, or it is gone. When the app runs what Git says, we take that as Latest and close no door. */
async function begin(wish: Wish, seen: Seen, now: Date): Promise<State> {
  const first = firstState(now.toISOString())
  const lines = Object.entries(wish.release.parts).map(([name, part]) => ({ runs: seen.bindings.get(`${wish.project}-${name}-${wish.environment}`)?.spec.releaseName as string | undefined, should: part.main }))
  if (lines.every(({ runs }) => !runs)) return first
  const other = lines.find(({ runs, should }) => runs !== should)
  if (!other) return { ...first, step: 'latest', open: true, main: wish.release, healthy: [wish.release] }
  const version = other.runs && (await get(API, 'ComponentRelease', SPACE, other.runs))?.metadata.annotations?.['pavedroads.dev/version']
  throw new Lost(`what Pave knew about this app is lost, so nobody can say how far ${wish.release.version} was, and every call stays where it is. The first line runs ${version ?? 'another version'}. As soon as the cell file in Git names that one, every call goes to it and the app begins anew`)
}
/** Said beside the app, where Pave and its people read it, because the app stands still until a person helps. */
class Lost extends Error {}

/** A spoiled order must not stop a way back. So it counts as one that nobody understands, and that is said once. */
function orderIn(text: string): Ask {
  try {
    const order = JSON.parse(text)
    if (order.id) return order
  } catch { /* the same as an order without an id */ }
  return { id: text, do: text as Ask['do'], by: 'nobody' }
}

async function one(map: Thing, seen: Seen, alive: Alive, uses: Awaited<ReturnType<typeof usesOfTheKey>>): Promise<void> {
  if (!map.data?.wish || map.metadata.annotations?.['pavedroads.dev/by-hand']) return
  const now = new Date(), wish = JSON.parse(map.data.wish) as Wish
  const kept = map.data.state ? { ...firstState(now.toISOString()), ...JSON.parse(map.data.state) } as State : await begin(wish, seen, now)
  const state = fromGit(kept, wish.paused ?? [], now), live = wish.environment === 'production'
  const asked = map.data.ask ? orderIn(map.data.ask) : undefined, use = live ? uses.get(wish.app) : undefined, byKey = orderOf(use, state)
  const order = byKey ?? (asked && asked.id !== state.asked ? asked : undefined)
  const facts: Facts = {
    now, ...standingOf(state, wish, seen), figures: true, calls: {},
    runs: Object.fromEntries(Object.entries(state.runs).map(([name, run]) => [name, runOf(now, run.asked, wish.goals[name] ?? 3600, cronOf(wish, name, seen))])),
    before: releasing.size >= MOST ? [...releasing] : [],
    // What a person asked for is done before anybody asks for figures. Otherwise a silent Prometheus would hold up who goes back.
    ...(live && !order && COUNTED.includes(state.step) ? await counted(state, wish, now, alive) : {})
  }
  const turn = order ? ask(byKey ? { ...state, key: use!.at } : state, order, facts)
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

/** Only a word about the app, and nothing about its state. */
async function say(map: Thing, text: string): Promise<void> {
  if (map.data?.says && JSON.parse(map.data.says).text === text) return
  await apply({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: map.metadata.name, namespace: SPACE }, data: { says: JSON.stringify({ at: new Date().toISOString(), text }) } }, ME)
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
  const asked = new Map<string, ReturnType<Alive>>()
  const alive: Alive = cluster => asked.get(cluster) ?? asked.set(cluster, patiently(cluster, () => figuresCome(cluster, figures))).get(cluster)!
  for (const map of maps) {
    try { await one(map, seen, alive, uses) } catch (error) {
      const text = `${map.metadata.name}: ${why(error)}`
      if (told.get(map.metadata.name) !== text) console.error(text)
      told.set(map.metadata.name, text)
      if (error instanceof Lost) await say(map, why(error))
      continue
    }
    told.delete(map.metadata.name)
  }
}

/**
 * What Prometheus says about a release. It may be off, and it may refuse or hang at the big questions only.
 * Without their answers nothing moves on, and five minutes of that count like five minutes without figures.
 */
async function counted(state: State, wish: Wish, now: Date, alive: Alive): Promise<Pick<Facts, 'figures' | 'blind' | 'calls'>> {
  const up = await alive('production')
  if (up.answer !== true) return { figures: up.answer === undefined && up.silent < PATIENCE, blind: up.silent, calls: undefined }
  const { answer, silent } = await patiently(wish.app, () => callsOf(state, wish, now, figures))
  return { figures: silent < PATIENCE, blind: silent, calls: answer }
}

/** `silent`: for how many seconds this question has had no answer. One refused question is no reason to go back, five minutes of them are. */
type Answer<T> = { silent: number; answer?: T }
type Alive = (cluster: string) => Promise<Answer<boolean>>
const quiet = new Map<string, number>(), told = new Map<string, string>()
async function patiently<T>(about: string, question: () => Promise<T>): Promise<Answer<T>> {
  try {
    const answer = await question()
    quiet.delete(about)
    return { silent: 0, answer }
  } catch (error) {
    if (!quiet.has(about)) { quiet.set(about, Date.now()); console.error(`${about}: ${why(error)}`) }
    return { silent: (Date.now() - quiet.get(about)!) / 1000 }
  }
}

endWhenTold()
if (process.env.FIGURES_PORT) showPromises(Number(process.env.FIGURES_PORT), () => wishes, process.env.LISTEN_ON)
while (true) {
  try { await round() } catch (error) { console.error(`round: ${why(error)}`) }
  await new Promise(done => setTimeout(done, Number(process.env.EVERY_SECONDS ?? 5) * 1000))
}
