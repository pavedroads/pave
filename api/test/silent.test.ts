// Something is silent, or not there yet: the pages say it where it is missing, and everything else stays.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { cellOf, cellText, readApp } from '../cell.ts'
import { appFile, world } from './world.ts'

const OUTSIDE = 'pavedroads-pave-approval[bot]'
async function scene(t: TestContext) {
  const w = await world(t), cells = (['development', 'staging', 'production'] as const).map(environment => cellOf({ app: readApp(appFile()), environment, version: 'v1.0.0', image: `ghcr.io/pavedroads/refunds@sha256:${'a'.repeat(64)}`, record: 'R-1', versions: { api: '3.1.0' } }))
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\nplatform-clusters: platform\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile(), Dockerfile: 'FROM ghcr.io/pavedroads/images/node-26:1\n' }); w.github.addRepo('product-api-payments', {}); w.github.addRepo('product-api-payouts', {}); w.github.addRepo('platform-clusters', {})
  w.github.addRepo('platform-images', { 'node-26.yaml': 'apiVersion: pavedroads.dev/v1\nkind: Image\nname: node-26\nowner: platform\npurpose: Runs a program written for Node 26\nuse: base\nends: 2029-04\n', 'LIST.md': '## Turned down, and why\n' })
  w.github.commit('platform-deployments', Object.fromEntries(cells.map(cell => [`apps/refunds/${cell.environment}.yaml`, cellText(cell)])))
  for (const cell of cells) { w.kube.wish(cell); w.kube.healthy('refunds', cell.environment, 90) }
  const program = await w.start(), get = async (path: string, who = 'leila-haddad') => { const { status, body } = await w.call(program, who, 'GET', path); return { status, ...body } }
  return { w, program, get }
}

test('GitHub is silent: the alarms of an app come from our own records, and each rule waits for GitHub and not for Porthos', async t => {
  const { w, get } = await scene(t), was = w.github.issue('product-api-refunds', { title: 'Alarm: refunds-api: slower than promised', labels: ['alarm'], by: OUTSIDE, body: 'It is slow.' })
  was.state = 'closed'; was.closed = new Date().toISOString()
  w.github.issue('product-api-refunds', { title: 'Alarm: refunds-api: no copy is ready', labels: ['alarm'], by: OUTSIDE, body: 'Nobody answers.' })
  const known = (await get('/v1/apps/refunds/objectives')).alarms, short = (alarms: any[]) => alarms.map(({ incident, what, over }) => [incident, what, !!over]).sort()
  assert.deepEqual(known.map((one: any) => !!one.over).sort(), [false, true])
  await w.until('both have their end or their number', async () => (await get(`/v1/records/${known.find((one: any) => one.over).incident}`, 'daniel-okafor')).state === 'done')
  await get('/v1/apps/refunds/security'); await get('/v1/apps/refunds/why')
  w.github.mood = 'off'
  const page = await get('/v1/apps/refunds/objectives')
  assert.deepEqual([page.status, page.onCall.name, page.parts.length], [200, 'Chloe Dubois', 1])
  assert.deepEqual(short(page.alarms), short(known))
  const security = await get('/v1/apps/refunds/security')
  for (const other of ['', '/cost', '/why']) assert.equal((await get(`/v1/apps/refunds${other}`)).status, 200, `/v1/apps/refunds${other}`)
  assert.deepEqual([security.status, security.findings, security.rules], [200, { waitsFor: 'GitHub, which does not answer' }, { waitsFor: 'GitHub, which does not answer' }])
})

test('GitHub wants to be left alone for a while: whoever reads it knows until when, in London time', async t => {
  const { w, program, get } = await scene(t), asked = await w.call(program, 'leila-haddad', 'POST', '/v1/apps', { name: 'fees', type: 'api', purpose: 'Works out our fees', team: 'checkout', data: 'internal', tier: 'standard' })
  assert.equal(asked.status, 202, JSON.stringify(asked.body))
  w.github.mood = 'limit'
  const { status, message } = await get('/v1/apps/refunds/releases'), [, hour, minute] = /^GitHub asks us to wait until (\d\d):(\d\d)\. It is not you\.$/.exec(message) ?? []
  assert.equal(status, 503); assert.ok(hour && minute, message)
  assert.equal((await get('/v1/apps/refunds/releases')).message, message, 'and nobody asks GitHub again before that')
  // What was asked for before goes on by itself then. Until that minute no page says how long it usually takes.
  const waits = `GitHub, which answers us again at ${hour}:${minute}`, record = async () => get(`/v1/records/${asked.body.record}`)
  await w.until('it waits for GitHub', async () => (await record()).waitsFor === waits)
  assert.equal((await record()).usually, undefined)
  assert.deepEqual((await get('/v1/apps/fees')).open.map((one: any) => [one.record, one.waitsFor, one.usually]), [[asked.body.record, waits, '']])
})

test('A new app has its line in company-org, and its repository comes a minute later: Images and the morning of the team stay', async t => {
  const { w, get } = await scene(t)
  w.github.commit('product-api-refunds', { 'package.json': '{}' }, 'Bump jose', { branch: 'bump', by: 'dependabot[bot]' }); w.github.open('product-api-refunds', { title: 'Bump jose from 6.3.0 to 6.3.1', head: 'bump', by: 'dependabot[bot]' })
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-fees: checkout\n` })
  const images = await get('/v1/images')
  assert.deepEqual([images.status, images.images[0].on], [200, [{ app: 'refunds', team: 'checkout' }]])
  assert.deepEqual((await get('/v1/teams/checkout', 'sofia-marques')).morning.list.map((one: any) => one.what), ['Bump jose from 6.3.0 to 6.3.1'])
  for (const page of ['', '/objectives', '/cost', '/security']) assert.equal((await get(`/v1/apps/fees${page}`)).status, 200, `/v1/apps/fees${page}`)
  w.github.addRepo('product-api-fees', { Dockerfile: 'FROM ghcr.io/pavedroads/images/node-26:1\n' })
  assert.deepEqual((await get('/v1/images')).images[0].on.map((one: any) => one.app), ['fees', 'refunds'], 'as soon as it is there it counts')
})
