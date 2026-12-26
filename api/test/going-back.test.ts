// Both halves of an order joined: what a person types at the API, and what the real release controller does with it.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import type { State } from '../../cells/cells.ts'
import { ask, production, type Facts } from '../../releases/releases.ts'
import { cellOf, cellText, readApp } from '../cell.ts'
import { nameOf } from '../maps.ts'
import { VERSIONS, appFile } from './company.ts'
import { world } from './world.ts'

const good = { all: 1350, bad: 2, slow: 0.1 }, fine = { all: 250, bad: 0, slow: 0.1 }, worse = { all: 150, bad: 6, slow: 0.1 }
const cell = (version: string, digit: number) => cellText(cellOf({ app: readApp(appFile()), environment: 'production', version, image: `sha256:${String(digit).repeat(64)}`, record: 'R-900', versions: parse(VERSIONS)['v1.3.0'] }))

/** refunds in production: all but the last of these versions came out well, and the last one is on its way. */
async function scene(t: TestContext, ...versions: string[]) {
  const w = await world(t), name = nameOf('refunds', 'production')
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() })
  let now = Date.now()
  const data = () => Object.fromEntries(Object.entries(w.kube.maps.get(name)!.data).map(([key, value]) => [key, JSON.parse(value)])) as any
  /** One look of the release controller. */
  const look = (seconds = 10, facts: Partial<Facts> = {}): State => {
    const { wish, state, ask: order } = data(), all: Facts = { now: new Date(now += seconds * 1000), figures: true, engine: true, mainReady: true, nextReady: true, shared: true, runs: {}, before: [], calls: { api: { old: good, fresh: fine, goal: 0.5 } }, ...facts }
    const turn = order && order.id !== state.asked ? ask(state, order, all) : production(state, wish.release, all)
    w.kube.state('refunds', 'production', turn.state, turn.say)
    return turn.state
  }
  const until = (step: string) => { for (let i = 0; i < 5000; i++) if (look().step === step) return; throw new Error(`never ${step}`) }
  const [first, ...later] = versions
  w.github.commit('platform-deployments', { 'apps/refunds/production.yaml': cell(first!, 1) }); w.deploy(); w.kube.healthy('refunds', 'production')
  later.forEach((version, n) => { w.github.commit('platform-deployments', { 'apps/refunds/production.yaml': cell(version, n + 2) }); w.deploy(); until('starting'); if (n < later.length - 1) until('latest') })
  const program = await w.start(), call = async (who: string, what: string, body: object = {}) => { const { status, body: said } = await w.call(program, who, 'POST', `/v1/apps/refunds/${what}`, { reason: 'INC-209', ...body }); return { status, ...said } }
  return { w, program, call, look, until, data, back: (who: string) => call(who, 'rollback'), state: () => data().state as State }
}
const already = (words: string) => (said: any) => { assert.equal(said.status, 409); assert.equal(said.message, words); return true }

test('v1.2.0 goes back by itself, and Chloe, who was called, types the way back as well: v1.1.0 stays, and nobody lands at v1.0.0', async t => {
  const { back, look, until, state } = await scene(t, 'v1.0.0', 'v1.1.0', 'v1.2.0')
  until('ten')
  look(130, { calls: { api: { old: good, fresh: worse, goal: 0.5 } } })
  assert.equal(state().step, 'back')
  assert.match((await back('chloe-dubois')).message, /^refunds goes back to v1\.1\.0 already/)
  until('latest')
  const said = await back('chloe-dubois')
  assert.deepEqual([said.status, state().main!.version, state().healthy.map(one => one.version)], [422, 'v1.1.0', ['v1.1.0']], 'no record of ours brought it back here, so there is only nothing older')
})

test('Chloe goes back, and a minute later Yuki types the same: they read who did it, and every call stays where it is well', async t => {
  const { back, look, until, state } = await scene(t, 'v1.0.0', 'v1.1.0', 'v1.2.0')
  until('ten')
  const one = await back('chloe-dubois')
  assert.deepEqual([one.status, one.from, one.to], [202, 'v1.2.0', 'v1.1.0'])
  look(5)
  already(`refunds goes back to v1.1.0 already: ${one.record}. Is v1.1.0 ill too? There is no older version to go to, so stop the app then.`)(await back('yuki-tanaka'))
  until('latest')
  const two = await back('yuki-tanaka')
  already(`refunds is back at v1.1.0 already: ${one.record}. Is v1.1.0 ill too? There is no older version to go to, so stop the app then.`)(two)
  assert.deepEqual([two.record, two.fix, state().main!.version], [one.record, 'pave app pause refunds', 'v1.1.0'])
})

for (const step of ['settling', 'moving']) test(`At the end of a release, in the step ${step}, one person goes back, to the version right before it`, async t => {
  const { back, look, until, state } = await scene(t, 'v1.0.0', 'v1.1.0', 'v1.2.0')
  until(step)
  const said = await back('chloe-dubois')
  assert.deepEqual([said.status, said.from, said.to], [202, 'v1.2.0', 'v1.1.0'])
  assert.deepEqual([look(5).step, state().main!.version], ['back', 'v1.1.0'], 'and the release controller does exactly that')
})

test('While somebody goes back after a release, nobody else is told to stop the app', async t => {
  const { back, look, until, state } = await scene(t, 'v1.0.0', 'v1.1.0')
  until('latest')
  const one = await back('chloe-dubois')
  look(5)
  assert.equal(state().step, 'returning')
  already(`refunds goes back to v1.0.0 already: ${one.record}. Is v1.0.0 ill too? There is no older version to go to, so stop the app then.`)(await back('yuki-tanaka'))
  until('returned'); assert.equal((await back('yuki-tanaka')).status, 409)
  until('latest')
  assert.deepEqual([state().main!.version, (await back('yuki-tanaka')).message.split('. ')[0]], ['v1.0.0', `refunds is back at v1.0.0 already: ${one.record}`])
})

test('Chloe goes back, and in the same second Leila stops a component: both happen, one after the other', async t => {
  const { w, program, back, call, look, data, state } = await scene(t, 'v1.0.0', 'v1.1.0')
  const one = await back('chloe-dubois'), two = await call('leila-haddad', 'pause', { component: 'api' })
  assert.deepEqual([one.status, two.status, data().ask.do], [202, 202, 'rollback'], 'the second order waits, and does not go over the first')
  look(5)
  await w.until('the second one is given', () => data().ask.do === 'pause')
  look(5)
  assert.deepEqual([state().main!.version, state().next?.version ?? 'nothing beside it', state().paused, state().held], ['v1.0.0', 'v1.1.0', ['api'], true])
  await w.until('both hear it', async () => (await program.pave.records.sql`select 1 from entries where record in ${program.pave.records.sql([one.record, two.record])} and what in ('calls-went-back', 'done')`).length >= 2, () => { w.approve() })
})

test('Security stops refunds, and seconds later Leila wants it back: only Security starts it, also before Git has the line', async t => {
  const { call, look, state } = await scene(t, 'v1.0.0', 'v1.1.0')
  assert.equal((await call('amara-nwosu', 'pause')).status, 202)
  look(5)
  assert.deepEqual(state().paused, ['*'])
  for (const body of [{}, { component: 'api' }]) assert.equal((await call('leila-haddad', 'resume', body)).status, 403, JSON.stringify(body))
  assert.equal((await call('amara-nwosu', 'resume')).status, 202)
  look(5)
  assert.deepEqual(state().paused, [])
})
