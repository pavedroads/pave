// Who may ask for what. The same walk as in `who-reads.test.ts`, through every call of the contract that changes something. Each ask says `?plan=yes`, so nothing happens.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { calls } from '@pavedroads/specs/api'
import { cellOf, cellText, readApp } from '../cell.ts'
import { AGENTS } from './our-agents.ts'
import { WHO } from './who.ts'
import { appFile, world } from './world.ts'

/** What each call is asked for. Everything about refunds, which belongs to Checkout, and has a job. */
const why = 'A question of rights', BODY: Record<string, object> = {
  '/v1/apps': { name: 'gift-cards', team: 'checkout', type: 'api', language: 'node', purpose: 'Sells gift cards', tier: 'standard', data: 'internal' },
  '/v1/apps/{app}/pause': { reason: why }, '/v1/apps/{app}/stop': { reason: why }, '/v1/apps/{app}/resume': { reason: why }, '/v1/apps/{app}/start': { component: 'tidy', reason: why },
  '/v1/apps/{app}/rollback': { reason: why }, '/v1/apps/{app}/go-on': { reason: why }, '/v1/apps/{app}/move': { team: 'settlement', reason: why }, '/v1/apps/{app}/retire': { reason: why },
  '/v1/releases': { app: 'refunds', reason: why }, '/v1/partners': { partner: 'card-processor', app: 'refunds', reason: why, sends: ['amount'] },
  '/v1/exceptions': { rule: 'SEC-04', app: 'refunds', reason: why, protects: 'Nobody can call it from outside' }, '/v1/access': { app: 'refunds', environment: 'staging', reason: why }, '/v1/access/{record}/words': { word: 'health' },
  '/v1/secrets': { app: 'refunds', component: 'api', name: 'CARD_PROCESSOR_KEY', environment: 'staging' }, '/v1/teams': { name: 'loans', buddy: 'checkout', purpose: 'Lends money to small businesses', budget: 400 },
  '/v1/teams/{team}/people': { person: 'owen-price', to: 'settlement' }, '/v1/teams/{team}/retire': { reason: why }, '/v1/agents/{agent}/pause': { reason: why }, '/v1/agents/{agent}/resume': { reason: why },
}
/** Some answers know a closer rule than the words of the contract. It stands here, with everybody whom it leaves out. */
const but = (...names: string[]): string[] => Object.keys(WHO).filter(who => !names.includes(who))
const CLOSER: Record<string, { rule: RegExp; out: string[] }> = {
  '/v1/access/{record}/words': { rule: /only Leila sees it/, out: but('leila-haddad') },
  '/v1/records/{record}/yes': { rule: /You asked for this. Somebody else has to agree/, out: ['leila-haddad'] },
  '/v1/records/{record}/take-back': { rule: /only Leila can take it back/, out: but('leila-haddad') },
  '/v1/records/{record}/not-me': { rule: /You do not stand in/, out: but('leila-haddad') },
}
/** These stand in the contract, and Pave does not have them yet. Whoever builds them takes the line away, and then the walk goes there too. */
const NOT_YET = ['/v1/messages/{message}/again', '/v1/messages/{message}/drop']

async function scene(t: TestContext) {
  const w = await world(t), file = appFile('refunds', 'checkout', '    settings: {REFUND_WINDOW_DAYS: 90}\n    secrets: [CARD_PROCESSOR_KEY]\n  tidy:\n    type: job\n    schedule: "0 3 * * *"\n')
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': file }); w.github.addRepo('product-api-payments', {}); w.github.addRepo('product-api-payouts', {}); w.github.addRepo('platform-agents', AGENTS)
  for (const environment of ['staging', 'production']) {
    const cell = cellOf({ app: readApp(file), environment, version: 'v1.0.0', image: `ghcr.io/pavedroads/refunds@sha256:${'a'.repeat(64)}`, record: 'R-1', versions: { api: '3.1.0', job: '1.3.0' } } as any)
    w.github.commit('platform-deployments', { [`apps/refunds/${environment}.yaml`]: cellText(cell) }); w.kube.wish(cell); w.kube.healthy('refunds', environment)
  }
  const program = await w.start(), look = (await w.call(program, 'leila-haddad', 'POST', '/v1/access', { app: 'refunds', environment: 'staging', reason: 'Refunds are stuck' })).body.record
  return { w, program, look }
}

