// The figures on the pages: real ones, or a sentence that says what they wait for.
import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import type { Cell } from '../../cells/cells.ts'
import { cellNamespace } from '../../cells/names.ts'
import { cellOf, cellText, readApp } from '../cell.ts'
import { costOf } from '../costs.ts'
import { partsOf } from '../goals.ts'
import { StandInStore, ago } from './figures-store.ts'
import { appFile, world } from './world.ts'

const MINUTE = 60_000, DAY = 1440, IMAGE = `ghcr.io/pavedroads/refunds@sha256:${'a'.repeat(64)}`, VERSIONS = { api: '3.1.0', worker: '2.0.4', job: '1.3.0', database: '1.6.2', topic: '1.2.0' }
const MORE = '    settings: {REFUND_WINDOW_DAYS: 90}\n  sender:\n    type: worker\n    uses: [refund-asked]\n    objectives: {within: 5 minutes}\n  tidy:\n    type: job\n    schedule: 0 3 * * *\nresources:\n  db: {type: database, purpose: Refunds and their state}\n  refund-asked: {type: topic, purpose: A refund that waits for the bank}\n'

/** refunds runs in this place, and the store of figures is there. */
async function scene(t: TestContext, environment: 'development' | 'production', more = MORE) {
  const store = await new StandInStore().listen(), w = await world(t), file = appFile('refunds', 'checkout', more)
  t.after(() => store.close())
  w.parts.figures = store.url
  const cell: Cell = cellOf({ app: readApp(file), environment, version: 'v1.2.0', image: IMAGE, record: 'R-1', versions: VERSIONS })
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': file }); w.github.addRepo('product-api-payments', {}); w.github.addRepo('product-api-payouts', {}); w.github.addRepo('platform-clusters', {}); w.github.addRepo('security-scanning-results', {})
  w.github.commit('platform-deployments', { [`apps/refunds/${environment}.yaml`]: cellText(cell) })
  w.kube.wish(cell); w.kube.healthy('refunds', environment)
  const program = await w.start(), get = async (path: string, who = 'owen-price') => { const { status, body } = await w.call(program, who, 'GET', path); assert.equal(status, 200, JSON.stringify(body)); return body }
  return { w, store, program, cell, get }
}

test('refunds is eight minutes old: the card for calls waits for the first call, and the goals stand there without a figure', async t => {
  const { store, get } = await scene(t, 'development')
  store.arrives('development', { from: ago(119) })
  store.kube('kube_deployment_status_replicas_available', 'refunds', 'development', { deployment: 'refunds-api' }, 1)
  const app = await get('/v1/apps/refunds')
  assert.deepEqual(app.calls, { waitsFor: 'the first call' })
  assert.deepEqual(app.promise, { days: 30, goals: [{ what: 'answered', goal: 99.9 }, { what: 'slowest', goal: 1000 }] })
  assert.deepEqual(app.parts.map((one: any) => [one.name, one.type, one.healthy]), [['api', 'api', true], ['sender', 'worker', undefined], ['tidy', 'job', undefined], ['db', 'database', undefined], ['refund-asked', 'topic', undefined]])
})

test('Owen looks at refunds: 99.98% of a goal of 99.9%, the calls of the last 24 hours, and what each part does', async t => {
  const { store, cell, get } = await scene(t, 'production'), month = { from: ago(29 * DAY), to: ago(1.5 * DAY), every: 60 }
  store.arrives('production', { from: ago(119) })
  store.calls('refunds', 'production', 'api', 25, month); store.fails('refunds', 'production', 'api', 200, { ...month, from: ago(20 * DAY) })     // one pod, 27.5 days: 990,000 calls and 200 failed ones
  store.calls('refunds', 'production', 'api', 41, { from: ago(80) }, { destination_pod: 'a-new-one' }); store.fails('refunds', 'production', 'api', 3, { from: ago(40) })
  for (const [deployment, n] of [['refunds-api', 2], ['refunds-api-next', 2], ['refunds-sender', 0]] as const) store.kube('kube_deployment_status_replicas_available', 'refunds', 'production', { deployment }, n)
  store.kube('kube_statefulset_status_replicas_ready', 'refunds', 'production', { statefulset: 'refunds-refund-asked' }, 1)
  store.kube('kube_pod_status_phase', 'refunds', 'production', { pod: 'refunds-db-1', phase: 'Running' }, 1)
  const app = await get('/v1/apps/refunds'), [answered, slowest] = app.promise.goals
  assert.deepEqual([answered.goal, answered.is, answered.used, answered.allowed], [99.9, 99.979, 203, 993])
  assert.ok(slowest.is > 25 && slowest.is <= 50, `99 of 100 were answered within ${slowest.is} ms`)
  assert.deepEqual([app.calls.perMinute, app.calls.failed], [41, 3])
  assert.ok(Math.abs(app.calls.answered - 80 * 41) <= 41, `${app.calls.answered} calls in 80 minutes`)
  assert.equal(app.calls.points.length, 4, 'half an hour in which no figures came is not a 0')
  assert.equal(app.calls.points.reduce((sum: number, one: any) => sum + one.failed, 0), 3)
  assert.deepEqual(app.parts.map((one: any) => [one.name, one.healthy, one.copies]), [['api', true, 4], ['sender', false, 0], ['tidy', undefined, undefined], ['db', true, undefined], ['refund-asked', true, undefined]])
  assert.equal(app.parts.find((one: any) => one.name === 'db').cost, costOf(cell).parts.find(one => one.name === 'db')!.pounds)
  assert.equal((await get('/v1/teams/checkout')).apps.find((one: any) => one.name === 'refunds').keepsPromise, true)
})

