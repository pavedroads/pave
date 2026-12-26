// Where a person can open an app. GitHub's button, the page of a run record, the answer for one app and the plan of a new one all ask the same function, so none of them can guess.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import { pagesOf, placeOf, type Opens } from '../../cells/cells.ts'
import { listOf } from '../apps.ts'
import { cellOf, cellText, readApp } from '../cell.ts'
import { PLACES } from '../pave.ts'
import { Where } from '../where.ts'
import { VERSIONS } from './company.ts'
import { world } from './world.ts'

const { resolve } = createRequire(import.meta.url), APPS = { 'merchant-app': 'checkout', payments: 'checkout', refunds: 'checkout', ledger: 'settlement', payouts: 'settlement' }
const there = (path: string): string => readFileSync(resolve(`@pavedroads/specs/company/${path}`), 'utf8'), lines = listOf(there('company-org/repositories.yaml'))
/** app.yaml of the five apps, as it stands in the example company of `company-specs`. */
const file = (app: string): string => there(`${lines.get(app)!.repository}/app.yaml`)
const image = (app: string): string => `sha256:${(Object.keys(APPS).indexOf(app) + 1).toString().repeat(64)}`
const cell = (app: string, environment: string) => cellOf({ app: readApp(file(app)), environment, version: 'v1.0.0', image: image(app), record: 'R-1', versions: parse(VERSIONS)['v1.3.0'] })
const pages = (one: Opens, number?: number): string[] => pagesOf(one, placeOf(one, number)), at = (name: string) => `http://${name}.pavedroads.localhost:7080`

/** All five run everywhere, each with a build that Pave knows. */
async function company(t: TestContext) {
  const w = await world(t), { pave } = w.pave()
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')!.replace(/^product-api-(payments|payouts): .*\n/gm, '')}${Object.entries(APPS).map(([app, team]) => `product-api-${app}: ${team}\n`).join('')}` })
  for (const [app, team] of Object.entries(APPS)) {
    w.github.addRepo(`product-api-${app}`, { 'app.yaml': file(app) })
    await pave.records.begin({ ask: 'image', app, team, person: 'leila-haddad', what: { image: image(app) }, caller: 'test', key: app, steps: [{ name: 'proofs', input: { image: image(app), commit: w.github.main(`product-api-${app}`).sha, build: 'v1.3.0' } }] })
  }
  w.github.commit('platform-deployments', Object.fromEntries(Object.keys(APPS).flatMap(app => PLACES.map(place => [`apps/${app}/${place}.yaml`, cellText(cell(app, place))]))))
  w.deploy()
  for (const app of Object.keys(APPS)) w.kube.healthy(app, 'production')
  const shown = (app: string, place: string) => w.github.repo(`product-api-${app}`).deployments.find(one => one.environment === place)!.statuses
  return { w, pave, shown, look: () => new Where(pave).look() }
}

test('merchant-app and payments open to everybody, payouts to one team, and refunds and ledger only to programs', () => {
  assert.deepEqual(Object.fromEntries(Object.keys(APPS).map(app => [app, PLACES.map(place => pages(cell(app, place)))])), {
    'merchant-app': [['merchant-app.development'], ['merchant-app.staging'], ['merchant-app.production']],                // its assistant is for the agents of our customers
    payments: [['payments.development'], ['payments.staging'], ['payments.production']],
    refunds: [['refunds.development'], ['refunds.staging'], []],                                                          // before production the team can look at everything
    ledger: [['ledger.development'], ['ledger.staging'], []],
    payouts: [['desk-payouts.staff.development', 'payouts.development'], ['desk-payouts.staff.staging', 'payouts.staging'], ['desk-payouts.staff.production']],
  })
})

test('Two pages in one app: the one for everybody comes first, whatever comes first in the file, and a test copy has its own way', () => {
  const page = (openTo?: string[], type = 'web 3.1.0') => ({ type, ...(openTo ? { openTo } : {}) }), app = (environment: string, components: Opens['components']): Opens => ({ app: 'shop', environment, components })
  const two = { desk: page(['staff']), api: page(['public'], 'api 3.1.0'), web: page(['public', 'team/checkout']) }
  assert.deepEqual(pages(app('production', two)), ['shop.production', 'api-shop.production', 'shop.staff.production', 'desk-shop.staff.production'])
  assert.deepEqual(pages(app('preview', two), 41), ['shop-pr-41.staff.development', 'desk-shop-pr-41.staff.development', 'api-shop-pr-41.staff.development'])
  assert.deepEqual(pages(app('production', { api: page(['agents', 'partner/bank', 'payouts'], 'api 3.1.0') })), [], 'an agent, a partner and another app are programs')
  assert.deepEqual([pages(app('development', { worker: page(undefined, 'worker 2.0.4') })), pages(app('staging', { job: page(undefined, 'job 1.3.0') }))], [[], []], 'what answers no calls has no address')
})

