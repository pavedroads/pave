// What a release does next. It gets the state, the wish from Git and the facts, and gives the new state. It asks nobody.
import { former, linesOf, remember, sameVersion } from '../cells/cells.ts'
import type { Release, State } from '../cells/cells.ts'

/** Calls to one version. `slow`: the seconds in which 95 of 100 got their answer. */
export type Count = { all: number; bad: number; slow: number }
/** Both versions of one component since the step began, and in the last five minutes once the step is older than that. goal: seconds, from `within`. */
export type Calls = Record<string, { old: Count; fresh: Count; goal: number; lately?: { old: Count; fresh: Count } }>
export type Facts = {
  now: Date
  figures: boolean                                        // false: nothing came from this cluster for five minutes
  engine: boolean                                         // false: OpenRiti says nothing about this app, or can't reach its cluster
  mainReady: boolean                                      // the main line runs what it should run
  nextReady: boolean                                      // so does the second line
  shared: boolean                                         // every door has the shares of the state
  calls?: Calls                                           // by component. Missing: Prometheus did not answer just now
  blind?: number                                          // for how many seconds it has not answered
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
/** London time, as everywhere else. */
const clock = (at: number): string => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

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

/** How the old version did before it loses its calls: of 100 how many it failed, and in how many seconds it answered. */
function did(state: State, facts: Facts): Pick<State, 'was' | 'wasSlow'> {
  const had = Object.entries(facts.calls ?? {}).filter(([, { old }]) => old.all > 0)
  return {
    was: { ...state.was, ...Object.fromEntries(had.map(([name, { old }]) => [name, (100 * old.bad) / old.all])) },
    wasSlow: { ...state.wasSlow, ...Object.fromEntries(had.map(([name, { old }]) => [name, old.slow])) }
  }
}

/** Somebody goes back after a release had ended. Then the version in the second line is the good one, and it keeps every call. */
export const returns = (state: State): boolean => !!state.next && state.healthy[0]?.id === state.next.id
/** A release is on its way, and one person can end it: every call goes back to the old version. Pave asks this too, before it takes the wish down. */
export const canEnd = (state: State): boolean => !!state.next && !returns(state) && [...UNDER_WAY, 'settling', 'moving'].includes(state.step)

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
      return go(state, facts, 'closed', { main: wish }, `${wish.version} starts. Nobody can call it until it was healthy for ten minutes`)
    case 'closed': {
      if (state.main!.id !== wish.id) return go(state, facts, 'closed', { main: wish })
      const look = standing(state, facts, facts.mainReady, Infinity)
      // It is up since this look, so its ten minutes begin here, and everybody can read when they end.
      if (typeof look === 'object') return state.ill && !look.state.ill && !urgent(wish) ? { ...look, say: `${old} runs. It stays closed for ten minutes, until ${clock(facts.now.getTime() + TEN * 1000)}, and then it gets every call` } : look
      return age < TEN && !urgent(wish) ? { state } : go(state, facts, 'latest', { open: true, healthy: [state.main!] }, `${old} ${urgent(wish) ? 'came in while Pave was down, and is healthy' : 'was healthy for ten minutes'}. It is open now`)
    }

    case 'latest':
      if (wish.id === state.main!.id) return { state: state.held || state.refused.length > 0 ? { ...state, held: false, refused: [] } : resting(state, facts) }
      if (state.held && !urgent(wish)) return { state: sameVersion(wish, state.main!) ? { ...state, held: false } : resting(state, facts) }
      if (state.refused.includes(wish.id)) return { state: resting(state, facts) }
      if (facts.before.length > 0 && !urgent(wish)) return { state: resting(state, facts), say: `${wish.version} waits until the release of ${facts.before.join(' or ')} has ended` }
      return go(state, facts, 'starting', { next: wish, workers: 'one', held: false, was: {}, wasSlow: {} }, `${wish.version} starts beside ${old}`)
    case 'starting': {
      const look = standing(state, facts, facts.nextReady, TEN)
      if (look === 'lost') return back(state, facts, DOWN)
      if (look !== 'up') return look
      if (urgent(state.next!)) return go(state, facts, 'all', { share: 100, workers: 'new', ...did(state, facts) }, `${fresh} came in while Pave was down, and is healthy. It gets every call`)
      return facts.figures && facts.calls ? go(state, facts, 'ten', { share: 10 }, `${fresh} gets 10 of 100 calls`)
        : { state, say: `${fresh} is up, and waits: no figures arrive, so nobody could see whether it fails` }
    }

    case 'ten':
    case 'fifty':
    case 'all': {
      const look = watched(state, facts, facts.nextReady && facts.shared, FIVE)
      if (look !== 'up') return look
      if (!facts.calls && !urgent(state.next!)) return { state, say: (facts.blind ?? 0) > 60 ? BLIND : undefined }
      if (state.step === 'all') return age < HALF_HOUR ? { state } : go(state, facts, 'settling', { mainHasNext: true })
      const waits = changing(state).length > 0
      const calls = Object.values(facts.calls ?? {}).reduce((sum, c) => sum + c.fresh.all, 0)
      if (age < TEN) return { state }
      if (waits && calls < CALLS && !state.goOn) {
        return { state, say: age > DAY ? `${fresh} got fewer than ${CALLS} calls in a day. An approver has to say whether it goes on` : `${fresh} waits for calls: it got ${10 * Math.floor(calls / 10)} of the ${CALLS} that a step needs` }
      }
      return state.step === 'ten' && waits
        ? go(state, facts, 'fifty', { share: 50, workers: 'new', ...did(state, facts) }, `${fresh} gets 50 of 100 calls`)
        : go(state, facts, 'all', { share: 100, workers: 'new', ...did(state, facts) }, `${fresh} gets every call`)
    }

    // The second line has every call, and the first line changes to the same version. Its old programs stay until the new ones are up, so going back is as quick as before.
    case 'settling': {
      const waits = `${fresh} has every call, and the old copies change to it too`
      if (returns(state)) return facts.mainReady ? go(state, facts, 'moving', { share: 0 }) : { state, say: waits }
      const look = watched(state, facts, facts.mainReady && facts.nextReady, TEN)
      return look === 'up' ? go(state, facts, 'moving', { share: 0 }) : look.say ? look : { ...look, say: waits }
    }
    // Both lines run the new version, so it does not matter which one a call reaches.
    case 'moving':
      if (!facts.shared) return { state, say: age > FIVE ? `${fresh} runs in both lines, and the doors do not follow. OpenRiti may be silent` : undefined }
      return go(state, facts, 'latest', { main: state.next, next: null, mainHasNext: false, workers: 'old', healthy: remember(state.healthy, state.next!) }, `${fresh} is Latest`)

    // There were no figures. The old version has every call until they are back.
    case 'silent':
      return facts.figures && facts.nextReady ? go(state, facts, 'ten', { share: 10 }, `the figures are back, so ${fresh} starts again with 10 of 100 calls`) : { state }
    case 'back':
      if (facts.shared && facts.mainReady) return go(state, facts, 'latest', { next: null })
      return { state, say: age > FIVE ? `every call should be with ${old}, and its programs or its doors do not follow` : undefined }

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
const BLIND = 'Prometheus gives no answer, so nobody can see how the new version does. After five minutes of that every call goes back'

/** The new version has calls. When it does worse, when it falls, or when nobody can see how it does, the old one gets them back. */
function watched(state: State, facts: Facts, up: boolean, patience: number): 'up' | Turn {
  if (!facts.figures && !urgent(state.next!)) return go(state, facts, 'silent', { share: 0, workers: 'one', mainHasNext: false }, `no figures for five minutes, so every call goes to ${state.main!.version}`)
  const bad = facts.calls && passed(facts.now, state.since) >= LATE ? worse(facts.calls, state) : null
  if (bad) return back(state, facts, bad)
  const look = standing(state, facts, up, patience)
  return look === 'lost' ? back(state, facts, DOWN) : look
}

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

/** Every call goes to the old version at once, and this release does not start again by itself. From there nobody goes back further: the tables are those of the new version already, and only the version right before it has to work with them. */
function back(state: State, facts: Facts, why: string): Turn {
  const next = state.next!
  return go(state, facts, 'back', { share: 0, mainHasNext: false, workers: 'old', refused: [...state.refused, next.id].slice(-20), held: true, healthy: [state.main!] },
    `every call goes back to ${state.main!.version}, because ${why} (${next.version})`)
}

/**
 * Worse is what `design.md` says: at least 3 failed calls and more than twice the old version's share of them, or slower than the goal and one and a half times as slow as the old version.
 * 6 of 150 against 2 of 1,350 is worse, and so are 9 of 1,000 against none. One failed call is not.
 * The last five minutes count by themselves too. Otherwise half an hour of good calls would hide a version that begins to fail at its end.
 */
export function worse(calls: Calls, before: Pick<State, 'was' | 'wasSlow'>): string | null {
  for (const [name, { lately, goal, ...whole }] of Object.entries(calls)) for (const { old, fresh } of lately ? [whole, lately] : [whole]) {
    const now = fresh.all > 0 ? (100 * fresh.bad) / fresh.all : 0, share = old.all > 0 ? (100 * old.bad) / old.all : before.was[name] ?? 0
    if (fresh.bad >= 3 && now > 2 * share) return `${name} failed ${Math.round(fresh.bad)} of ${Math.round(fresh.all)} calls${old.all > 0 ? `, and the old one ${Math.round(old.bad)} of ${Math.round(old.all)}` : `, and the old one ${share.toFixed(1)} of 100 before`}`
    // An old version without calls has no time of its own any more, so its time from the step before counts.
    const time = old.all > 0 ? old.slow : before.wasSlow[name]
    if (fresh.all >= 50 && fresh.slow > goal && time !== undefined && fresh.slow > 1.5 * time) return `${name} needs ${fresh.slow.toFixed(2)} seconds for an answer, promised ${goal}, and the old one needed ${time.toFixed(2)}`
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
    // New doors or copies look like a fall for some seconds. The healthy time goes on meanwhile, and also while OpenRiti can't say how it is. But then the state says so.
    const now = facts.now.toISOString()
    if (facts.mainReady) return { state: state.ill || state.mute ? { ...state, ill: '', mute: false } : state }
    if (!facts.engine) return { state: state.mute ? state : { ...state, mute: true, ill: state.ill || now } }
    if (!state.ill || state.mute) return { state: { ...state, mute: false, ill: now } }
    return passed(facts.now, state.ill) < 60 ? { state } : go(state, facts, 'checking', {}, `${wish.version} is not healthy`)
  }
  if (!facts.mainReady) {
    // A run asked for by hand or by Pave takes the place of the job's own clock, and putting that back takes the cluster about a minute.
    const ran = Object.entries(state.runs).filter(([, run]) => run.number === 2 && run.once === '').map(([name]) => name).join(', ')
    return { state, say: ran && Object.values(state.runs).every(run => run.once === '') ? `${ran} ran twice, and both runs ended well. Its own clock comes back now` : undefined }
  }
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
  // Also while the first line takes the new version over: the old one is still there, or comes back within a minute.
  if (canEnd(state)) {
    const turn = back(state, facts, 'a person asked for it')
    return { ...turn, state: { ...turn.state, asked: what.id } }
  }
  if (state.step === 'back') return done({}, `every call goes back to ${state.main!.version} already`)
  if (returns(state)) return done({}, `it goes back to ${state.next!.version} already`)
  const good = former(state)
  if (!good || state.step !== 'latest') return done({}, 'there is no earlier healthy version to go back to right now')
  // "gone-back": somebody already moved the calls in the cell itself, so nothing has to start and no call moves twice.
  const moved = what.do === 'gone-back'
  const turn = go(state, facts, moved ? 'returned' : 'returning', {
    next: good, share: moved ? 100 : 0, mainHasNext: false, workers: 'new', held: true, healthy: [good], refused: [...state.refused, state.main!.id].slice(-20), asked: what.id
  })
  const which = sameVersion(good, state.main!) ? `${good.version} as it ran before the platform changed something` : good.version
  return { ...turn, say: `${moved ? `every call went to ${which} by hand` : `${which} starts beside ${state.main!.version}, then every call goes to it`} (${what.by})` }
}

/** Two minutes from now, as five fields of cron in UTC. */
export function soon(now: Date): { once: string; asked: string } {
  const t = new Date(now.getTime() + 120_000)
  return { once: `${t.getUTCMinutes()} ${t.getUTCHours()} ${t.getUTCDate()} ${t.getUTCMonth() + 1} *`, asked: now.toISOString() }
}
