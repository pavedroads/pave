import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { read } from '../../cells/read.ts'
import { hostsOf, placeOf } from '../../cells/cells.ts'
import { comparePreviews, heldBy, sizeOf, previewSteps } from '../preview.ts'
import { appFile } from './company.ts'
import { afterEachChange } from './killing.ts'
import { world, type World } from './world.ts'

const APP = appFile('refunds', 'checkout', '    openTo: {public: [ask]}\n    uses: [db]\n    settings: {REFUND_WINDOW_DAYS: 90}\n    secrets: [CARD_PROCESSOR_KEY]\n    environments: {development: {settings: {REFUND_WINDOW_DAYS: 7}}, production: {copies: 3}}\nresources:\n  db: {type: database, purpose: Remembers every refund, keep: 5 years}\n')
/** Owen changed refunds on a branch, and the checks of the pull request are green. */
async function scene(t: TestContext) {
  const w = await world(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': APP })
  const change = (text: string) => w.github.commit('product-api-refunds', { 'src/main.ts': text }, text, { branch: 'owen' })
  change('120 days')
  const pull = w.github.open('product-api-refunds', { title: 'Refunds up to 120 days', head: 'owen' }), name = `pave-preview-refunds-pr-${pull.number}`
  return { w, pull, change, name, comments: () => w.github.repo('product-api-refunds').issues.find(one => one.number === pull.number)!.comments, map: () => w.kube.maps.get(name) }
}
/** Plays the cell maker and the release controller: a copy that is there becomes healthy, and one whose time is over goes with everything of it. */
function clusters(w: World, { staff = false, ill = false } = {}): void {
  for (const [name, { data }] of w.kube.maps) {
    if (!name.startsWith('pave-preview-')) continue
    const cell = read('preview.yaml', data.cell!), project = name.slice('pave-preview-'.length), state = `pave-release-${project}-preview`
    if (Date.parse(data.until!) <= Date.now()) { w.kube.maps.delete(name); w.kube.maps.delete(state); continue }
    w.kube.wish({ ...cell, app: project })
    const map = w.kube.maps.get(state)!, [host] = hostsOf(cell, placeOf(cell, Number(data.number)))
    map.data.wish = JSON.stringify({ ...JSON.parse(map.data.wish!), doors: staff ? { [`${host}-api-staff`]: 'api' } : {} })
    if (!ill) w.kube.healthy(project, 'preview')
  }
}
const settled = async (w: World, pave: ReturnType<World['pave']>['pave']) => { for (let i = 0; i < 6; i++) { clusters(w); await pave.steps.look(); await Promise.all(pave.steps.busy.values()); await pave.records.sql`update steps set not_before = 'epoch' where state <> 'done'` } }

test("Owen's first change: its address stands in the pull request, a new commit replaces it, and it is gone at the merge", async t => {
  const { w, pull, change, comments, map } = await scene(t), first = w.build('refunds', '', { pull }), { pave } = await w.start(), turn = () => clusters(w)
  await w.until('the address', () => /Try this change/.test(comments()[0]?.body ?? ''), turn)
  assert.equal(comments()[0]!.by, 'pavedroads-pave[bot]')
  assert.match(comments()[0]!.body, new RegExp(`http://refunds-pr-${pull.number}\\.staff\\.development\\.pavedroads\\.localhost:7080[^]*Nobody can open it yet: the company sign-in[^]*commit ${first.commit.slice(0, 7)}[^]*only what you make up`))
  const cell = read('preview.yaml', map()!.data.cell!)
  assert.deepEqual([cell.environment, cell.version, cell.image, cell.components.api!.copies, cell.components.api!.settings], ['preview', `pr-${pull.number}`, first.image, 1, { REFUND_WINDOW_DAYS: 7 }], 'one copy, as in development')
  assert.equal(w.github.repo('platform-deployments').pulls.length, 0, 'nothing of a branch reaches Git')

  const done = (copies: number) => w.until('the end of the ask', async () => (await pave.records.sql`select 1 from records where ask = 'preview' and state = 'done'`).length === copies, turn)
  await done(1)                                                 // a commit that comes earlier takes the ask back, and that is right too

  change('119 days')
  const second = w.build('refunds', '', { pull })
  await w.until('the new commit', () => comments()[0]!.body.includes(`commit ${second.commit.slice(0, 7)}`), turn)
  assert.equal(comments().length, 1, 'the same comment, changed')
  assert.equal(read('preview.yaml', map()!.data.cell!).image, second.image)
  await done(2)

  Object.assign(pull, { state: 'closed', merged: second.commit })
  await w.until('it is gone', () => !map(), turn)
  assert.match(comments()[0]!.body, /The test copy is gone, with its data.\*\* This pull request is merged/)
  assert.equal(comments().length, 1)
  const rows = await pave.records.sql<any[]>`select record, state, person from records where ask = 'preview' order by asked_at`
  assert.deepEqual(rows.map(row => [row.state, row.person]), [['done', 'a-real-account'], ['done', 'a-real-account']])
  assert.deepEqual((await pave.records.entries(rows[1].record)).map(entry => entry.what), ['asked', 'proofs-count', 'asked-for-preview', 'healthy', 'done', 'gone'])
})

test("A change from another team comes from a copy of the repository, and a stranger's from anywhere: neither gets a test copy", async t => {
  const { w, pull, comments, name } = await scene(t), { pave, news } = w.pave(), asked = async () => (await pave.records.sql`select 1 from records`).length
  const { run } = w.build('refunds', '', { pull }), runs = w.github.repo('product-api-refunds')
  for (const [why, change, by] of [['a fork', { from: 'somebody/refunds' }, 'a-real-account'], ['somebody without a line in company-org', {}, 'a-stranger'], ['a branch without a pull request', { branch: 'nobody' }, 'a-real-account'], ['another build', { shared: [] }, 'a-real-account']] as const) {
    runs.runs = [{ ...run, ...change, id: ++w.github.count } as typeof run]; pull.by = by
    await news.one('refunds', await pave.org())
    assert.equal(await asked(), 0, why)
  }
  pull.by = 'a-real-account'; pull.from = 'a-fork'
  runs.runs = [{ ...run, id: ++w.github.count }]
  await news.one('refunds', await pave.org())
  assert.equal(await asked(), 0, 'the run is ours, and the change lies in a fork')
  pull.from = runs.name; pull.state = 'closed'
  runs.runs = [{ ...run, id: ++w.github.count }]
  await news.one('refunds', await pave.org())
  assert.deepEqual([await asked(), comments().length, w.kube.maps.has(name)], [0, 0, false], 'closed meanwhile')
})

test('A branch asks for more: an image that is signed for main, or for another pull request, does not become a test copy', async t => {
  const { w, pull, comments, map } = await scene(t), { pave, news } = w.pave(), commit = w.github.headOf(w.github.repo('product-api-refunds'), pull)
  for (const signed of [{ pull: { ...pull, number: 99 } }, { event: 'pull_request', branch: 'owen' }]) {
    w.build('refunds', 'v1.0.0', { ...signed, commit })
    await news.one('refunds', await pave.org()); await settled(w, pave)
  }
  assert.deepEqual((await pave.records.sql<any[]>`select ask, state from records`).map(row => [row.ask, row.state]), [['preview', 'refused'], ['preview', 'refused']])
  assert.match(comments()[0]!.body, /There is no test copy of commit [0-9a-f]{7}.\*\* There is no build record that counts/)
  assert.deepEqual([map(), w.github.repo('platform-deployments').pulls.length], [undefined, 0])
})

test('A change that waits: after seven days the copy is gone, and the pull request says how to get a new one', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-28T10:00:00Z') })
  const { w, pull, comments, map } = await scene(t)
  w.build('refunds', '', { pull })
  const { pave, news } = w.pave()
  await news.one('refunds', await pave.org()); await settled(w, pave)
  assert.match(comments()[0]!.body, /on 4 January at the latest\. Each new commit brings a new one/)
  assert.equal(map()!.data.until!.slice(0, 10), '2027-01-04')
  t.mock.timers.setTime(Date.parse('2027-01-04T09:50:00Z')); await comparePreviews(pave)
  assert.match(comments()[0]!.body, /Try this change/)
  t.mock.timers.setTime(Date.parse('2027-01-04T09:59:00Z')); await comparePreviews(pave); clusters(w)
  assert.equal(map(), undefined)
  assert.match(comments()[0]!.body, /gone, with its data.\*\* Nobody pushed a commit for seven days. The next commit brings a new one/)
  assert.equal(comments().length, 1)
})

