// What a release does next. It gets the state, the wish from Git and the facts, and gives the new state. It asks nobody.
import { former, linesOf } from '../cells/cells.ts'
import type { Release, State } from '../cells/cells.ts'

/** Calls to one version since the step began. `slow`: the seconds in which 95 of 100 got their answer. */
export type Count = { all: number; bad: number; slow: number }
export type Facts = {
  now: Date
  figures: boolean                                        // false: nothing came from this cluster for five minutes
  engine: boolean                                         // false: OpenRiti says nothing about this app, or can't reach its cluster
  mainReady: boolean                                      // the main line runs what it should run
  nextReady: boolean                                      // so does the second line
  shared: boolean                                         // every door has the shares of the state
  calls: Record<string, { old: Count; fresh: Count; goal: number }>   // by component. goal: seconds, from `within`
  runs: Record<string, 'going' | 'good' | 'bad'>         // the run of a job that was asked for last
  before: string[]                                        // the apps whose release has to end first, because the clusters carry no more at once
}
export type Turn = { state: State; say?: string }
const ORDERS = ['pause', 'resume', 'run', 'rollback', 'gone-back', 'go-on', 'retire'] as const
export type Ask = { id: string; do: (typeof ORDERS)[number]; part?: string; by: string }

const FIVE = 5 * 60, TEN = 10 * 60, HALF_HOUR = 30 * 60, DAY = 24 * 60 * 60, CALLS = 200
const LATE = 45                      // figures arrive up to this many seconds late, so nobody looks at them earlier in a step
const UNDER_WAY = ['starting', 'ten', 'fifty', 'all', 'silent']
const passed = (now: Date, then: string) => (now.getTime() - Date.parse(then)) / 1000

/** Goes to the next step. Its time starts when everything is up. */
function go(state: State, facts: Facts, step: string, more: Partial<State> = {}, say?: string): Turn {
  const now = facts.now.toISOString()
  return { state: { ...state, step, since: now, ill: now, mute: false, falls: 0, goOn: false, ...more }, say }
}

/** A line `paused` in Git counts like an order of a person. One that comes stops a part, and one that goes starts it again. */
export function fromGit(state: State, lines: string[], now: Date): State {
  const gone = state.lines.filter(name => !lines.includes(name)), at = now.toISOString()
  const paused = [...new Set([...state.paused.filter(name => !gone.includes(name)), ...lines])]
  if (state.step === 'retired' || (gone.length === 0 && paused.length === state.paused.length && lines.length === state.lines.length)) return state
  return { ...state, lines, paused, ...(gone.length > 0 ? { since: at, ill: at } : {}) }
}

/** Two owners brought it in while Pave was down, so it has no run record. It gets every call as soon as it is healthy. */
const urgent = (release: Release) => release.record === 'none'

/** Of 100 calls, how many each component of the old version failed. */
const failed = (state: State, facts: Facts) => Object.fromEntries(Object.entries(facts.calls).map(([name, { old }]) => [name, old.all > 0 ? (100 * old.bad) / old.all : state.was[name] ?? 0]))