test('What an app is made of: the parts of the version that runs, and none that only main has', () => {
  const main = readApp(appFile('refunds', 'checkout', MORE)), first = cellOf({ app: readApp(appFile()), environment: 'production', version: 'v1.0.0', image: IMAGE, record: 'R-1', versions: VERSIONS })
  assert.deepEqual(partsOf(first, main, costOf(first)).map((one: any) => one.name), ['api'])
  assert.deepEqual(partsOf(undefined, main, undefined).map((one: any) => one.name), ['api', 'sender', 'tidy', 'db', 'refund-asked'], 'before it runs anywhere: what main says')
})

test("Marta's morning: a message that failed five times stands on the list, and one from last month does not", async t => {
  const { store, get } = await scene(t, 'production'), counted = (topic: string, before: number, now: number) => store.series.push({ labels: { __name__: 'jetstream_stream_last_seq', cluster: 'production', namespace: cellNamespace('refunds', 'production'), stream_name: 'put-aside', pod: `refunds-${topic}-0` }, points: Array.from({ length: 220 }, (_, i) => [ago((219 - i) * 60) / 1000, i < 200 ? before : now]) })
  store.arrives('production', { from: ago(60) }); counted('refund-asked', 4, 6); counted('refund-paid', 3, 3)
  assert.deepEqual((await get('/v1/teams/checkout')).morning.list, [{ kind: 'put-aside', what: '2 messages of refund-asked failed five times in the last 7 days', app: 'refunds' }])
})