test('A quick one: it is merged before its copy is up, so the pull request never had an address, and nothing is said', async t => {
  const { w, pull, comments, map } = await scene(t), { pave, news } = w.pave(), { commit } = w.build('refunds', '', { pull })
  await news.one('refunds', await pave.org())
  for (let i = 0; i < 4 && !map(); i++) { await pave.steps.look(); await Promise.all(pave.steps.busy.values()) }
  clusters(w, { ill: true })
  Object.assign(pull, { state: 'closed', merged: commit })
  await comparePreviews(pave)
  assert.ok(Date.parse(map()!.data.until!) <= Date.now(), 'its time is over')
  assert.deepEqual(comments(), [])
})

test('Two of us speak at the same moment: still one comment', async t => {
  const { w, pull, comments, map } = await scene(t), { pave, news } = w.pave()
  w.build('refunds', '', { pull })
  await news.one('refunds', await pave.org())
  for (let i = 0; i < 4 && !map(); i++) { await pave.steps.look(); await Promise.all(pave.steps.busy.values()) }
  clusters(w)
  assert.deepEqual(comments(), [], 'it runs, and nobody has said so yet')
  await Promise.all([comparePreviews(pave), comparePreviews(pave)])
  assert.equal(comments().length, 1)
})

test('No room for one more: the pull request says so, nothing else waits, and it starts by itself when there is room', async t => {
  const { w, pull, comments, map } = await scene(t), { pave, news } = w.pave(), kept = pave.steps.handlers['preview-room']!, need = 64 + 128
  w.build('refunds', '', { pull })
  pave.steps.handlers['preview-room'] = previewSteps(pave, need - 1)['preview-room']!
  await news.one('refunds', await pave.org()); await settled(w, pave)
  assert.match(comments()[0]!.body, /There is no room for a test copy of commit [0-9a-f]{7} right now.\*\* It needs 192 MiB of memory, and 191 are free\. The apps in development and staging hold the rest\. .* you can merge without it\./)
  assert.equal(map(), undefined)
  const [row] = await pave.records.sql<any[]>`select * from records`
  assert.deepEqual([row.state, (await pave.steps.waitsFor(row.record))?.for], ['open', 'room for one more test copy'])
  pave.steps.handlers['preview-room'] = kept
  await settled(w, pave)
  assert.match(comments()[0]!.body, /Try this change/)
  assert.deepEqual([comments().length, sizeOf(read('preview.yaml', map()!.data.cell!))], [1, need])
})