/** One look at a release in production, every few seconds. When nothing is to be done, the state comes back as it was. */
export function production(state: State, wish: Release, facts: Facts): Turn {
  if (state.paused.includes('*') || state.step === 'retired') return { state }
  const ended = Object.keys(state.runs).find(name => state.runs[name].once !== '' && facts.runs[name] !== 'going')
  if (ended) return { state: { ...state, runs: { ...state.runs, [ended]: { ...state.runs[ended], once: '' } } }, say: `${ended}: the run by hand ended ${facts.runs[ended] === 'good' ? 'well' : 'badly'}` }
  const old = state.main?.version, fresh = state.next?.version
  const age = passed(facts.now, state.since)
  if (urgent(wish) && UNDER_WAY.includes(state.step) && wish.id !== state.next!.id) return back(state, facts, `the owners brought in ${wish.version}`)

  switch (state.step) {
    case 'new':
      return go(state, facts, 'closed', { main: wish }, `${wish.version} starts, and nobody can call it yet`)
    case 'closed': {
      if (state.main!.id !== wish.id) return go(state, facts, 'closed', { main: wish })
      const look = standing(state, facts, facts.mainReady, Infinity)
      if (typeof look === 'object') return look
      return age < TEN && !urgent(wish) ? { state } : go(state, facts, 'latest', { open: true, healthy: [state.main!] }, `${old} ${urgent(wish) ? 'came in while Pave was down, and is healthy' : 'was healthy for ten minutes'}. It is open now`)
    }

    case 'latest':
      if (wish.id === state.main!.id) return { state: state.held || state.refused.length > 0 ? { ...state, held: false, refused: [] } : resting(state, facts) }
      if (state.held && !urgent(wish)) return { state: named(wish, state.main!) ? { ...state, held: false } : resting(state, facts) }
      if (state.refused.includes(wish.id)) return { state: resting(state, facts) }
      if (facts.before.length > 0 && !urgent(wish)) return { state: resting(state, facts), say: `${wish.version} waits until the release of ${facts.before.join(' or ')} has ended` }
      return go(state, facts, 'starting', { next: wish, workers: 'one', held: false }, `${wish.version} starts beside ${old}`)
    case 'starting': {
      const look = standing(state, facts, facts.nextReady, TEN)
      if (look === 'lost') return back(state, facts, DOWN)
      if (look !== 'up') return look
      if (urgent(state.next!)) return go(state, facts, 'all', { share: 100, workers: 'new', was: failed(state, facts) }, `${fresh} came in while Pave was down, and is healthy. It gets every call`)
      return facts.figures ? go(state, facts, 'ten', { share: 10 }, `${fresh} gets 10 of 100 calls`)
        : { state, say: `${fresh} is up, and waits: no figures arrive, so nobody could see whether it fails` }
    }

    case 'ten':
    case 'fifty':
    case 'all': {
      if (!facts.figures && !urgent(state.next!)) return go(state, facts, 'silent', { share: 0, workers: 'one' }, `no figures for five minutes, so every call goes to ${old}`)
      const bad = age < LATE ? null : worse(facts, state.was)
      if (bad) return back(state, facts, bad)
      const look = standing(state, facts, facts.nextReady && facts.shared, FIVE)
      if (look === 'lost') return back(state, facts, DOWN)
      if (look !== 'up') return look
      if (state.step === 'all') return age < HALF_HOUR ? { state } : go(state, facts, 'settling', { mainHasNext: true })
      const waits = changing(state).length > 0
      const calls = Object.values(facts.calls).reduce((sum, c) => sum + c.fresh.all, 0)
      if (age < TEN) return { state }
      if (waits && calls < CALLS && !state.goOn) {
        return { state, say: age > DAY ? `${fresh} got fewer than ${CALLS} calls in a day. An approver has to say whether it goes on` : `${fresh} waits for calls: it got ${10 * Math.floor(calls / 10)} of the ${CALLS} that a step needs` }
      }
      const was = failed(state, facts)
      return state.step === 'ten' && waits
        ? go(state, facts, 'fifty', { share: 50, workers: 'new', was }, `${fresh} gets 50 of 100 calls`)
        : go(state, facts, 'all', { share: 100, workers: 'new', was }, `${fresh} gets every call`)
    }

    // Both lines run the new version from here on, so it does not matter which one a call reaches.
    case 'settling':
      return facts.mainReady ? go(state, facts, 'moving', { share: 0 }) : { state }
    case 'moving': {
      if (!facts.shared) return { state }
      const healthy = [state.next!, ...state.healthy.filter(r => r.id !== state.next!.id)].slice(0, 2)
      return go(state, facts, 'latest', { main: state.next, next: null, mainHasNext: false, workers: 'old', healthy }, `${fresh} is Latest`)
    }

    // There were no figures. The old version has every call until they are back.
    case 'silent':
      return facts.figures && facts.nextReady ? go(state, facts, 'ten', { share: 10 }, `the figures are back, so ${fresh} starts again with 10 of 100 calls`) : { state }
    case 'back':
      return facts.shared && facts.mainReady ? go(state, facts, 'latest', { next: null }) : { state }

    // Somebody goes back after a release had ended. The calls move first, then the main line follows.
    case 'returning': {
      const look = standing(state, facts, facts.nextReady, TEN)
      if (look === 'lost') return go(state, facts, 'latest', { next: null, workers: 'old' }, `${fresh} does not start, so every call stays with ${old}`)
      return look === 'up' ? go(state, facts, 'returned', { share: 100 }, `every call goes to ${fresh}`) : look
    }
    case 'returned':
      return facts.shared && age >= 60 ? go(state, facts, 'settling', { mainHasNext: true }) : { state }
    default:
      throw new Error(`nobody knows the step "${state.step}"`)
  }
}

