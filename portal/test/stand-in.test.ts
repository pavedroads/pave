// The stand-in keeps the promises that Pave's API has to keep towards the pages. The same list can be tried on the real API.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, test } from 'node:test'
import { company } from '../stand-in/company.ts'
import { pave } from '../stand-in/pave.ts'
import type { Pass } from '../stand-in/sign-in.ts'

// Here the name of the person is the pass. The real check of a pass is tried in pages.test.ts.
const api = pave(pass => (pass ? { preferred_username: pass, azp: 'portal', aud: ['pave'], exp: 0 } as Pass : undefined))
const server = createServer((request, response) => api(request, response, new URL(request.url!, 'http://api')))
await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
after(() => server.close())
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

const ask = async (path: string, person = '', order?: { key?: string; body?: object }) => {
  const response = await fetch(base + path, {
    method: order ? 'POST' : 'GET',
    headers: { ...(person && { authorization: `Bearer ${person}` }), ...(order?.key && { 'idempotency-key': order.key }) },
    body: order && JSON.stringify(order.body ?? {}),
  })
  return { status: response.status, ...(await response.json() as any) }
}
const moment = (name: string) => fetch(`${base}/stand-in?moment=${name}`)
const apps = Object.keys(company)

test('Every call answers at every moment, and has the time of its answer', async () => {
  for (const name of ['first-minutes', 'morning', 'after-the-night', 'half-way', 'figures-stop', 'first-day']) {
    await moment(name)
    const calls = [
      '/v1/apps', '/v1/images', ...['checkout', 'settlement', 'merchants', 'platform', 'security'].map(team => `/v1/teams/${team}`),
      ...apps.flatMap(app => ['', '/cost', '/objectives', '/releases', '/security'].map(tab => `/v1/apps/${app}${tab}`)), ...apps.map(app => `/v1/records?about=${app}`),
    ]
    for (const call of calls) {
      const answer = await ask(call, 'leila-haddad')
      assert.equal(answer.status, 200, `${name}: ${call}`)
      assert.match(answer.asOf, /^2027-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, call)
    }
  }
  await moment('morning')
})

test('Every link to code leads to the repository of the app, which has its type in front of the name', async () => {
  for (const [app, repository] of [['refunds', 'product-api-refunds'], ['merchant-app', 'product-web-merchant-app']]) {
    const answers = await Promise.all(['', '/releases'].map(tab => ask(`/v1/apps/${app}${tab}`, 'leila-haddad'))), links = [...JSON.stringify(answers).matchAll(/https:\/\/github\.com\/pavedroads\/(?!team-|platform-images\b|company-org\b)([\w-]+)/g)].map(([, name]) => name)
    assert.ok(links.length > 2, app)
    assert.deepEqual([...new Set(links)], [repository])
  }
})

test('Somebody types the name of the repository: the answer is that of the app', async () => {
  for (const path of ['/v1/apps/refunds', '/v1/apps/refunds/releases', '/v1/records?about=refunds']) assert.deepEqual(await ask(path.replace('refunds', 'product-api-refunds'), 'leila-haddad'), await ask(path, 'leila-haddad'), path)
})

test('Without a pass there is no answer', async () => {
  assert.equal((await ask('/v1/apps')).status, 401)
  assert.equal((await ask('/v1/apps', 'a-stranger')).status, 403)
})

test('Every no has a sentence', async () => {
  for (const path of ['/v1/apps/nothing', '/v1/teams/nobody', '/v1/apps/refunds/nothing', '/v1/records?about=nothing', '/v1/records/R-1', '/v2/apps']) {
    const answer = await ask(path, 'owen-price')
    assert.equal(answer.status, 404, path)
    assert.ok(answer.message.length > 10, path)
  }
})

test('Logs are for the team and for who is on call', async () => {
  const no = { no: 'Logs of refunds are for Checkout and who is on call' }
  assert.deepEqual((await ask('/v1/apps/refunds', 'ines-carvalho')).logs, no)
  assert.deepEqual((await ask('/v1/apps/refunds', 'auditor')).logs, no)
  assert.equal((await ask('/v1/apps/refunds', 'leila-haddad')).logs, undefined)
  assert.equal((await ask('/v1/apps/refunds', 'chloe-dubois')).logs, undefined)
})

test('A team reads its own run records, and who is on call those of incidents', async () => {
  for (const person of ['owen-price', 'amara-mensah', 'auditor']) assert.equal((await ask('/v1/records/R-1088', person)).state, 'done', person)
  assert.equal((await ask('/v1/records/R-1093', 'chloe-dubois')).incident, 'INC-209')
  for (const person of ['ines-carvalho', 'chloe-dubois']) {
    const no = await ask('/v1/records/R-1088', person)
    assert.deepEqual([no.status, no.message], [403, 'Only Checkout, Security and the auditor read R-1088.'], person)
  }
})

test('Every run record that an answer names is there', async () => {
  const named = new Set<string>()
  for (const name of ['first-minutes', 'morning', 'after-the-night', 'half-way', 'figures-stop', 'first-day']) {
    await moment(name)
    for (const app of apps) for (const call of ['', '/objectives', '/releases', '/security']) (JSON.stringify(await ask(`/v1/apps/${app}${call}`, 'auditor')).match(/\b(R|E|INC)-\d+/g) ?? []).forEach(record => named.add(record))
    for (const call of [...apps.map(app => `/v1/records?about=${app}`), '/v1/teams/settlement']) (JSON.stringify(await ask(call, 'auditor')).match(/\b(R|E|INC)-\d+/g) ?? []).forEach(record => named.add(record))
  }
  await moment('morning')
  assert.ok(named.size > 10)
  for (const record of named) assert.equal((await ask(`/v1/records/${record}`, 'auditor')).record, record)
})

test('What is open in an app is for its team, Security and the auditor', async () => {
  for (const person of ['marta-nowak', 'amara-mensah', 'auditor']) assert.equal((await ask('/v1/apps/payouts/security', person)).findings.list.length, 1, person)
  const other = await ask('/v1/apps/payouts/security', 'ines-carvalho')
  assert.deepEqual(other.findings, { no: 'What is open in payouts is for Settlement and Security' })
  assert.ok(other.rules.list.every((rule: { answer: string }) => rule.answer === 'passed'), 'the list of rules must not tell it either')
})

test('Pressing twice sends a message once', async () => {
  const first = await ask('/v1/messages/ledger-41/again', 'marta-nowak', { key: 'one' })
  const second = await ask('/v1/messages/ledger-41/again', 'marta-nowak', { key: 'one' })
  assert.equal(first.status, 202)
  assert.equal(first.record, second.record)
  assert.equal((await ask('/v1/messages/ledger-41/again', 'marta-nowak', {})).status, 400, 'without a key')
  assert.equal((await ask('/v1/messages/ledger-41/drop', 'ines-carvalho', { key: 'two' })).status, 403)
})
