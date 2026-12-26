import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import type { State } from '../../cells/cells.ts'
import { cellOf, cellText, readApp } from '../cell.ts'
import { Where } from '../where.ts'
import { VERSIONS, appFile } from './company.ts'
import { world, type World } from './world.ts'

/** What stands in GitHub's list for one place, newest first: version, state and words. */
const shown = (w: World, environment: string) => w.github.repo('product-api-refunds').deployments.filter(one => one.environment === environment).map(one => `${one.description} ${one.statuses[0]?.state}: ${one.statuses[0]?.description}`)

/** refunds with a hand on every state: each version has a build that Pave knows, and the test says what the release controller says. */
async function scene(t: TestContext) {
  const w = await world(t), { pave } = w.pave(), look = () => new Where(pave).look(), images = new Map<string, string>()
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() })
  return {
    w, pave, look,
    /** Git names this version in this place, and the cell maker read it. */
    names: async (environment: string, version: string) => {
      if (!images.has(version)) {
        const image = `sha256:${String(images.size + 1).repeat(64)}`, commit = w.github.commit('product-api-refunds', { 'version.txt': version }) ?? w.github.main('product-api-refunds').sha
        images.set(version, image)
        await pave.records.begin({ ask: 'image', app: 'refunds', team: 'checkout', person: 'leila-haddad', what: { image }, caller: 'test', key: version, steps: [{ name: 'proofs', input: { image, commit: w.github.main('product-api-refunds').sha || commit, build: 'v1.3.0' } }] })
      }
      w.github.commit('platform-deployments', { [`apps/refunds/${environment}.yaml`]: cellText(cellOf({ app: readApp(appFile()), environment, version, image: images.get(version)!, record: `R-${version.slice(1).replaceAll('.', '')}`, versions: parse(VERSIONS)['v1.3.0'] })) })
      w.deploy()
    },
    /** Somebody asked for a release, and it stands at this step. */
    asks: (version: string, step: string) => pave.records.begin({ ask: 'release', app: 'refunds', team: 'checkout', person: 'leila-haddad', what: { version }, caller: 'test', key: `release ${version}`, steps: [{ name: step, input: { version, image: images.get(version), waits: 'a yes from Sofia or Yuki' } }] }),
    at: (step: string, change: Partial<State> | ((state: State, wish: any) => Partial<State>) = {}) => w.kube.state('refunds', 'production', (state, wish) => ({ step, ...(typeof change === 'function' ? change(state, wish) : change) })),
  }
}

test('Ben wants to know: while v1.1.0 of refunds has half the calls, the page of that request on GitHub says that it is under way, and that v1.0.0 is live', async t => {
  const { w, look, names, asks, at, pave } = await scene(t)
  await names('development', 'v1.0.0'); await names('staging', 'v1.0.0'); await names('production', 'v1.0.0')
  at('closed', (_, main) => ({ main })); await look()
  assert.deepEqual([shown(w, 'development'), shown(w, 'staging'), shown(w, 'production')], [['v1.0.0 success: Healthy'], ['v1.0.0 success: Healthy'], ['v1.0.0 in_progress: Runs, and opens after ten healthy minutes']])
  w.kube.healthy('refunds', 'production'); await look()
  assert.deepEqual(shown(w, 'production'), ['v1.0.0 success: Live'])

  await names('staging', 'v1.1.0')
  const { record } = await asks('v1.1.0', 'look-once-more'); await look()
  assert.equal(shown(w, 'production')[0], 'v1.1.0 pending: Waits for Porthos, which looks at it once more')
  await pave.records.sql`update steps set name = 'production' where record = ${record}`; await look()
  assert.deepEqual(shown(w, 'production'), ['v1.1.0 pending: Waits for a yes from Sofia or Yuki', 'v1.0.0 success: Live'])
  assert.deepEqual(shown(w, 'staging'), ['v1.1.0 success: Healthy', 'v1.0.0 inactive: v1.1.0 took its place'])

  await names('production', 'v1.1.0')
  await pave.records.sql`update steps set name = 'calls' where record = ${record}`
  await pave.records.sql`update steps set input = input || ${pave.records.sql.json({ record: 'R-110' })} where record = ${record}`; await look()
  assert.deepEqual(shown(w, 'production')[1], 'v1.0.0 success: Live')
  at('fifty', (_, next) => ({ next, share: 50 })); await look()
  assert.deepEqual(shown(w, 'production').slice(0, 1).concat(shown(w, 'production').at(-1)!), ['v1.1.0 in_progress: Gets 50 of 100 calls', 'v1.0.0 success: Live'])
  const [top] = w.github.repo('product-api-refunds').deployments
  assert.deepEqual([top.ref, top.auto_merge, top.required_contexts, top.production_environment], [w.github.main('product-api-refunds').sha, false, [], true], 'GitHub merges nothing and waits for nothing')
  assert.deepEqual([top.statuses[0].environment_url, top.statuses[0].log_url, top.statuses[0].auto_inactive], [undefined, 'http://portal.pavedroads.localhost:7080/records/R-110', false], 'an api without a door has no address to open')
  w.kube.healthy('refunds', 'production'); await look()
  assert.deepEqual([shown(w, 'production')[0], shown(w, 'production').at(-1)], ['v1.1.0 success: Live', 'v1.0.0 inactive: v1.1.0 took its place'])
})