const DOWN = 'its programs do not stay up'

/** Is everything up, without a break? Lost: it fell three times, or one fall lasts too long. Otherwise: the state to wait in. */
function standing(state: State, facts: Facts, up: boolean, patience: number): 'up' | 'lost' | Turn {
  const now = facts.now.toISOString()
  if (up) return state.ill ? { state: { ...state, ill: '', mute: false, since: now } } : 'up'
  // Nobody can say how it is. Everything stays where it is, and the patience starts when OpenRiti answers again.
  if (!facts.engine) {
    const say = state.ill && passed(facts.now, state.ill) > FIVE ? 'OpenRiti says nothing about this app, or cannot write into its cluster. The shares stay as they are' : undefined
    return { state: state.mute ? state : { ...state, mute: true, ill: state.ill || now }, say }
  }
  if (state.mute) return { state: { ...state, mute: false, ill: now } }
  if (state.ill) return passed(facts.now, state.ill) < patience ? { state } : 'lost'
  return state.falls >= 2 && patience < Infinity ? 'lost' : { state: { ...state, ill: now, falls: state.falls + 1 } }
}

/** Between two releases nothing waits. `ill` still says since when something is down, so that Pave can show it. */
function resting(state: State, facts: Facts): State {
  return !facts.engine || facts.mainReady === (state.ill === '') ? state : { ...state, ill: facts.mainReady ? '' : facts.now.toISOString() }
}

/** Every call goes to the old version at once, and this release does not start again by itself. */
function back(state: State, facts: Facts, why: string): Turn {
  const next = state.next!
  return go(state, facts, 'back', { share: 0, mainHasNext: false, workers: 'old', refused: [...state.refused, next.id].slice(-20), held: true },
    `every call goes back to ${state.main!.version}, because ${why} (${next.version})`)
}

/** 6 of 150 against 2 of 1,350 is worse. One failed call is not. */
export function worse(facts: Facts, was: Record<string, number>): string | null {
  for (const [name, { old, fresh, goal }] of Object.entries(facts.calls)) {
    const now = fresh.all > 0 ? (100 * fresh.bad) / fresh.all : 0
    const before = old.all > 0 ? (100 * old.bad) / old.all : was[name] ?? 0
    if (fresh.bad >= 3 && now > before + 1 && now > 2 * before) return `${name} failed ${Math.round(fresh.bad)} of ${Math.round(fresh.all)} calls, and the old one ${Math.round(old.bad)} of ${Math.round(old.all)}`
    if (fresh.all >= 50 && fresh.slow > goal && fresh.slow > 1.5 * old.slow) return `${name} needs ${fresh.slow.toFixed(2)} seconds for an answer, and promised ${goal}`
  }
  return null
}

/** The components that answer calls, and that are not the same in both versions. */
export function changing(state: State): string[] {
  return Object.keys(state.next?.parts ?? {}).filter(name => {
    const { kind, changes } = linesOf(state, name)
    return changes && ['answers', 'custom'].includes(kind) && !state.paused.includes(name)
  })
}

const named = (a: Release, b: Release) => a.version === b.version && a.image === b.image