test('Every call of the contract that changes something hears exactly the people and programs that the contract names', async t => {
  const { w, program, look } = await scene(t), words: Record<string, string> = { app: 'refunds', team: 'checkout', record: look, agent: 'upkeep', message: 'ledger-41', task: 'R-1' }
  const asking = calls.filter(({ method, operation }) => method === 'POST' && (operation['x-who'] as string[]).some(word => ['person', 'team', 'on-call', 'security'].includes(word))), wrong: string[] = []
  assert.ok(asking.length >= 25, `found only ${asking.length}`)
  for (const { path, operation } of asking) {
    const may = operation['x-who'] as string[], address = `${path.replace(/\{(\w+)\}/g, (_, word: string) => words[word] ?? assert.fail(`no example for ${word} in ${path}`))}?plan=yes`, body = BODY[path]
    if (!body && !path.startsWith('/v1/records/') && !NOT_YET.includes(path)) wrong.push(`${path} has no example here`)
    const none = await fetch(`http://127.0.0.1:${program.port}${address}`, { method: 'POST', body: JSON.stringify(body ?? {}) })
    if (none.status !== 401) wrong.push(`${path}: somebody without a pass gets ${none.status}`)
    await Promise.all(Object.entries(WHO).map(async ([who, are]) => {
      const { status, body: said } = await w.call(program, who, 'POST', address, body), closer = CLOSER[path], named = may.some(word => are.includes(word)), out = !named || !!closer?.out.includes(who)
      if (NOT_YET.includes(path)) return void (status !== 404 && wrong.push(`${path} is there now, so take its line out of NOT_YET`))
      if ((status === 401 || status === 403) !== out) wrong.push(`${path}: ${who} gets ${status} "${said.message ?? said.would}", and the contract names ${may}`)
      else if (out && named && !closer!.rule.test(said.message)) wrong.push(`${path}: ${who} reads "${said.message}"`)
      else if (!out && (status === 400 || status === 404)) wrong.push(`${path}: ${who} gets ${status} "${said.message}", so nobody learns whether they may`)
    }))
  }
  assert.deepEqual(wrong, [])
})

test('Security stops every app and lets it go on, and starts no job of a team', async t => {
  const { w, program } = await scene(t), start = async (who: string) => { const { status, body } = await w.call(program, who, 'POST', '/v1/apps/refunds/start?plan=yes', { component: 'tidy', reason: 'Tidy up' }); return [status, body.message ?? body.would[0]] }
  assert.deepEqual(await start('daniel-okafor'), [403, 'refunds belongs to Checkout. An engineer or an approver of that team can do it, or whoever is on call.'])
  assert.deepEqual(await start('chloe-dubois'), [200, 'one run of refunds/tidy in production'])
  assert.equal((await w.call(program, 'daniel-okafor', 'POST', '/v1/apps/refunds/stop', { component: 'tidy', reason: 'Somebody is inside' })).status, 202)
  const stand = () => w.kube.maps.get('pave-release-refunds-production')!, { ask, state } = await w.until('the order is there', () => { const { data } = stand(); return data.ask && { ask: JSON.parse(data.ask), state: JSON.parse(data.state!) } })
  stand().data.state = JSON.stringify({ ...state, asked: ask.id, paused: ['tidy'] })
  assert.deepEqual(await start('leila-haddad'), [403, 'Security stopped refunds/tidy, and only Security starts it again.'])
  assert.deepEqual(await start('daniel-okafor'), [200, 'refunds/tidy goes on in production, and its data stays'])
})
