// Plays releases against a clock of its own. Every test has the name of a scenario.
import { deepEqual, equal, match, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { firstState, linesOf, shareOf } from '../../cells/cells.ts'
import type { Release, State } from '../../cells/cells.ts'
import { ask, elsewhere, fromGit, production, worse } from '../releases.ts'
import type { Calls, Count, Facts, Turn } from '../releases.ts'

const release = (version: string, kinds: Record<string, string> = { api: 'answers', sender: 'worker' }): Release => ({
  id: version, version, image: `sha256:${version}`, record: `R-${version}`,
  parts: Object.fromEntries(Object.entries(kinds).map(([name, kind]) => [name, { kind, main: `${name}-${version}`, next: `${name}-next-${version}`, uses: [] }]))
})
const count = (all: number, bad = 0, slow = 0.1): Count => ({ all, bad, slow })

/** A small world: it says yes to everything, unless a test changes that. */
class World {
  now = Date.parse('2026-12-25T01:00:00Z'); said: string[] = []; steps: string[] = []
  state = firstState('2026-12-25T01:00:00Z')
  facts: Partial<Facts> = {}
  wish: Release
  constructor(wish: Release) { this.wish = wish }
  get(): Facts {
    return { now: new Date(this.now), figures: true, engine: true, mainReady: true, nextReady: true, shared: true, runs: {}, before: [], calls: { api: { old: count(1350, 2), fresh: count(250), goal: 0.5 } }, ...this.facts }
  }
  take({ state, say }: Turn): void {
    if (state.step !== this.state.step) this.steps.push(state.step)
    if (say && this.said.at(-1) !== say) this.said.push(say)
    this.state = state
  }
  /** Looks every ten seconds. */
  run(minutes: number, look: (state: State, wish: Release, facts: Facts) => Turn = production): this {
    for (let i = 0; i < minutes * 6; i++) { this.now += 10_000; this.take(look(this.state, this.wish, this.get())) }
    return this
  }
}
function latest(version = 'v1.0.0'): World {
  const world = new World(release(version)).run(12)
  equal(world.state.step, 'latest')
  world.steps = []; world.said = []
  return world
}

test('A first release is closed until it was healthy for ten minutes', () => {
  const world = new World(release('v1.0.0'))
  world.facts = { mainReady: false }
  world.run(20)
  equal(world.state.open, false)
  world.facts = {}
  world.run(9)
  equal(world.state.open, false)
  world.run(2)
  deepEqual([world.state.open, world.state.step, world.state.main!.version], [true, 'latest', 'v1.0.0'])
  deepEqual(world.said, ['v1.0.0 starts. Nobody can call it until it was healthy for ten minutes', 'v1.0.0 runs. It stays closed for ten minutes, until 01:30, and then it gets every call', 'v1.0.0 was healthy for ten minutes. It is open now'])
})

test('A good release goes 10, 50, 100 and is Latest after half an hour more', () => {
  const world = latest(), start = world.now
  world.wish = release('v1.1.0')
  const shares: [number, number][] = []
  while (world.state.main!.version !== 'v1.1.0') { world.run(1); const s = world.state.share; if (shares.at(-1)?.[1] !== s) shares.push([Math.round((world.now - start) / 60_000), s]) }
  deepEqual(world.steps, ['starting', 'ten', 'fifty', 'all', 'settling', 'moving', 'latest'])
  deepEqual(shares.map(([, share]) => share), [10, 50, 100, 0])
  ok(world.now - start >= 50 * 60_000 && world.now - start < 56 * 60_000)
  deepEqual([world.state.next, world.state.healthy.map(r => r.version)], [null, ['v1.1.0', 'v1.0.0']])
})

test('Worse than the old one', () => {
  const world = latest()
  world.wish = release('v1.1.0')
  world.run(5)
  equal(world.state.share, 10)
  world.facts = { calls: { api: { old: count(1350, 2), fresh: count(150, 6), goal: 0.5 } } }
  world.run(1)
  deepEqual([world.state.share, world.state.main!.version, world.state.next, world.state.held], [0, 'v1.0.0', null, true])
  match(world.said.at(-1)!, /goes back to v1.0.0, because api failed 6 of 150 calls, and the old one 2 of 1350/)
  world.facts = {}
  world.run(60)
  deepEqual([world.state.step, world.state.next], ['latest', null])          // it does not start again by itself
  world.wish = release('v1.0.0'); world.run(1)
  equal(world.state.held, false)                                                // Git names the version that runs
  world.wish = release('v1.1.1'); world.run(1)
  equal(world.state.next!.version, 'v1.1.1')
})

test('Few calls: the release waits, and after a day an approver has to say', () => {
  const world = latest()
  world.wish = release('v1.1.0')
  world.facts = { calls: { api: { old: count(500), fresh: count(40), goal: 0.5 } } }
  world.run(60)
  equal(world.state.share, 10)
  world.run(24 * 60)
  match(world.said.at(-1)!, /fewer than 200 calls in a day/)
  world.take(ask(world.state, { id: '1', do: 'go-on', by: 'marcus' }, world.get()))
  world.run(1)
  equal(world.state.share, 50)
  equal(world.state.goOn, false)                                                // the yes was for one step
})

test('An order that nobody understands changes nothing', () => {
  const world = latest()
  world.wish = release('v1.1.0'); world.run(3)
  const before = world.state
  world.take(ask(world.state, { id: 'x', do: 'stop' as 'pause', by: 'chloe' }, world.get()))
  deepEqual(world.state, { ...before, asked: 'x' })
  match(world.said.at(-1)!, /nobody understands the order "stop", so nothing changes/)
})

test('The figures stop', () => {
  const world = latest()
  world.wish = release('v1.1.0')
  world.run(15)
  equal(world.state.share, 50)
  world.facts = { figures: false }
  world.run(1)
  deepEqual([world.state.step, world.state.share, world.state.workers], ['silent', 0, 'one'])
  world.facts = {}
  world.run(1)
  deepEqual([world.state.step, world.state.share, world.state.held], ['ten', 10, false])
})

test('Its programs fall three times, or stay down for five minutes: it goes back', () => {
  for (const down of [[1, 1, 1], [6]]) {
    const world = latest()
    world.wish = release('v1.1.0')
    world.run(3)
    for (const minutes of down) { world.facts = { nextReady: false }; world.run(minutes); world.facts = {}; world.run(1) }
    deepEqual([world.state.share, world.state.held, world.state.next], [0, true, null])
  }
})

test('A new worker runs alone beside the old ones for ten minutes, then the rest follow', () => {
  const app = (version: string) => release(version, { sender: 'worker' })
  const world = new World(app('v1')).run(12)
  world.wish = app('v2'); world.facts = { calls: {} }
  world.run(2)
  deepEqual([world.state.workers, linesOf(world.state, 'sender').main, linesOf(world.state, 'sender').next], ['one', 'sender-v1', 'sender-next-v2'])
  world.run(11)
  deepEqual([world.state.workers, linesOf(world.state, 'sender').main, linesOf(world.state, 'sender').next], ['new', 'sender-v2', undefined])
})

test('03:12', () => {
  const world = latest()
  world.wish = release('v1.1.0')
  world.run(3)
  world.take(ask(world.state, { id: 'a', do: 'rollback', by: 'chloe' }, world.get()))
  deepEqual([world.state.share, world.state.held], [0, true])
  world.run(1); world.wish = release('v1.0.0'); world.run(1); world.wish = release('v1.2.0'); world.run(60)
  equal(world.state.main!.version, 'v1.2.0')
  world.steps = []
  const start = world.now
  world.take(ask(world.state, { id: 'b', do: 'rollback', by: 'chloe' }, world.get()))
  while (world.state.share !== 100) world.run(0.5)
  ok(world.now - start < 5 * 60_000)
  equal(world.state.next!.version, 'v1.0.0')
  world.run(5)
  deepEqual([world.state.main!.version, world.state.held, world.state.refused.at(-1)], ['v1.0.0', true, 'v1.2.0'])
  equal(world.steps.at(-1), 'latest')
})

test('OpenRiti says nothing for half an hour: the shares stay, and then the release goes on', () => {
  const world = latest()
  world.wish = release('v1.1.0'); world.run(5)
  equal(world.state.step, 'ten')
  world.facts = { engine: false, shared: false, nextReady: false }; world.run(30)
  deepEqual([world.state.step, world.state.share], ['ten', 10])
  match(world.said.at(-1)!, /OpenRiti says nothing/)
  world.facts = { shared: false }; world.run(4)
  world.facts = {}; world.run(9)
  equal(world.state.share, 10)
  world.run(2)
  equal(world.state.share, 50)
})

test('A version that did worse may try again, once Git named the version that runs', () => {
  const world = latest()
  world.wish = release('v1.1.0'); world.run(2)
  world.facts = { calls: { api: { old: count(1350, 2), fresh: count(150, 6), goal: 0.5 } } }; world.run(2)
  deepEqual([world.state.held, world.state.step], [true, 'latest'])
  world.facts = {}; world.run(30)
  equal(world.state.step, 'latest')
  world.wish = release('v1.0.0'); world.run(1)
  deepEqual([world.state.held, world.state.refused], [false, []])
  world.wish = release('v1.1.0'); world.run(1)
  equal(world.state.next!.version, 'v1.1.0')
})

test('Somebody went back in the cell itself: no call moves twice', () => {
  const world = latest()
  world.wish = release('v1.1.0'); world.run(60)
  equal(world.state.main!.version, 'v1.1.0')
  world.steps = []
  world.take(ask(world.state, { id: 'h', do: 'gone-back', by: 'chloe' }, world.get()))
  deepEqual([world.state.share, world.state.next!.version, world.state.held], [100, 'v1.0.0', true])
  world.run(4)
  deepEqual([world.steps, world.state.main!.version, world.state.share], [['returned', 'settling', 'moving', 'latest'], 'v1.0.0', 0])
})

test('The version before does not start: every call stays where it is', () => {
  const world = latest()
  world.wish = release('v1.1.0'); world.run(60)
  world.facts = { nextReady: false }
  world.take(ask(world.state, { id: 'b', do: 'rollback', by: 'chloe' }, world.get()))
  world.run(12)
  deepEqual([world.state.step, world.state.main!.version, world.state.share, world.state.next], ['latest', 'v1.1.0', 0, null])
})

test('Between two releases the state says since when something is down', () => {
  const world = latest()
  equal(world.state.ill, '')
  world.facts = { mainReady: false }; world.run(1)
  const since = world.state.ill
  ok(Date.parse(since) > 0)
  world.run(5)
  deepEqual([world.state.step, world.state.ill], ['latest', since])
  world.facts = { mainReady: false, engine: false }; world.run(1)
  equal(world.state.ill, since)
  world.facts = {}; world.run(1)
  equal(world.state.ill, '')
})

test('A component that did not change keeps all its calls', () => {
  const world = latest()
  const next = release('v1.1.0'); next.parts.api = world.state.main!.parts.api
  world.state = { ...world.state, next, share: 50, step: 'fifty' }
  deepEqual([shareOf(world.state, 'api'), linesOf(world.state, 'api').next, linesOf(world.state, 'sender').changes], [0, undefined, true])
})

const brought = (version: string): Release => ({ ...release(version), record: 'none' })

test('A version that the owners brought in while Pave was down gets every call once it is healthy', () => {
  const world = latest()
  world.wish = brought('v1.1.0'); world.facts = { nextReady: false, figures: false }
  world.run(3)
  deepEqual([world.state.step, world.state.share], ['starting', 0])
  world.facts = { figures: false }; world.run(1)
  deepEqual([world.steps, world.state.share], [['starting', 'all'], 100])                                    // also without figures
  world.run(33)
  deepEqual([world.state.step, world.state.main!.version], ['latest', 'v1.1.0'])
  const first = new World(brought('v1.0.0')).run(1)
  deepEqual([first.state.step, first.state.open], ['latest', true])
})

test('The owners do not wait for a release under way, nor for Pave to put Git right', () => {
  const world = latest()
  world.wish = release('v1.1.0'); world.run(15)
  equal(world.state.share, 50)
  world.wish = brought('v1.2.0'); world.run(1)
  match(world.said.join(), /every call goes back to v1.0.0, because the owners brought in v1.2.0/)
  world.run(1)
  deepEqual([world.state.next!.version, world.state.share], ['v1.2.0', 100])
  world.facts = { calls: { api: { old: count(0), fresh: count(150, 60), goal: 0.5 } } }; world.run(2)
  deepEqual([world.state.main!.version, world.state.held], ['v1.0.0', true])                                   // it does worse, so it goes back like any other
  world.facts = {}; world.wish = brought('v1.3.0'); world.run(2)
  deepEqual([world.state.next!.version, world.state.share], ['v1.3.0', 100])
})

test('The old one failed more than what the owners brought in: it stays', () => {
  const world = latest()
  world.wish = brought('v1.1.0'); world.facts = { calls: { api: { old: count(300, 60), fresh: count(0), goal: 0.5 } } }; world.run(0.5)
  equal(world.state.was.api, 20)
  world.facts = { calls: { api: { old: count(0), fresh: count(300, 15), goal: 0.5 } } }; world.run(10)
  deepEqual([world.state.step, world.state.share], ['all', 100])
})

test('Figures are late, so nobody looks at them in the first 45 seconds of a step', () => {
  const world = latest()
  world.wish = release('v1.1.0'); world.run(0.5)
  equal(world.state.step, 'ten')
  world.facts = { calls: { api: { old: count(1350, 2), fresh: count(150, 6), goal: 0.5 } } }; world.run(0.5)
  equal(world.state.share, 10)
  world.run(0.5)
  equal(world.state.share, 0)
})

test('What waits says why', () => {
  const world = latest()
  world.wish = release('v1.1.0'); world.facts = { calls: { api: { old: count(500), fresh: count(87), goal: 0.5 } } }; world.run(12)
  equal(world.said.at(-1), 'v1.1.0 waits for calls: it got 80 of the 200 that a step needs')
})

test('While the line "paused" stands in Git, nothing starts it, and when it goes, it goes on', () => {
  const world = latest(), git = (...lines: string[]) => { world.state = fromGit(world.state, lines, new Date(world.now)) }
  const before = world.state
  git(); equal(world.state, before)
  world.take(ask(world.state, { id: '1', do: 'pause', part: 'sender', by: 'chloe' }, world.get()))              // at once, and the line follows
  git('sender'); git('sender')
  world.take(ask(world.state, { id: '2', do: 'resume', part: 'sender', by: 'leila' }, world.get()))
  match(world.said.at(-1)!, /once its line "paused" has left Git/)
  git('sender')
  deepEqual([world.state.paused, world.state.lines], [['sender'], ['sender']])
  world.wish = release('v1.1.0'); world.run(60)
  deepEqual([world.state.main!.version, world.state.paused], ['v1.1.0', ['sender']])                           // a new version keeps it
  git(); deepEqual([world.state.paused, world.state.ill], [[], new Date(world.now).toISOString()])
  world.take(ask(world.state, { id: '3', do: 'pause', part: 'api', by: 'chloe' }, world.get()))
  git('*'); git(); deepEqual(world.state.paused, ['api'])                                                       // nobody took this one back
  git('*'); world.take(ask(world.state, { id: '4', do: 'retire', by: 'chloe' }, world.get()))
  git(); deepEqual(world.state.paused, ['*'])                                                                    // what was retired never starts
})

test('What is paused in staging proves nothing, so it does not count as healthy', () => {
  const world = new World(release('v1.1.0', { api: 'answers', file: 'job' })), order = (id: string, what: 'pause' | 'resume' | 'run', part?: string) => world.take(ask(world.state, { id, do: what, part, by: 'chloe' }, world.get()))
  order('1', 'pause', 'api')
  world.facts = { runs: { file: 'good' } }; world.run(10, elsewhere)
  equal(world.state.step, 'checking')
  order('2', 'resume', 'api'); world.run(1, elsewhere)
  equal(world.state.step, 'healthy')
  for (const part of [undefined, 'file']) {
    order(`3${part}`, 'pause', part); world.run(40, elsewhere)
    equal(world.state.step, 'checking')
    order(`4${part}`, 'resume', part); world.run(1, elsewhere)
    ok(world.state.step === 'healthy' && world.now - Date.parse(world.state.since) < 60_000)                    // its thirty minutes start again
  }
  const runs = world.state.runs
  order('5', 'pause', 'file'); order('6', 'run', 'file')
  match(world.said.at(-1)!, /file does not start: it is paused/)
  order('7', 'run', 'api')
  match(world.said.at(-1)!, /api does not start/)
  deepEqual(world.state.runs, runs)
})

test('A paused app stays where it is', () => {
  const world = latest()
  world.wish = release('v1.1.0'); world.run(3)
  world.take(ask(world.state, { id: 'p', do: 'pause', by: 'leila' }, world.get()))
  world.run(60)
  deepEqual([world.state.step, world.state.paused], ['ten', ['*']])
  world.take(ask(world.state, { id: 'r', do: 'resume', by: 'leila' }, world.get()))
  world.run(5)
  equal(world.state.step, 'ten')
  world.run(6)
  equal(world.state.step, 'fifty')
})

test('In staging a job runs twice before the version is healthy', () => {
  const world = new World(release('v1', { 'payout-file': 'job' }))
  world.run(1, elsewhere)
  deepEqual([world.state.runs['payout-file'].number, world.state.runs['payout-file'].once], [1, '2 1 25 12 *'])
  world.facts = { runs: { 'payout-file': 'going' } }; world.run(5, elsewhere)
  world.facts = { runs: { 'payout-file': 'good' } }; world.run(0.2, elsewhere)
  equal(world.state.runs['payout-file'].number, 2)
  world.run(0.4, elsewhere)
  deepEqual([world.state.step, world.state.runs['payout-file'].once], ['healthy', ''])
  // Seen in staging: both runs had ended, and for 86 seconds nobody could say what the version still waits for.
  const slow = new World(release('v1', { 'payout-file': 'job' })).run(1, elsewhere), good = { runs: { 'payout-file': 'good' as const } }
  slow.facts = good; slow.run(0.2, elsewhere); slow.facts = { ...good, mainReady: false }; slow.run(1, elsewhere)
  deepEqual([slow.state.step, slow.said.at(-1)], ['checking', 'payout-file ran twice, and both runs ended well. Its own clock comes back now'])
  slow.facts = good; slow.run(0.2, elsewhere); equal(slow.state.step, 'healthy')
  world.wish = release('v2', { 'payout-file': 'job' }); world.facts = {}; world.run(1, elsewhere)
  world.facts = { runs: { 'payout-file': 'bad' } }; world.run(1, elsewhere)
  equal(world.state.step, 'unhealthy')
  world.facts = {}; world.run(30, elsewhere)
  equal(world.state.step, 'unhealthy')
})

test('Healthy time goes on while doors or copies change, and starts again after a real fall', () => {
  const world = new World(release('v1')).run(1, elsewhere), since = world.state.since
  equal(world.state.step, 'healthy')
  world.facts = { mainReady: false }; world.run(0.5, elsewhere)
  world.facts = {}; world.run(20, elsewhere)
  deepEqual([world.state.step, world.state.since], ['healthy', since])
  world.facts = { mainReady: false }; world.run(2, elsewhere)
  equal(world.state.step, 'checking')
  world.facts = {}; world.run(1, elsewhere)
  equal(world.state.step, 'healthy')
  ok(world.state.since > since)
})

test('OpenRiti says nothing about staging for a while: what was healthy still is', () => {
  const world = new World(release('v1')).run(1, elsewhere), since = world.state.since
  world.facts = { mainReady: false, engine: false }; world.run(20, elsewhere)
  deepEqual([world.state.step, world.state.since], ['healthy', since])
  world.facts = { mainReady: false }; world.run(2, elsewhere)                  // it answers again, and the program is down
  equal(world.state.step, 'checking')
})

test('One failed call is not worse, and slow is worse only beside the old one and the promise', () => {
  const calls = (old: Count, fresh: Count): Calls => ({ api: { old, fresh, goal: 0.5 } }), before = { was: {}, wasSlow: {} }
  equal(worse(calls(count(1350), count(20, 1)), before), null)
  equal(worse(calls(count(1000, 50), count(200, 11)), before), null)
  equal(worse(calls(count(1000, 0, 0.6), count(200, 0, 0.7)), before), null)
  match(worse(calls(count(1000, 0, 0.2), count(200, 0, 0.7)), before)!, /0.70 seconds/)
  match(worse(calls(count(0), count(300, 30)), { ...before, was: { api: 0.1 } })!, /failed 30 of 300 calls, and the old one 0.1 of 100 before/)
})

test('9 failed calls of 1,000 are worse than none of 9,000: an app that promises 99.9% may fail one', () => {
  match(worse({ api: { old: count(9000), fresh: count(1000, 9), goal: 0.5 } }, { was: {}, wasSlow: {} })!, /failed 9 of 1000 calls, and the old one 0 of 9000/)
  const world = latest()
  world.wish = release('v1.1.0'); world.facts = { calls: { api: { old: count(9000), fresh: count(1000, 9), goal: 0.5 } } }; world.run(3)
  deepEqual([world.state.main!.version, world.state.held], ['v1.0.0', true])
})

test('It begins to fail in minute 24 of the half hour with every call: it goes back within five minutes', () => {
  const world = until('all'), began = Date.parse(world.state.since) + 24 * 60_000
  /** What stands in the figures about so many minutes: 500 calls a minute, and since minute 24 every 25th fails. */
  const counted = (minutes: number) => ({ old: count(0), fresh: count(500 * minutes, 20 * Math.max(0, Math.min(minutes, (world.now - began) / 60_000))) })
  while (world.state.step === 'all') {
    const age = (world.now - Date.parse(world.state.since)) / 60_000
    world.facts = { calls: { api: { ...counted(age), goal: 0.5, ...(age > 5 ? { lately: counted(5) } : {}) } } }
    world.run(0.1)
  }
  deepEqual([world.state.step, world.state.main!.version], ['back', 'v1.0.0'])
  ok(world.now - began < 5 * 60_000)
})

test('Slower than the goal and faster than the old one: it stays, also when the old one has no call any more', () => {
  const world = latest(), old = { old: count(1350, 40, 0.6), goal: 0.5 }
  world.wish = release('v1.0.1'); world.facts = { calls: { api: { ...old, fresh: count(250, 0, 0.55) } } }
  while (world.state.step !== 'all') world.run(0.1)
  world.facts = { calls: { api: { old: count(0, 0, 0), fresh: count(250, 0, 0.55), goal: 0.5 } } }; world.run(2)
  deepEqual([world.state.step, world.state.wasSlow], ['all', { api: 0.6 }])
  world.facts = { calls: { api: { old: count(0, 0, 0), fresh: count(250, 0, 0.95), goal: 0.5 } } }; world.run(1)
  match(world.said.join(), /needs 0.95 seconds for an answer, promised 0.5, and the old one needed 0.60/)
})

/** A release of v1.1.0 as far as this step. */
function until(step: string): World {
  const world = latest()
  world.wish = release('v1.1.0')
  while (world.state.step !== step) world.run(0.1)
  return world
}

test('One person goes back while the first line takes the new version over', () => {
  for (const step of ['settling', 'moving']) {
    const world = until(step)
    world.facts = { mainReady: false, shared: false }; world.run(1)
    equal(world.state.step, step)
    world.take(ask(world.state, { id: 'x', do: 'rollback', by: 'chloe' }, world.get()))
    deepEqual([world.state.step, world.state.share, linesOf(world.state, 'api').main, linesOf(world.state, 'sender').main, world.state.asked], ['back', 0, 'api-v1.0.0', 'sender-v1.0.0', 'x'])
    world.facts = {}; world.run(1)
    deepEqual([world.state.step, world.state.main!.version, world.state.next, world.state.held, world.state.refused], ['latest', 'v1.0.0', null, true, ['v1.1.0']])
  }
})

test('The first line cannot start the new version: it says what it waits for, and after ten minutes every call goes back', () => {
  const world = until('settling')
  world.facts = { mainReady: false }; world.run(9)
  deepEqual([world.state.step, world.said.at(-1)], ['settling', 'every call is with v1.1.0, and its first line changes to it too'])
  world.run(2)
  match(world.said.at(-1)!, /every call goes back to v1.0.0, because its programs do not stay up/)
  world.facts = {}; world.run(1)
  deepEqual([world.state.step, world.state.main!.version, world.state.next], ['latest', 'v1.0.0', null])
  const fails = until('settling')
  fails.facts = { mainReady: false, calls: { api: { old: count(0), fresh: count(500, 20), goal: 0.5 } } }; fails.run(1)
  equal(fails.state.step, 'back')                                              // and it is still compared
  const blind = until('settling')
  blind.facts = { mainReady: false, figures: false }; blind.run(1)
  deepEqual([blind.state.step, blind.state.share, linesOf(blind.state, 'api').main], ['silent', 0, 'api-v1.0.0'])
})

test('Somebody went back after a release: the good version keeps every call, however long its first line needs', () => {
  const world = latest()
  world.wish = release('v1.1.0'); world.run(60)
  const order = (id: string) => world.take(ask(world.state, { id, do: 'rollback', by: 'chloe' }, world.get()))
  order('b')
  while (world.state.step !== 'settling') world.run(0.1)
  world.facts = { mainReady: false, figures: false, calls: { api: { old: count(0), fresh: count(500, 50), goal: 0.5 } } }; world.run(30)
  order('c')
  match(world.said.at(-1)!, /it goes back to v1.0.0 already/)
  deepEqual([world.state.step, world.state.next!.version, world.state.share, world.state.asked], ['settling', 'v1.0.0', 100, 'c'])
  world.facts = {}; world.run(2)
  deepEqual([world.state.step, world.state.main!.version], ['latest', 'v1.0.0'])
})

test('The platform changes something about today\'s version: going back still leads to the version before', () => {
  /** The same version and image with other content, as after a change of a type or of the store of images. */
  const again = (version: string): Release => ({ ...release(version), id: `${version} again`, parts: release(`${version} again`).parts })
  const order = (world: World) => world.take(ask(world.state, { id: 'b', do: 'rollback', by: 'chloe' }, world.get()))
  const world = latest()
  world.wish = release('v1.1.0'); world.run(60); world.wish = again('v1.1.0'); world.run(60)
  deepEqual([world.state.main!.id, world.state.healthy.map(r => r.id)], ['v1.1.0 again', ['v1.1.0 again', 'v1.0.0', 'v1.1.0']])
  order(world)
  equal(world.state.next!.version, 'v1.0.0')
  const only = latest()                                                         // there never was another version
  only.wish = again('v1.0.0'); only.run(60); order(only)
  deepEqual([only.state.next!.id, only.said.at(-1)], ['v1.0.0', 'v1.0.0 as it ran before the platform changed something starts beside v1.0.0, then every call goes to it (chloe)'])
})

test('Prometheus does not answer for a while: nothing moves on, and nobody calls that "too few calls"', () => {
  const world = until('ten')
  world.facts = { calls: undefined, blind: 30 }; world.run(12)
  deepEqual([world.state.step, world.said.at(-1)], ['ten', 'v1.1.0 gets 10 of 100 calls'])
  world.facts = { calls: undefined, blind: 90 }; world.run(0.1)
  match(world.said.at(-1)!, /Prometheus gives no answer/)
  world.facts = { calls: undefined, figures: false }; world.run(0.1)
  deepEqual([world.state.step, world.state.share], ['silent', 0])
})