/** Development, staging and previews: the new version replaces the old one. In the first two, each job runs twice. */
export function elsewhere(state: State, wish: Release, facts: Facts, rehearse = true): Turn {
  if (state.step === 'retired') return { state }
  // What does not run proves nothing. So its healthy time starts again when nothing is paused any more.
  const still = Object.keys(wish.parts).filter(name => state.paused.includes('*') || state.paused.includes(name)).join(', ')
  if (still && state.step === 'healthy') return go(state, facts, 'checking', {}, `${still} is paused, so ${wish.version} does not count as healthy`)
  if (state.paused.includes('*')) return { state }
  if (state.main?.id !== wish.id) return go(state, facts, 'checking', { main: wish, open: true, runs: {} }, `${wish.version} starts`)
  if (state.step === 'unhealthy') return { state }
  if (state.step === 'healthy') {
    // New doors or copies look like a fall for some seconds. The healthy time goes on meanwhile, and also while OpenRiti can't say how it is.
    if (facts.mainReady) return { state: state.ill ? { ...state, ill: '' } : state }
    if (!facts.engine) return { state }
    if (!state.ill) return { state: { ...state, ill: facts.now.toISOString() } }
    return passed(facts.now, state.ill) < 60 ? { state } : go(state, facts, 'checking', {}, `${wish.version} is not healthy`)
  }
  if (!facts.mainReady) return { state }
  const runs = { ...state.runs }
  for (const [name, part] of Object.entries(wish.parts)) {
    if (part.kind !== 'job' || !rehearse || state.paused.includes(name)) continue
    const run = runs[name], end = facts.runs[name]
    if (!run) runs[name] = { ...soon(facts.now), number: 1 }
    else if (run.once !== '' && end === 'bad') return go(state, facts, 'unhealthy', { runs: { ...runs, [name]: { ...run, once: '' } } }, `${name}: run ${run.number} of ${wish.version} did not end well`)
    else if (run.once !== '' && end === 'good') runs[name] = run.number === 1 ? { ...soon(facts.now), number: 2 } : { ...run, once: '' }
  }
  if (JSON.stringify(runs) !== JSON.stringify(state.runs)) return { state: { ...state, runs } }
  if (still || Object.values(runs).some(run => run.once !== '')) return { state }
  return go(state, facts, 'healthy', { healthy: [wish] }, `${wish.version} is healthy`)
}

/** What one person asked for. It is done at once, once. */
export function ask(state: State, what: Ask, facts: Facts): Turn {
  const done = (more: Partial<State>, say: string): Turn => ({ state: { ...state, asked: what.id, ...more }, say: `${say} (${what.by})` })
  const thing = what.part ?? 'the app', part = what.part ?? '*'
  if (!ORDERS.includes(what.do)) return done({}, `nobody understands the order "${what.do}", so nothing changes`)
  if (what.do === 'pause') return done({ paused: [...new Set([...state.paused, part])] }, `${thing} is paused`)
  if (what.do === 'resume') {
    const line = state.lines.some(one => part === '*' || one === '*' || one === part)
    return done({ paused: part === '*' ? [] : state.paused.filter(p => p !== part), since: facts.now.toISOString(), ill: facts.now.toISOString() }, line ? `${thing} goes on once its line "paused" has left Git` : `${thing} goes on`)
  }
  if (what.do === 'run' && (state.main?.parts[part]?.kind !== 'job' || state.paused.some(one => one === '*' || one === part))) return done({}, `${thing} does not start: it is paused, or it is no job`)
  if (what.do === 'run') return done({ runs: { ...state.runs, [part]: { ...soon(facts.now), number: 0 } } }, `${part} starts by hand`)
  if (what.do === 'go-on') return done({ goOn: true }, 'the release goes on with few calls')
  if (what.do === 'retire') return done({ step: 'retired', paused: ['*'], open: false }, 'the app is closed and stopped, and its data is kept')
  if (state.next && UNDER_WAY.includes(state.step)) {
    const turn = back(state, facts, 'a person asked for it')
    return { ...turn, state: { ...turn.state, asked: what.id } }
  }
  const good = former(state)
  if (!good || state.step !== 'latest') return done({}, 'there is no earlier healthy version to go back to right now')
  // "gone-back": somebody already moved the calls in the cell itself, so nothing has to start and no call moves twice.
  const moved = what.do === 'gone-back'
  const turn = go(state, facts, moved ? 'returned' : 'returning', {
    next: good, share: moved ? 100 : 0, mainHasNext: false, workers: 'new', held: true, healthy: [good], refused: [...state.refused, state.main!.id].slice(-20), asked: what.id
  })
  return { ...turn, say: `${moved ? `every call went to ${good.version} by hand` : `${good.version} starts beside ${state.main!.version}, then every call goes to it`} (${what.by})` }
}

/** Two minutes from now, as five fields of cron in UTC. */
export function soon(now: Date): { once: string; asked: string } {
  const t = new Date(now.getTime() + 120_000)
  return { once: `${t.getUTCMinutes()} ${t.getUTCHours()} ${t.getUTCDate()} ${t.getUTCMonth() + 1} *`, asked: now.toISOString() }
}