test('payouts is a job that nobody calls: its card never waits for a first call', async t => {
  for (const environment of ['development', 'production'] as const) {
    const w = await world(t), file = appFile('refunds', 'checkout', '').replace(/components:[\s\S]*?(?=\nresources:|$)/, 'components:\n  job:\n    type: job\n    schedule: 0 6 * * 1-5\n    objectives: {within: 10 minutes}\n')
    const cell = cellOf({ app: readApp(file), environment, version: 'v1.0.0', image: IMAGE, record: 'R-1', versions: VERSIONS })
    w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` }); w.github.addRepo('product-api-refunds', { 'app.yaml': file }); w.github.addRepo('platform-clusters', {})
    w.github.commit('platform-deployments', { [`apps/refunds/${environment}.yaml`]: cellText(cell) })
    const { status, body } = await w.call(await w.start(), 'owen-price', 'GET', '/v1/apps/refunds')
    assert.deepEqual([status, body.calls, body.promise.goals ?? body.promise.waitsFor], [200, { waitsFor: 'a component that answers calls' }, environment === 'production' ? 'the figures of this app' : [{ what: 'finished', goal: 600_000 }]])
  }
})

test('One call that failed counts, although its counter was never seen at 0', async t => {
  const { store, get } = await scene(t, 'production')
  store.arrives('production', { from: ago(60) }); store.calls('refunds', 'production', 'api', 10, { from: ago(50) }); store.fails('refunds', 'production', 'api', 1, { from: ago(20) })
  const { promise, calls } = await get('/v1/apps/refunds')
  assert.deepEqual([calls.failed, promise.goals[0].used, promise.goals[0].is], [1, 1, 99.8])
  assert.equal((await get('/v1/teams/checkout')).apps.find((one: any) => one.name === 'refunds').keepsPromise, false)
})

// On 25 December 2026 a version of refunds let its callers wait until they gave up. Every one of them had read "No answer came", and the page said "0 failed".
test('Whoever got no answer at all counts as a failed call, on the card, in the chart and in the promise', async t => {
  const { store, get } = await scene(t, 'production')
  store.arrives('production', { from: ago(110) }); store.calls('refunds', 'production', 'api', 10, { from: ago(100) })
  store.givenUp('refunds', 'production', 'api', 3, 10, { from: ago(100) }, ago(20)); store.neverAnswered('refunds', 'production', 'api', 2, { from: ago(15) })
  const { promise, calls } = await get('/v1/apps/refunds')
  assert.deepEqual([calls.failed, promise.goals[0].used], [5, 5])
  assert.equal(calls.points.reduce((sum: number, one: any) => sum + one.failed, 0), 5)
  assert.ok(Math.abs(calls.answered - 1000) <= 10, `${calls.answered} answered calls in 100 minutes`)
})

test('The proxy counts from 0 before anybody calls, and the card still waits for the first call', async t => {
  const { store, get } = await scene(t, 'production')
  store.arrives('production', { from: ago(30) }); store.givenUp('refunds', 'production', 'api', 0, 0, { from: ago(20) }, ago(20)); store.neverAnswered('refunds', 'production', 'api', 0, { from: ago(20) })
  assert.deepEqual((await get('/v1/apps/refunds')).calls, { waitsFor: 'the first call' })
})

test('The oldest message, and a run without a good end', async t => {
  const { store, get } = await scene(t, 'production'), topic = { stream_name: 'refund-asked' }, reader = { ...topic, consumer_name: 'refunds-sender' }, goals = async () => Object.fromEntries((await get('/v1/apps/refunds/objectives')).parts.map((one: any) => [one.name, one.goals.goals[0]]))
  store.arrives('production', { from: ago(60) })
  store.kube('jetstream_consumer_num_pending', 'refunds', 'production', reader, 2); store.kube('jetstream_consumer_num_ack_pending', 'refunds', 'production', reader, 1); store.kube('jetstream_consumer_ack_floor_stream_seq', 'refunds', 'production', reader, 40)
  store.series.push({ labels: { __name__: 'jetstream_stream_last_seq', cluster: 'production', namespace: store.series.at(-1)!.labels.namespace!, ...topic }, points: Array.from({ length: 30 }, (_, i) => [ago(30 - i) / 1000, i < 22 ? 40 : 43]) })          // the 41st came 8 minutes ago
  store.kube('kube_cronjob_status_last_schedule_time', 'refunds', 'production', { cronjob: 'refunds-tidy' }, ago(90) / 1000); store.kube('kube_cronjob_status_last_successful_time', 'refunds', 'production', { cronjob: 'refunds-tidy' }, ago(600) / 1000)
  const { sender, tidy } = await goals()
  assert.equal(sender.goal, 5 * MINUTE)
  assert.ok(Math.abs(sender.is - 8 * MINUTE) <= 1.5 * MINUTE, `the oldest waits ${sender.is / MINUTE} minutes`)
  assert.ok(tidy.is >= 90 * MINUTE && tidy.is < 92 * MINUTE, 'it began 90 minutes ago, may take an hour, and has no good end')
  const parts = (await get('/v1/apps/refunds')).parts
  assert.equal(parts.find((one: any) => one.name === 'tidy').healthy, false)
})

// On 25 December 2026 the first copy of a new database failed, and no page of its team said so.
test('When was the database last copied whole? The page says it, and also when that never happened', async t => {
  const { store, get } = await scene(t, 'production'), db = async () => (await get('/v1/apps/refunds')).parts.find((one: any) => one.name === 'db').copied, at = Math.floor(ago(26) / 1000)
  store.arrives('production', { from: ago(60) })
  assert.equal(await db(), undefined, 'nobody counts the copies here, so the page says nothing')
  const figure = 'barman_cloud_cloudnative_pg_io_last_available_backup_timestamp'
  store.kube(figure, 'refunds', 'production', { database: 'refunds-db' }, 0)
  assert.deepEqual(await db(), { waitsFor: 'its first whole copy' })
  store.kube(figure, 'refunds', 'production', { database: 'refunds-db', pod: 'refunds-db-2' }, at)
  assert.deepEqual(await db(), { at: new Date(at * 1000).toISOString() })
})

// On 25 December 2026 `payouts` had two builds of v1.1.0 on their way, and nobody could say which of them stood in staging.
test('Two builds with one number: the page names the commit of each, and only as long as they are two', async t => {
  const w = await world(t), program = await w.start(), file = appFile()
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` }); w.github.addRepo('product-api-refunds', { 'app.yaml': file }); w.github.addRepo('platform-clusters', {})
  const goes = async (environment: 'development' | 'staging', build: string) => {
    const image = `sha256:${build.repeat(64)}`, cell = cellOf({ app: readApp(file), environment, version: 'v1.1.0', image, record: 'R-1', versions: VERSIONS })
    w.github.commit('platform-deployments', { [`apps/refunds/${environment}.yaml`]: cellText(cell) }); w.kube.wish(cell); w.kube.healthy('refunds', environment)
    await program.pave.records.begin({ ask: 'image', app: 'refunds', team: 'checkout', person: 'leila-haddad', what: { image, commit: build.repeat(40) }, caller: 'test', key: `${environment} ${build}`, steps: [{ name: 'proofs' }] })
  }
  const runs = async () => (await w.call(program, 'owen-price', 'GET', '/v1/apps/refunds')).body.runs.places.filter((one: any) => one.version).map((one: any) => [one.environment, one.version, one.commit])
  await goes('development', 'a'); await goes('staging', 'a')
  assert.deepEqual(await runs(), [['staging', 'v1.1.0', undefined], ['development', 'v1.1.0', undefined]], 'the same build: the number is enough')
  await goes('development', 'b')
  assert.deepEqual(await runs(), [['staging', 'v1.1.0', 'aaaaaaa'], ['development', 'v1.1.0', 'bbbbbbb']])
})