test('A version goes back, by itself or by hand: it says so, and the old one stands on top again, because GitHub shows the newest entry of a place', async t => {
  const { w, look, names, at } = await scene(t)
  await names('production', 'v1.0.0'); w.kube.healthy('refunds', 'production'); await look()
  await names('production', 'v1.1.0'); at('ten', (_, next) => ({ next, share: 10 })); await look()
  at('back', (_, next) => ({ share: 0, held: true, refused: [next.id] })); await look()
  assert.deepEqual(shown(w, 'production'), ['v1.0.0 success: Live', 'v1.1.0 failure: Went back to v1.0.0', 'v1.0.0 inactive: Its new entry says where it runs'])
  at('latest', { next: null }); await look()
  await names('production', 'v1.0.0'); at('latest', { held: false, refused: [] }); await look()
  assert.equal(shown(w, 'production').length, 3, 'nothing changed, so nothing is told')

  await names('production', 'v1.2.0'); w.kube.healthy('refunds', 'production'); await look()
  assert.deepEqual(shown(w, 'production').slice(0, 2), ['v1.2.0 success: Live', 'v1.0.0 inactive: v1.2.0 took its place'])
  at('returned', state => ({ next: state.healthy[1]!, share: 100, held: true })); await look()
  assert.deepEqual(shown(w, 'production').slice(0, 2), ['v1.0.0 success: Live', 'v1.2.0 failure: Went back to v1.0.0'])
  at('latest', state => ({ main: state.next, next: null })); await look()
  assert.deepEqual(shown(w, 'production').slice(0, 2), ['v1.0.0 success: Live', 'v1.2.0 failure: Went back to v1.0.0'])
})

test('Somebody says no, stops the app, or it falls ill: the page never says live when it is not', async t => {
  const { w, look, names, asks, at, pave } = await scene(t)
  await names('production', 'v1.0.0'); w.kube.healthy('refunds', 'production'); await names('staging', 'v1.1.0')
  const { record } = await asks('v1.1.0', 'production'); await look()
  await pave.records.end(record, 'refused', 'sofia-marques'); await look()
  assert.deepEqual(shown(w, 'production'), ['v1.0.0 success: Live', 'v1.1.0 inactive: It did not go live', 'v1.0.0 inactive: Its new entry says where it runs'])
  at('latest', { paused: ['*'] }); await look()
  assert.equal(shown(w, 'production')[0], 'v1.0.0 inactive: Stopped')
  at('latest', { paused: [], ill: new Date(Date.now() - 60_000).toISOString() }); await look()
  assert.equal(shown(w, 'production')[0], 'v1.0.0 success: Live', 'one bad minute is no news')
  at('latest', { ill: new Date(Date.now() - 360_000).toISOString() }); await look()
  assert.equal(shown(w, 'production')[0], 'v1.0.0 failure: Not healthy')
  w.kube.state('refunds', 'staging', { step: 'unhealthy' }); await look()
  assert.deepEqual(shown(w, 'staging'), ['v1.1.0 failure: Not healthy'])
})

test('Every answer of GitHub is lost, and Pave starts anew each time: no entry and no word stands there twice', async t => {
  const { w, look, names, asks, at } = await scene(t), lost = new Set<string>()
  w.github.changed = (method, path, body) => { const key = `${method} ${path} ${body}`; if (lost.has(key)) return false; lost.add(key); return true }
  const looks = async () => { for (let i = 0; i < 12; i++) await look() }
  await names('production', 'v1.0.0'); w.kube.healthy('refunds', 'production'); await looks()
  await names('staging', 'v1.1.0'); await asks('v1.1.0', 'production'); await looks()
  assert.deepEqual(shown(w, 'production'), ['v1.1.0 pending: Waits for a yes from Sofia or Yuki', 'v1.0.0 success: Live'])
  await names('production', 'v1.1.0'); at('back', (_, next) => ({ next, share: 0, held: true, refused: [next.id] })); await looks()
  assert.equal(shown(w, 'production')[0], 'v1.0.0 success: Live')
  assert.ok(shown(w, 'production').includes('v1.1.0 failure: Went back to v1.0.0'))
  for (const one of w.github.repo('product-api-refunds').deployments) assert.equal(new Set(one.statuses.map((status: any) => `${status.state} ${status.description}`)).size, one.statuses.length, `${one.description}: ${JSON.stringify(one.statuses)}`)
  assert.equal(new Set(w.github.repo('product-api-refunds').deployments.map(one => `${one.environment} ${one.payload.n}`)).size, w.github.repo('product-api-refunds').deployments.length)
  assert.ok(lost.size >= 12, `${lost.size} answers were lost`)
})

test('A version that somebody brought in by hand has no build that Pave knows: GitHub gets no entry with an invented commit, and another app is not held up', async t => {
  const { w, look, names, pave } = await scene(t)
  await names('development', 'v1.0.0')
  const cell = cellText(cellOf({ app: readApp(appFile('payments')), environment: 'development', version: 'v9.9.9', image: `sha256:${'9'.repeat(64)}`, record: 'R-900', versions: parse(VERSIONS)['v1.3.0'] }))
  w.github.addRepo('product-api-payments', { 'app.yaml': appFile('payments') }); w.github.commit('platform-deployments', { 'apps/payments/development.yaml': cell, 'apps/practice-app/development.yaml': cell.replaceAll('payments', 'practice-app') }); w.deploy()
  await look()
  assert.deepEqual([w.github.repo('product-api-payments').deployments, shown(w, 'development')], [[], ['v1.0.0 success: Healthy']])
  assert.equal((await pave.records.sql`select 1 from seen where source like 'where:pra%'`).length, 0, 'an app without a repository is none of ours')
})
