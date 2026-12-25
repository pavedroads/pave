import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parse } from 'yaml'
import { workflow } from '../proofs.ts'
import { appFile } from './company.ts'
import { world, type World } from './world.ts'

const withRefunds = (w: World) => { w.github.commit('org', { 'repositories.yaml': `${w.github.file('org', 'repositories.yaml')}refunds: checkout\n` }); w.github.addRepo('refunds', { 'app.yaml': appFile() }) }
const turn = (w: World) => () => { w.approve(); w.deploy(); w.porthos() }
const image = (w: World, environment: string) => parse(w.github.file('deployments', `apps/refunds/${environment}.yaml`) ?? 'null')?.image

test('Ready before anybody asks: development, staging, and then Porthos looks', async t => {
  const w = await world(t)
  withRefunds(w)
  const built = w.build('refunds'), { pave } = await w.start()
  const row = await w.until('the record ends', async () => (await pave.records.sql<any[]>`select * from records where ask = 'image' and state <> 'open'`)[0], turn(w))
  const said = await pave.records.entries(row.record)
  assert.deepEqual([row.state, row.app, row.team, row.person], ['done', 'refunds', 'checkout', 'a-real-account'], JSON.stringify(said.at(-1)))
  assert.deepEqual(said.map(entry => entry.what), ['asked', 'proofs-count', 'asked-for-development', 'healthy', 'asked-for-staging', 'healthy', 'asked-porthos', 'ready', 'done'])
  assert.deepEqual([image(w, 'development'), image(w, 'staging'), image(w, 'production')], [built.image, built.image, undefined])
  assert.deepEqual(w.github.repo('deployments').pulls.map(pull => [pull.title, pull.by]), [['Release refunds v1.0.0 to development', 'pavedroads-pave[bot]'], ['Release refunds v1.0.0 to staging', 'pavedroads-pave[bot]']])
  assert.equal(w.doors.asked.includes('refunds.development.pavedroads.localhost:7080/health'), true, 'Pave called the app itself')
  assert.deepEqual(w.github.repo('porthos').events.filter(event => event.payload.app).map(event => [event.type, event.payload.app, event.payload.image]), [['look', 'refunds', built.image]])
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

test('A workflow can ask only for what its run is: a fork, a branch, another build and an old version get nothing', async t => {
  const w = await world(t)
  withRefunds(w)
  const { pave, news } = w.pave(), asked = async () => (await pave.records.sql<{ ask: string }[]>`select ask from records`).map(row => row.ask)
  const { run } = w.build('refunds')
  for (const change of [{ from: 'somebody/refunds' }, { branch: 'leila' }, { event: 'workflow_dispatch' }, { shared: [] }, { shared: [{ path: 'pavedroads/workflows/.github/workflows/app.yml@refs/tags/v0.9.0', ref: 'refs/tags/v0.9.0' }] }, { shared: [{ path: 'somebody/workflows/.github/workflows/app.yml@refs/tags/v1.0.0', ref: '' }] }, { path: '.github/workflows/other.yml' }]) {
    w.github.repo('refunds').runs = [{ ...run, ...change, id: ++w.github.count } as typeof run]
    await news.one('refunds', await pave.org())
    assert.deepEqual(await asked(), [], JSON.stringify(change))
  }
})

test('A proof is missing: no file is written, and the record names it', async t => {
  const w = await world(t)
  withRefunds(w)
  w.build('refunds', 'v1.0.0', { signer: workflow('refunds', 'ci.yml', 'main') })
  const { pave } = await w.start(), row = await w.until('the record ends', async () => (await pave.records.sql<any[]>`select * from records where state <> 'open'`)[0], turn(w))
  assert.equal(row.state, 'refused')
  assert.match((await pave.records.entries(row.record)).at(-1)!.data.text, /no build record that counts/)
  assert.equal(w.github.repo('deployments').pulls.length, 0)
})

test('It does not answer in development: staging does not follow, and a newer build takes its place', async t => {
  const w = await world(t)
  withRefunds(w)
  w.doors.ill.add('refunds.development.pavedroads.localhost:7080')
  const old = w.build('refunds'), { pave } = await w.start()
  await w.until('it waits for an answer', async () => (await pave.records.sql`select 1 from steps where name = 'runs-in-development' and state = 'waiting' and result->>'for' like 'an answer%'`)[0], turn(w))
  assert.equal(image(w, 'staging'), undefined)
  w.github.commit('refunds', { 'src/main.ts': 'mended' })
  w.doors.ill.clear()
  const mended = w.build('refunds')
  assert.notEqual(old.image, mended.image)
  await w.until('the newer one is in staging', () => image(w, 'staging') === mended.image, turn(w))
  const rows = await pave.records.sql<any[]>`select record, state from records order by asked_at`
  assert.equal(rows[0].state, 'taken-back')
})