// On 25 December 2026 two apps that had been stopped held 384 MiB in this sum, and every job a place of its own. So "0 are free" stood on each pull request.
test('An app that was stopped holds no place, its database does, and the jobs of all apps share one', () => {
  const cell = (app: string, components: object, resources: object = {}) => ({ app, environment: 'staging', components, resources }) as any, api = { type: 'api', copies: 1, size: 'small' }, job = { type: 'job', schedule: '0 2 * * *', size: 'small' }
  const cells = [cell('refunds', { api, sender: api, nightly: job }, { db: { type: 'database 1.2.0' } }), cell('payouts', { api, file: job, check: job }), cell('practice-app', { api, job })]
  const stand = (app: string, state: object) => ({ app, environment: 'staging', state }) as any
  assert.equal(heldBy(cells), 64 + 64 + 128 + 64 + 64 + 64)
  assert.equal(heldBy(cells, [stand('practice-app', { step: 'retired', paused: [] })]), 64 + 64 + 128 + 64 + 64)
  assert.equal(heldBy(cells, [stand('refunds', { step: '', paused: ['*'] }), stand('payouts', { step: '', paused: ['file', 'check'] }), stand('practice-app', { step: 'retired' })]), 128 + 64)
  assert.equal(heldBy(cells, [{ ...stand('refunds', { paused: ['*'] }), environment: 'development' }]), heldBy(cells), 'a stop in another place changes nothing here')
})

test('It does not start: the pull request says why. When the sign-in comes, the same comment says that the address opens', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-28T10:00:00Z') })
  const { w, pull, comments } = await scene(t)
  w.build('refunds', '', { pull })
  const { pave, news } = w.pave(), look = async () => { await pave.steps.look(); await Promise.all(pave.steps.busy.values()) }
  await news.one('refunds', await pave.org()); await look()
  clusters(w, { ill: true }); w.kube.state(`refunds-pr-${pull.number}`, 'preview', {}, `pr-${pull.number} starts`)
  t.mock.timers.setTime(Date.parse('2026-12-28T10:00:10Z')); await look()
  assert.equal((await pave.steps.waitsFor((await pave.records.sql<any[]>`select record from records`)[0].record))?.for, 'its programs, which start')
  w.kube.state(`refunds-pr-${pull.number}`, 'preview', {}, 'api did not start: it wants CARD_PROCESSOR_KEY')
  for (const time of ['10:00:30', '10:05:00', '10:11:00']) { t.mock.timers.setTime(Date.parse(`2026-12-28T${time}Z`)); await look() }
  assert.match(comments()[0]!.body, /There is no test copy.*not healthy after 10 minutes. It waits for: api did not start: it wants CARD_PROCESSOR_KEY/)
  assert.equal((await pave.records.sql<any[]>`select state from records`)[0].state, 'failed')
  clusters(w); await comparePreviews(pave)
  assert.match(comments()[0]!.body, /Nobody can open it yet/)
  clusters(w, { staff: true }); await comparePreviews(pave)
  assert.match(comments()[0]!.body, /The address asks you to sign in. Only our own people get in/)
  assert.equal(comments().length, 1)
})

test('Killed after each change it makes: one test copy, one comment, and at the merge all of it is gone', async t => {
  const { w, pull, comments, map } = await scene(t)
  w.build('refunds', '', { pull })
  const life = await w.lives(), { records } = w.pave().pave, killed = afterEachChange(w, life), turn = () => clusters(w)
  await w.until('it runs', async () => (await records.sql`select 1 from records where ask = 'preview' and state = 'done'`)[0], turn, 90)
  assert.match(comments()[0]!.body, /Try this change/)
  pull.state = 'closed'
  await w.until('it is gone', () => !map(), turn, 90)
  assert.match(comments()[0]!.body, /This pull request is closed/)
  assert.deepEqual([comments().length, (await records.sql`select 1 from records`).length], [1, 1])
  assert.ok(killed.length >= 4, killed.join('\n'))
})