test('The figures of production stop: the last ones stay with their time, and with the number under which Platform knows it', async t => {
  const { store, program, get } = await scene(t, 'production')
  store.arrives('production', { from: ago(90), to: ago(20) }); store.calls('refunds', 'production', 'api', 41, { from: ago(90), to: ago(20) })
  const { record } = await program.pave.records.begin({ prefix: 'INC', ask: 'alarm', team: 'platform', person: 'pave', what: { text: 'No figures arrive from production: nobody answers there' }, caller: 'pave', key: 'x', steps: [{ name: 'alarm-over' }] })
  const { calls, promise, parts } = await get('/v1/apps/refunds')
  assert.equal(calls.perMinute, 41)
  assert.ok(Math.abs(Date.parse(calls.at) - ago(20)) < 2 * MINUTE, `its time is ${calls.at}`)
  assert.deepEqual([calls.silent, promise.silent], [{ turn: 'Platform', incident: record }, { turn: 'Platform', incident: record }])
  assert.equal(parts[0].healthy, undefined, 'nobody knows how it is now')
})

test('The store of figures is silent: the last answer stays with its time, and an app that was never looked at says what it waits for', async t => {
  const { store, get } = await scene(t, 'production')
  store.mood = 'off'
  const before = await get('/v1/apps/refunds')
  assert.deepEqual([before.calls, before.promise, (await get('/v1/apps/refunds/objectives')).parts[0].goals], [{ waitsFor: 'the figures of this app' }, { waitsFor: 'the figures of this app' }, { waitsFor: 'the figures of this app' }])
  store.mood = 'well'; store.arrives('production', { from: ago(90) }); store.calls('refunds', 'production', 'api', 41, { from: ago(90) })
  assert.equal((await get('/v1/apps/refunds')).calls.silent, undefined)
  store.mood = 'off'
  const { calls } = await get('/v1/apps/refunds')
  assert.deepEqual([calls.perMinute, calls.silent], [41, { turn: 'Platform' }])
})

test('An app is made of what runs, and not of what stands on main already', () => {
  const cell = (more: string): Cell => cellOf({ app: readApp(appFile('refunds', 'checkout', more)), environment: 'production', version: 'v1.0.0', image: IMAGE, record: 'R-1', versions: VERSIONS })
  const names = (parts: object[]) => parts.map((one: any) => one.name), main = readApp(appFile('refunds', 'checkout', MORE))
  assert.deepEqual(names(partsOf(cell(''), main, undefined)), ['api'], 'v1.0.0 has no database, so its page shows none')
  assert.deepEqual(names(partsOf(cell(MORE), main, undefined)), ['api', 'sender', 'tidy', 'db', 'refund-asked'])
  assert.deepEqual(names(partsOf(undefined, main, undefined)), ['api', 'sender', 'tidy', 'db', 'refund-asked'], 'before it runs anywhere the file says it')
})