test("GitHub's button leads to the page of the app, and there is none where only programs call it", async t => {
  const { shown, look } = await company(t), button = (app: string) => PLACES.map(place => shown(app, place)[0].environment_url)
  await look()
  assert.deepEqual(button('payouts'), [at('desk-payouts.staff.development'), at('desk-payouts.staff.staging'), at('desk-payouts.staff.production')], 'only people of Settlement get in, and they get in there')
  assert.deepEqual(button('refunds'), [at('refunds.development'), at('refunds.staging'), undefined], 'in production only the card processor and one app call it')
  assert.deepEqual(button('ledger'), [at('ledger.development'), at('ledger.staging'), undefined])
  assert.deepEqual([button('merchant-app')[2], button('payments')[2]], [at('merchant-app.production'), at('payments.production')])
})

test('GitHub was told a wrong address before: Pave puts it right by itself, once, and says nothing else again', async t => {
  const { pave, shown, look } = await company(t), { sql } = pave.records, wrong = { payouts: at('desk-payouts.production'), refunds: at('refunds.production') }
  await look()
  const before = Object.fromEntries(Object.keys(APPS).map(app => [app, PLACES.map(place => shown(app, place).length)]))
  // As it stood before: Pave had written down the words and no address, and GitHub had the wrong one.
  for (const { source, mark } of await sql<{ source: string; mark: string }[]>`select source, mark from seen where source like 'where:%'`) await sql`update seen set mark = ${JSON.stringify({ ...JSON.parse(mark), lines: JSON.parse(mark).lines.map(({ opens, ...line }: any) => line) })} where source = ${source}`
  for (const [app, address] of Object.entries(wrong)) shown(app, 'production')[0].environment_url = address
  await look(); await look()
  for (const [app, right] of [['payouts', at('desk-payouts.staff.production')], ['refunds', undefined]] as const) {
    const [now, was] = shown(app, 'production')
    assert.deepEqual([now.environment_url, now.state, now.description, was.environment_url], [right, 'success', 'Live', wrong[app]], app)
    before[app]![2]!++
  }
  assert.deepEqual(Object.fromEntries(Object.keys(APPS).map(app => [app, PLACES.map(place => shown(app, place).length)])), before, 'one word more for each wrong address, and none for the others')
})

test('The record of a version names the page of the app, also when one team alone may open it', async t => {
  const w = await world(t), { pave } = await w.start()
  w.github.addRepo('product-api-payouts', { 'app.yaml': file('payouts') }); w.build('payouts')
  const record = await w.until('it is healthy in staging', async () => (await pave.records.sql<{ record: string }[]>`select record from records join entries using (record) where ask = 'image' and what = 'healthy' group by record having count(*) = 2`)[0]?.record, () => { w.approve(); w.deploy() })
  assert.deepEqual((await pave.records.entries(record)).filter(entry => entry.what === 'healthy').map(entry => entry.data.address), [at('desk-payouts.staff.development'), at('desk-payouts.staff.staging')])
})

test('Whoever asks about an app hears where it opens in each place, and a place without it is not named', async t => {
  const { w } = await company(t), program = await w.start(), opens = async (app: string) => (await w.call(program, 'leila-haddad', 'GET', `/v1/apps/${app}`)).body.addresses
  assert.deepEqual(await opens('payouts'), { production: [at('desk-payouts.staff.production')], staging: [at('desk-payouts.staff.staging'), at('payouts.staging')], development: [at('desk-payouts.staff.development'), at('payouts.development')] })
  assert.deepEqual(await opens('refunds'), { production: [], staging: [at('refunds.staging')], development: [at('refunds.development')] })
  w.github.commit('platform-deployments', { 'apps/refunds/production.yaml': null as any })
  await w.until('Pave has read it', async () => !('production' in await opens('refunds')))
})
