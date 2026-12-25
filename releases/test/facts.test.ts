import { deepEqual, equal, match, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { placeOf, wishOf } from '../../cells/cells.ts'
import type { State, Thing } from '../../cells/cells.ts'
import { callsOf, figuresCome, runOf, standingOf } from '../facts.ts'
import type { Seen } from '../facts.ts'
import { worse } from '../releases.ts'
import { cellNamespace } from '../../cells/names.ts'
import { Counters, answer } from './promql.ts'
import { frozen, refunds, running } from '../../cells/test/world.ts'

const old = refunds({}, '1'), cell = refunds({}, '2')
const state: State = { ...running(old), next: frozen(cell), step: 'ten', share: 10, workers: 'one', since: '2026-12-25T01:00:00Z' }
const wish = wishOf(cell, frozen(cell), placeOf(cell))
const said = (type: string, generation = 2) => ({ type, status: 'True', observedGeneration: generation })

/** The platform cluster, when everything is as the state says. */
function world(): Seen {
  const seen: Seen = { bindings: new Map(), doors: new Map(), rendered: new Map() }
  const add = (name: string, releaseName: string) => {
    seen.bindings.set(name, { apiVersion: '', kind: '', metadata: { name, uid: name, generation: 2 }, spec: { releaseName }, status: { conditions: [said('Ready')] } })
    seen.rendered.set(name, { apiVersion: '', kind: '', metadata: { name, generation: 2 }, status: { conditions: [said('ResourcesApplied')], resources: [{ kind: 'Deployment', healthStatus: 'Healthy' }] } })
  }
  for (const part of ['api', 'sender']) { add(`refunds-${part}-production`, frozen(old).parts[part].main); add(`refunds-${part}-next-production`, frozen(cell).parts[part].next) }
  for (const door of ['refunds-api', 'refunds-api-card-processor']) {
    seen.doors.set(`${door}-production`, { apiVersion: '', kind: '', metadata: { name: door, generation: 2 }, spec: { backendOverrides: [{ name: 'main', weight: 90 }, { name: 'next', weight: 10 }] }, status: { conditions: [said('Ready')] } })
  }
  return seen
}

test('Everything is up only when OpenRiti says it about the release that runs now', () => {
  deepEqual(standingOf(state, wish, world()), { engine: true, mainReady: true, nextReady: true, shared: true })
  const spoil = (change: (seen: Seen) => void) => { const seen = world(); change(seen); return standingOf(state, wish, seen) }
  equal(spoil(s => { s.bindings.get('refunds-api-next-production')!.spec.releaseName = 'another' }).nextReady, false)
  equal(spoil(s => { s.bindings.get('refunds-api-next-production')!.metadata.generation = 3 }).nextReady, false)
  equal(spoil(s => { s.rendered.get('refunds-sender-next-production')!.metadata.generation = 3 }).nextReady, false)          // Ready is about the one before
  equal(spoil(s => { s.rendered.get('refunds-api-production')!.status.resources[0].healthStatus = 'Degraded' }).mainReady, false)
  equal(spoil(s => { s.doors.get('refunds-api-production')!.spec.backendOverrides[1].weight = 0 }).shared, false)
  equal(spoil(s => { s.doors.delete('refunds-api-card-processor-production') }).shared, false)
})

test('A program that is down and an OpenRiti that is silent are not the same', () => {
  const spoil = (change: (seen: Seen) => void) => { const seen = world(); change(seen); return standingOf(state, wish, seen).engine }
  equal(spoil(s => { s.rendered.get('refunds-api-production')!.status.resources[0].healthStatus = 'Degraded' }), true)
  equal(spoil(s => { s.bindings.get('refunds-api-next-production')!.metadata.generation = 3 }), false)                       // not looked at yet
  equal(spoil(s => { s.doors.get('refunds-api-production')!.metadata.generation = 3 }), false)
  equal(spoil(s => { s.rendered.get('refunds-api-production')!.metadata.generation = 3 }), false)                            // not written into the app's cluster yet
  equal(spoil(s => { s.rendered.get('refunds-api-production')!.status.conditions = [{ type: 'ResourcesApplied', status: 'False', reason: 'ApplyFailed', observedGeneration: 2 }] }), false)  // the link is broken
})

test('A paused job does not hold up a release', () => {
  const seen = world()
  seen.bindings.get('refunds-sender-production')!.status = {}
  equal(standingOf(state, wish, seen).mainReady, false)
  equal(standingOf({ ...state, paused: ['sender'] }, wish, seen).mainReady, true)
})

test('The questions name both lines, the time of the step, and the end that counts', async () => {
  const asked: string[] = []
  const answers: [string, number][][] = [[['refunds-api', 1350], ['refunds-api-next', 150]], [['refunds-api', 2], ['refunds-api-next', 6]], [['refunds-api', 2]], [], [['refunds-api-next', 4]], [['refunds-api', 0.2], ['refunds-api-next', NaN]]]
  const calls = await callsOf(state, wish, new Date('2026-12-25T01:05:00Z'), async query => {
    asked.push(query)
    return answers[asked.length - 1].map(([line, value]) => ({ labels: { line }, value }))
  })
  deepEqual(calls, { api: { old: { all: 1350, bad: 2, slow: 0.2 }, fresh: { all: 154, bad: 10, slow: 0 }, goal: 0.5 } })
  match(asked[0], /destination_pod=~"\(refunds-api\|refunds-api-next\)-\[a-z0-9\]\+-\[a-z0-9\]\{5\}"/)
  match(asked[0], /offset 300s/)
  deepEqual(asked.map(question => /reporter="(server|client)"|(envoy)/.exec(question)!.slice(1).join('')), ['server', 'server', 'server', 'client', 'envoy', 'server'])
  match(asked[4], new RegExp(`envoy_cluster_name=~"${cellNamespace('refunds', 'production')}/\\(refunds-api\\|refunds-api-next\\)_`))
  const name = new RegExp('^(.+)-[a-z0-9]+-[a-z0-9]{5}$')
  deepEqual(['refunds-api-7d4b9c-x2x4z', 'refunds-api-next-7d4b9c-x2x4z'].map(pod => pod.match(name)![1]), ['refunds-api', 'refunds-api-next'])
})

/** What the controller would know five minutes into the step, when Prometheus reads these counters once a minute. */
async function counted(before: (c: Counters) => void, after: (c: Counters) => void) {
  const start = Date.parse(state.since) / 1000, counters = new Counters(cellNamespace('refunds', 'production'))
  before(counters); for (const minute of [-2, -1, 0]) counters.read(start + minute * 60)
  after(counters); for (const minute of [1, 2, 3, 4, 5]) counters.read(start + minute * 60)
  const { api } = await callsOf(state, wish, new Date((start + 310) * 1000), async query => answer(query, [...counters.series.values()], start + 310))
  return { old: [api.old.all, api.old.bad], fresh: [api.fresh.all, api.fresh.bad] }
}
const OLD = 'refunds-api-7d4b9c-x2x4z', NEW = 'refunds-api-next-5f6c7d-q8w9r'

test('Every call counts once, wherever the two programs run', async () => {
  deepEqual(await counted(() => {}, c => {
    c.calls(OLD, 900); c.calls(OLD, 703, { from: 'app on the same node' }); c.calls(OLD, 500, { from: 'gateway' })
    c.calls(NEW, 100); c.calls(NEW, 301, { from: 'app on the same node' }); c.calls(NEW, 50, { from: 'gateway' })
  }), { old: [2103, 0], fresh: [451, 0] })
})

test('A call that fails counts once, and one that never gets an answer counts too', async () => {
  deepEqual(await counted(() => {}, c => {
    c.calls(OLD, 1000)
    c.calls(NEW, 90, { from: 'app on the same node' }); c.calls(NEW, 4, { from: 'app on the same node', status: '500' }); c.calls(NEW, 6, { hangs: true }); c.calls(NEW, 3, { from: 'gateway', status: '503' })
  }), { old: [1000, 0], fresh: [103, 13] })
})

test('A call that the caller gave up counts as a failed one, though nobody ever answered it', async () => {
  deepEqual(await counted(c => c.sentOn(OLD, 8), c => {
    c.calls(OLD, 900); c.sentOn(OLD, 1)
    c.calls(NEW, 90); c.sentOn(NEW, 7); c.calls(NEW, 2, { status: '500' }); c.calls(NEW, 1, { hangs: true })
    c.sentOn(NEW, 3, { open: 3 })                                                                                       // nobody knows yet how these end
  }), { old: [901, 1], fresh: [100, 10] })
})

test('A page that never answers its visitors counts as a failed call, once the gateway gave up on it', async () => {
  deepEqual(await counted(c => c.calls(OLD, 2, { from: 'gateway', hangs: true }), c => {
    c.calls(OLD, 900, { from: 'gateway' }); c.calls(OLD, 1, { from: 'gateway', hangs: true })
    c.calls(NEW, 40, { from: 'gateway' }); c.calls(NEW, 1, { from: 'gateway', status: '500' }); c.calls(NEW, 9, { from: 'gateway', hangs: true })
  }), { old: [901, 1], fresh: [50, 10] })
})

test('The figures stay right when the gateway stands on the node of the program', async () => {
  deepEqual(await counted(() => {}, c => {
    c.calls(NEW, 200, { from: 'gateway on the same node' }); c.calls(NEW, 100); c.calls(NEW, 8, { hangs: true })
  }), { old: [0, 0], fresh: [308, 8] })
})

test('Only the calls of this step count, and a new program counts from its first call', async () => {
  deepEqual(await counted(c => { c.calls(OLD, 5000); c.calls(OLD, 70, { status: '500' }) }, c => { c.calls(OLD, 200); c.calls(NEW, 3, { status: '500' }) }), { old: [200, 0], fresh: [3, 3] })
})

test('While the new one starts, the last five minutes say how the old one does', async () => {
  const start = Date.parse(state.since) / 1000, counters = new Counters(cellNamespace('refunds', 'production'))
  for (let minute = -9; minute <= 0; minute++) { counters.calls(OLD, 80); counters.calls(OLD, 20, { status: '500' }); counters.read(start + minute * 60) }
  const { api } = await callsOf({ ...state, step: 'starting' }, wish, new Date((start + 20) * 1000), async query => answer(query, [...counters.series.values()], start + 20))
  deepEqual([api.old.all, api.old.bad, api.fresh.all], [500, 100, 0])
})

test('The time of 95 of 100 calls comes from the steps of the counter', async () => {
  const start = Date.parse(state.since) / 1000, cell = cellNamespace('refunds', 'production')
  const step = (le: string, value: number) => ({ labels: { __name__: 'hubble_http_request_duration_seconds_bucket', destination_namespace: cell, destination_pod: NEW, reporter: 'server', le }, points: [[start + 60, value]] as [number, number][] })
  const { api } = await callsOf(state, wish, new Date((start + 60) * 1000), async query => answer(query, [step('0.1', 80), step('0.5', 100), step('+Inf', 100)], start + 60))
  equal(api.fresh.slow.toFixed(3), '0.400')
})

test('Figures come when every node was heard in the last five minutes', async () => {
  const node = (instance: string, points: [number, number][]) => ({ labels: { __name__: 'up', job: 'hubble-metrics', cluster: 'production', instance }, points })
  const come = (...nodes: ReturnType<typeof node>[]) => figuresCome('production', async query => answer(query, nodes, 1000))
  equal(await come(node('a', [[990, 1]]), node('b', [[800, 1], [990, 0]])), true)
  equal(await come(node('a', [[990, 1]]), node('b', [[800, 0], [990, 0]])), false)
  equal(await come(node('a', [[600, 1]])), false)
})

test('A job is healthy when it ended well in its time, not when it started', () => {
  const now = new Date('2026-12-25T03:20:00Z'), asked = '2026-12-25T02:28:00Z', start = '2026-12-25T02:30:00Z'
  const run = (cron?: any, at = now) => runOf(at, asked, 45 * 60, cron)
  equal(run({ lastScheduleTime: start, active: [{}] }, new Date('2026-12-25T02:50:00Z')), 'going')
  equal(run({ lastScheduleTime: start, active: [{}] }), 'bad')                                                      // still running after its time
  equal(run({ lastScheduleTime: start, lastSuccessfulTime: '2026-12-25T02:41:00Z' }), 'good')
  equal(run({ lastScheduleTime: start, lastSuccessfulTime: '2026-12-25T03:18:00Z' }), 'bad')                        // well, but too late
  equal(run({ lastScheduleTime: start }, new Date('2026-12-25T02:35:00Z')), 'bad')                                  // it ended, and not well
  equal(run({ lastScheduleTime: '2026-12-24T02:30:00Z', lastSuccessfulTime: '2026-12-24T02:31:00Z' }, new Date('2026-12-25T02:29:00Z')), 'going')      // that was the run before
})

test('After five minutes of a step, the last five minutes are counted by themselves too', async () => {
  const start = Date.parse(state.since) / 1000, counters = new Counters(cellNamespace('refunds', 'production')), end = start + 26 * 60 + 10
  for (let minute = 1; minute <= 26; minute++) { counters.calls(NEW, minute > 24 ? 480 : 500); if (minute > 24) counters.calls(NEW, 20, { status: '500' }); counters.read(start + minute * 60) }
  const asked: string[] = [], { api } = await callsOf({ ...state, step: 'all', share: 100 }, wish, new Date(end * 1000), async query => { asked.push(query); return answer(query, [...counters.series.values()], end) })
  deepEqual([api.fresh.all, api.fresh.bad, api.lately!.fresh.bad], [13000, 40, 40])
  ok(api.lately!.fresh.all <= 2500 && api.lately!.fresh.all >= 2000)
  equal(asked.length, 12)
  match(worse({ api }, { was: { api: 0.2 }, wasSlow: {} })!, /failed 40 of 2/)                                        // 40 of 13,000 alone would not be worse than 2 of 1,000
})
