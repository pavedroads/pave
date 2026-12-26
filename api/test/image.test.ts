import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parse } from 'yaml'
import { signedBuild } from '../image.ts'
import { workflow } from '../proofs.ts'
import { appFile } from './company.ts'
import { world, type World } from './world.ts'

const withRefunds = (w: World) => { w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` }); w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() }) }
const turn = (w: World) => () => { w.approve(); w.deploy(); w.porthos() }
const image = (w: World, environment: string) => parse(w.github.file('platform-deployments', `apps/refunds/${environment}.yaml`) ?? 'null')?.image

test('Ready before anybody asks: development, staging, and then Porthos looks', async t => {
  const w = await world(t)
  withRefunds(w)
  const built = w.build('refunds'), { pave } = await w.start()
  const row = await w.until('the record ends', async () => (await pave.records.sql<any[]>`select * from records where ask = 'image' and state <> 'open'`)[0], turn(w))
  const said = await pave.records.entries(row.record)
  assert.deepEqual([row.state, row.app, row.team, row.person], ['done', 'refunds', 'checkout', 'a-real-account'], JSON.stringify(said.at(-1)))
  assert.deepEqual(said.map(entry => entry.what), ['asked', 'proofs-count', 'asked-for-development', 'healthy', 'asked-for-staging', 'healthy', 'asked-porthos', 'ready', 'done'])
  assert.deepEqual([image(w, 'development'), image(w, 'staging'), image(w, 'production')], [built.image, built.image, undefined])
  assert.deepEqual(w.github.repo('platform-deployments').pulls.map(pull => [pull.title, pull.by]), [['Release refunds v1.0.0 to development', 'pavedroads-pave[bot]'], ['Release refunds v1.0.0 to staging', 'pavedroads-pave[bot]']])
  assert.equal(w.doors.asked.includes('refunds.development.pavedroads.localhost:7080/health'), true, 'Pave called the app itself')
  assert.deepEqual(w.github.repo('security-scanning').events.filter(event => event.payload.app).map(event => [event.type, event.payload.app, event.payload.image]), [['look', 'refunds', built.image]])
})

test('While a place changes over, Pave speaks of the version that starts, not of the one before', async t => {
  const w = await world(t)
  withRefunds(w)
  w.build('refunds', 'v1.0.0')
  const { pave } = await w.start(), open = async () => (await pave.records.sql<{ record: string }[]>`select record from records where ask = 'image' and state = 'open'`)[0]?.record
  await w.until('v1.0.0 is in staging', async () => image(w, 'staging') && !await open(), turn(w))
  w.kube.state('refunds', 'development', {}, 'v1.0.0 is healthy')
  w.github.commit('product-api-refunds', { 'src/main.ts': 'more' })
  const next = w.build('refunds', 'v1.0.1'), waits = async () => { const record = await open(); return record && (await pave.steps.waitsFor(record))?.for }
  await w.until('Git names it', () => image(w, 'development') === next.image, () => w.approve())
  await w.until('v1.0.1 is spoken of', async () => await waits() === 'v1.0.1 starts in development')
  w.kube.wish(parse(w.github.file('platform-deployments', 'apps/refunds/development.yaml')!))
  w.kube.state('refunds', 'development', (_, wish) => ({ main: wish, step: 'checking' }), 'api waits for its database')
  await w.until('and then in the words of the release program', async () => await waits() === 'v1.0.1: api waits for its database')
})

test('The build of refunds is started again: no second run record', async t => {
  const w = await world(t)
  withRefunds(w)
  const { run } = w.build('refunds'), { pave, news } = w.pave(), count = async () => Number((await pave.records.sql`select count(*) as n from records`)[0]!.n)
  await news.one('refunds', await pave.org())
  assert.equal(await count(), 1)
  Object.assign(run, { attempt: 2, updated: new Date(Date.now() + 1000).toISOString() })
  await news.one('refunds', await pave.org())
  await pave.records.sql`delete from seen`.catch(() => pave.records.sql`update seen set mark = '[]'`)
  await news.one('refunds', await pave.org())
  assert.equal(await count(), 1)
})

test('Built with a version that does not count yet: nothing of it runs, Pave says once what it waits for, and it goes on by itself once Security has added that version', async t => {
  const w = await world(t), OURS = 'pavedroads/platform-workflows/.github/workflows/app.yml@refs/tags/v1.4.0'
  withRefunds(w)
  const { image: built, run } = w.build('refunds', 'v1.0.0', { signer: workflow('platform-workflows', 'app.yml', 'v1.4.0') }), said: any[] = []
  Object.assign(run, { shared: [{ path: OURS, ref: 'refs/tags/v1.4.0' }] })
  const { pave, news } = w.pave(), log = pave.log, look = async () => news.one('refunds', await pave.org()), asked = () => pave.records.sql<any[]>`select r.record, r.ask, e.data from records r join entries e on e.record = r.record and e.n = 1 order by r.asked_at`
  Object.assign(pave, { log: (line: any) => { said.push(line); log(line) } })
  for (let i = 0; i < 3; i++) await look()
  assert.deepEqual([...await asked()], [])
  assert.deepEqual(said.filter(line => line.run === Number(run.id)).map(line => [line.level, line.repository, line.text]), [['warn', 'refunds', 'this build waits: v1.4.0 of our shared build does not count here yet. Security adds it to build-versions.yaml in security-guardrails']])
  // A build that counts passes it by, and it still waits.
  w.build('refunds', 'v1.0.1')
  await look()
  assert.equal((await asked()).length, 1)
  w.github.commit('security-guardrails', { 'build-versions.yaml': 'app: [v1.3.0, v1.4.0]\ntool: [v1.3.0]\nrepository: [v1.3.0]\n' })
  // After three days nobody looks at it any more. Whoever starts it again brings it back.
  Object.assign(run, { updated: new Date(Date.now() - 73 * 3600_000).toISOString() })
  await look()
  assert.equal((await asked()).length, 1)
  Object.assign(run, { attempt: 2, updated: new Date(Date.now()).toISOString() })
  await look()
  const rows = await asked()
  assert.deepEqual(rows.map(row => row.ask), ['image', 'image'])
  assert.equal(JSON.stringify(rows).includes(built), true, 'it is the build that waited')
  await look()
  assert.equal((await asked()).length, 2, 'and it is asked for once')
})

test('A workflow can ask only for what its run is: a fork, a branch, another build and an old version get nothing', async t => {
  const w = await world(t)
  withRefunds(w)
  const { pave, news } = w.pave(), asked = async () => (await pave.records.sql<{ ask: string }[]>`select ask from records`).map(row => row.ask)
  const { run } = w.build('refunds')
  for (const change of [{ from: 'somebody/refunds' }, { branch: 'leila' }, { event: 'workflow_dispatch' }, { shared: [] }, { shared: [{ path: 'pavedroads/platform-workflows/.github/workflows/app.yml@refs/tags/v0.9.0', ref: 'refs/tags/v0.9.0' }] }, { shared: [{ path: 'somebody/platform-workflows/.github/workflows/app.yml@refs/tags/v1.3.0', ref: '' }] }, { path: '.github/workflows/other.yml' }]) {
    w.github.repo('product-api-refunds').runs = [{ ...run, ...change, id: ++w.github.count } as typeof run]
    await news.one('refunds', await pave.org())
    assert.deepEqual(await asked(), [], JSON.stringify(change))
  }
})

// Up to v1.1.0 the repository of the shared build was called `workflows`, and what it signed then says so for good.
test('Who signed follows from the version of the shared build: both of its homes count, each for its own versions only', async t => {
  const w = await world(t)
  withRefunds(w)
  const { pave } = w.pave(), counts = async (home: string, build: string) => signedBuild(pave, 'refunds', { image: w.build('refunds', `v1.0.${++w.github.count}`, { signer: workflow(home, 'app.yml', build) }).image, build }, 'main').then(() => true, () => false)
  assert.deepEqual([await counts('workflows', 'v1.1.0'), await counts('platform-workflows', 'v1.3.0')], [true, true])
  assert.deepEqual([await counts('workflows', 'v1.3.0'), await counts('platform-workflows', 'v1.1.0')], [false, false])
})

test('A proof is missing: no file is written, and the record names it', async t => {
  const w = await world(t)
  withRefunds(w)
  w.build('refunds', 'v1.0.0', { signer: workflow('refunds', 'ci.yml', 'main') })
  const { pave } = await w.start(), row = await w.until('the record ends', async () => (await pave.records.sql<any[]>`select * from records where state <> 'open'`)[0], turn(w))
  assert.equal(row.state, 'refused')
  assert.match((await pave.records.entries(row.record)).at(-1)!.data.text, /no build record that counts/)
  assert.equal(w.github.repo('platform-deployments').pulls.length, 0)
})

test('It does not answer in development: staging does not follow, and a newer build takes its place', async t => {
  const w = await world(t)
  withRefunds(w)
  w.doors.ill.add('refunds.development.pavedroads.localhost:7080')
  const old = w.build('refunds'), { pave } = await w.start()
  await w.until('it waits for an answer', async () => (await pave.records.sql`select 1 from steps where name = 'runs-in-development' and state = 'waiting' and result->>'for' like 'an answer%'`)[0], turn(w))
  assert.equal(image(w, 'staging'), undefined)
  w.github.commit('product-api-refunds', { 'src/main.ts': 'mended' })
  w.doors.ill.clear()
  const mended = w.build('refunds')
  assert.notEqual(old.image, mended.image)
  await w.until('the newer one is in staging', () => image(w, 'staging') === mended.image, turn(w))
  const rows = await pave.records.sql<any[]>`select record, state from records order by asked_at`
  assert.equal(rows[0].state, 'taken-back')
})

test('A check on the change is red for ever: a newer build overtakes it, and its request is closed with one sentence', async t => {
  const w = await world(t)
  withRefunds(w)
  w.build('refunds')
  const { pave } = await w.start(), deployments = w.github.repo('platform-deployments'), record = async (n: number) => (await pave.records.sql<any[]>`select * from records where ask = 'image' order by asked_at`)[n]
  const old = await w.until('the first request', () => deployments.pulls[0])
  w.github.check('platform-deployments', w.github.headOf(deployments, old), 'tool / check', 'failure')
  const first = await record(0)
  await w.until('it says so', async () => /^Platform, because the check "tool \/ check"/.test((await pave.steps.waitsFor(first.record))?.for ?? ''))
  await w.until('Platform hears of it', async () => (await pave.records.sql`select 1 from steps where name = 'alarm' and input->>'text' like 'A check on a change of Pave is red%'`).length === 1)

  w.github.commit('product-api-refunds', { 'src/new.ts': 'export {}\n' }, 'Something new')
  const { image: next } = w.build('refunds')
  await w.until('the second one goes on', async () => (await record(1))?.state === 'done', turn(w))
  assert.deepEqual([(await record(0)).state, old.state, old.merged, image(w, 'development')], ['taken-back', 'closed', null, next])
  assert.match(old.body, new RegExp(`Closed: a newer build came, and ${(await record(1)).record} goes on\\.$`))
})

test('A request whose record has ended does not stay open for ever, and one of a person does', async t => {
  const w = await world(t)
  withRefunds(w)
  w.build('refunds')
  const { pave } = await w.start(), deployments = w.github.repo('platform-deployments'), left = await w.until('the request', () => deployments.pulls[0])
  w.github.commit('platform-deployments', { 'README.md': 'by a person' }, 'By hand', { branch: 'pave/R-1001-by-hand' })
  await pave.records.end('R-1001', 'failed', 'pave', { text: 'cut off' })
  await w.until('it is closed', () => left.state === 'closed')
  assert.match(left.body, /Closed: R-1001 has ended, and nothing waits for this any more\.$/)
  assert.equal(deployments.refs.has('heads/pave/R-1001-by-hand'), true)
})

test('Two merges side by side, and the build of the newer one is ready first: it goes on, and the older one ends at once', async t => {
  const w = await world(t)
  withRefunds(w)
  const { pave } = await w.start(), repo = w.github.repo('product-api-refunds'), seven = w.github.main('product-api-refunds').sha, rows = () => pave.records.sql<{ record: string; state: string }[]>`select record, state from records where ask = 'image' order by asked_at`
  w.github.commit('product-api-refunds', { 'src/main.ts': 'eight' }, 'Eight')
  const eight = w.build('refunds'), draft = repo.releases.find(one => one.draft)!
  await w.until('Pave heard of 8', async () => (await rows()).length === 1)
  // The build of 7 leaves the draft of 8 alone, and asks Pave all the same.
  const old = w.build('refunds', 'v1.0.0', { commit: seven })
  repo.releases = [draft, ...repo.releases.filter(one => !one.draft)]
  Object.assign(old.run, { id: eight.run.id - 1 })
  await w.until('both end', async () => (await rows()).length === 2 && (await rows()).every(row => row.state !== 'open'), turn(w))
  const [first, late] = await rows()
  assert.deepEqual([first!.state, late!.state, image(w, 'staging')], ['done', 'taken-back', eight.image])
  assert.equal((await pave.records.entries(late!.record)).at(-1)!.data.text, `A newer build came: ${first!.record}`)
})
