// Kills the real program after each order, each pull request and each merge of the asks that are no release: everything is there once, and the record tells it once.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import { cellOf, cellText, readApp } from '../cell.ts'
import { VERSIONS } from './company.ts'
import { afterEachChange, ask, titles, what } from './killing.ts'
import { world } from './world.ts'

const day = (days: number) => new Date(Date.now() + days * 24 * 3600_000).toISOString().slice(0, 10)
const FEES = 'apiVersion: pavedroads.dev/v1\nkind: App\nname: fees\nowner: settlement\npurpose: Does its work\ntier: standard\ndata: internal\ncomponents:\n  api:\n    type: api\n    uses: [db]\n    secrets: [BANK_KEY]\n  nightly:\n    type: job\n    schedule: "30 2 * * *"\nresources:\n  db: {type: database, purpose: Remembers every fee, keep: 5 years}\n'

async function scene(t: TestContext) {
  const w = await world(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-fees: settlement\n` })
  w.github.addRepo('product-api-fees', { 'app.yaml': FEES })
  w.github.commit('platform-deployments', { 'apps/fees/production.yaml': cellText(cellOf({ app: readApp(FEES), environment: 'production', version: 'v1.0.0', image: `sha256:${'1'.repeat(64)}`, record: 'R-900', versions: parse(VERSIONS)['v1.3.0'] })) })
  w.deploy(); w.kube.healthy('fees', 'production', 60)
  const life = await w.lives(), { records } = w.pave().pave, killed = afterEachChange(w, life, /pulls$|merge$|^PATCH pave-release|dispatches$/)     // how a commit is made is killed in the other files
  /** What pave-approval, the release controller and the people do meanwhile. */
  const obey = () => {
    w.approve()
    const order = w.kube.order('fees', 'production')
    if (order) w.kube.state('fees', 'production', state => (state.asked === order.id ? {} : { asked: order.id, ...(order.do === 'retire' ? { step: 'retired' as const } : { paused: order.do === 'pause' ? [...state.paused, order.part ?? '*'] : state.paused.filter(one => one !== order.part) }) }))
  }
  /** One ask from its beginning to its end, with the words that its record has to have. */
  const goes = async (who: string, path: string, body: object, words: string[], yes?: { by: string; permit?: object }) => {
    const said = await ask(w, life, who, path, body), record: string = said.body.record
    assert.equal(said.status, 202, `${path}: ${JSON.stringify(said.body)}`)
    if (yes) await ask(w, life, 'pave-approval', '/v1/approval/answers', { record, answer: 'yes', ...yes })
    await w.until(`${path} ends`, async () => (await records.row(record))!.state !== 'open', obey, 25)
    assert.deepEqual(await what(records, record), ['asked', ...words, 'done'], path)
    return record
  }
  return { w, life, records, killed, goes }
}
const file = (w: Awaited<ReturnType<typeof world>>, repository: string, path: string) => parse(w.github.file(repository, path) ?? 'null')

test('A partner, a team and somebody who changes the team, killed after each change: one request each', async t => {
  const { w, killed, goes } = await scene(t)
  const bank = await goes('ravi-shah', '/v1/partners', { partner: 'bank', app: 'fees', reason: 'Send the money at night', sends: ['account', 'amount'], ends: day(100), purpose: 'Pays businesses out', addresses: { staging: ['test.bank.example'], production: ['api.bank.example'] } }, ['merged'])
  assert.deepEqual([file(w, 'security-guardrails', 'partners/bank.yaml').openTo.fees.record, titles(w, 'security-guardrails').length], [bank, 1], titles(w, 'security-guardrails').join('\n'))

  await goes('leila-haddad', '/v1/teams', { name: 'merchants', purpose: 'Helps businesses to start', buddy: 'checkout', members: { 'ines-costa': 'engineer' } }, ['merged'])
  await goes('sofia-marques', '/v1/teams/checkout/people', { person: 'owen-price', to: 'settlement', reason: 'Owen knows the bank' }, ['merged'])
  assert.equal(titles(w, 'company-org').length, 2, titles(w, 'company-org').join('\n'))
  assert.deepEqual([file(w, 'company-org', 'teams/checkout.yaml').members['owen-price'], file(w, 'company-org', 'teams/settlement.yaml').members['owen-price']], [undefined, 'engineer'])
  assert.equal(w.github.file('company-org', 'repositories.yaml')!.match(/^team-merchants:/gm)!.length, 1)
  assert.ok(killed.length >= 8, `killed ${killed.length} times: ${killed.join(', ')}`)
})

test('Pause, resume, a secret, a move and the end of an app, killed after each change: every order and every line once', async t => {
  const { w, life, records, killed, goes } = await scene(t), cell = () => file(w, 'platform-deployments', 'apps/fees/production.yaml')
  const stop = await goes('ravi-shah', '/v1/apps/fees/pause', { component: 'nightly', reason: 'The bank asks us to wait' }, ['ordered', 'done', 'not-told', 'stays-stopped'])     // no request brought fees here, so there is no page to tell it on
  assert.equal(cell().components.nightly.paused, stop)
  await goes('ravi-shah', '/v1/apps/fees/resume', { component: 'nightly' }, ['ordered', 'done', 'not-told', 'goes-on'])
  assert.equal(cell().components.nightly.paused, undefined)

  const sealed = randomBytes(90).toString('base64url'), said = await ask(w, life, 'ravi-shah', '/v1/secrets', { app: 'fees', component: 'api', name: 'BANK_KEY', environment: 'production', sealed }), { record } = said.body
  assert.equal(said.status, 202, JSON.stringify(said.body))
  await ask(w, life, 'pave-approval', '/v1/approval/answers', { record, answer: 'yes', by: 'chloe-dubois', permit: { a: 'permit' } })
  life.kill()
  const letters = async () => (await w.call(life, 'letterbox-production', 'GET', '/v1/letters').catch(() => undefined))?.body as any[] | undefined
  const [letter] = await w.until('the letter', async () => { const all = await letters(); return all?.length && all }, undefined, 25)
  assert.deepEqual([letter.sealed, letter.permit], [sealed, { a: 'permit' }])
  life.kill()
  await ask(w, life, 'letterbox-production', `/v1/letters/${record}`, { done: true })
  await w.until('the secret is there', async () => (await records.row(record))!.state === 'done', undefined, 25)
  assert.deepEqual([...await records.sql`select sealed from letters where sealed is not null`], [])

  await goes('ravi-shah', '/v1/apps/fees/move', { team: 'checkout' }, ['moved'])
  assert.deepEqual([file(w, 'company-org', 'repositories.yaml')['product-api-fees'], file(w, 'product-api-fees', 'app.yaml').owner], ['checkout', 'checkout'])
  await goes('leila-haddad', '/v1/apps/fees/retire', {}, ['agreed', 'closed', 'retired'], { by: 'sofia-marques' })
  assert.deepEqual([cell(), file(w, 'company-org', 'repositories.yaml')['product-api-fees']], [null, { team: 'checkout', retired: day(0) }])
  const all = titles(w, 'platform-deployments')
  assert.equal(new Set(all).size, all.length, all.join('\n'))
  assert.ok(killed.length >= 14, `killed ${killed.length} times: ${killed.join(', ')}`)
})
