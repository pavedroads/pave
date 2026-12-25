// Who may read what. `x-who` of each reading call in the contract of `specs` is the rule, and here every kind of person and program tries every one of them.
// A call that comes new into the contract is tried by itself. So the contract and the code can't say two things for long.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { calls } from '@pavedroads/specs/api'
import { cellOf, cellText, readApp } from '../cell.ts'
import { AGENTS } from './our-agents.ts'
import { appFile, world } from './world.ts'

/** Who tries, and the words of the contract that are true for them. refunds belongs to Checkout, and Chloe of Settlement is on call. */
const WHO: Record<string, string[]> = {
  'leila-haddad': ['person', 'team'], 'sofia-marques': ['person', 'team'], 'ben-whitfield': ['person'],             // an engineer, an approver, and Product
  'ravi-shah': ['person'], 'chloe-dubois': ['person', 'on-call'], 'daniel-okafor': ['person', 'security'], 'tom-fischer': ['person', 'platform'],
  'an-auditor': ['guest'], 'nobody-we-know': [],
  'pave-approval': ['pave-approval'], 'letterbox-production': ['letterbox'], 'look-door-production': ['look-door'],
}
/** Some answers know a closer rule than the words of the contract. It stands here, with everybody whom it leaves out. Of an incident whoever is on call reads the record too. */
const CLOSER: Record<string, { rule: RegExp; out: string[] }> = {
  '/v1/records/{record}': { rule: /is for Checkout, for Security, and for whoever stands in it/, out: ['ravi-shah', 'chloe-dubois', 'tom-fischer'] },
  '/v1/access/{record}': { rule: /only Leila sees it/, out: Object.keys(WHO).filter(who => who !== 'leila-haddad') },
}

async function scene(t: TestContext) {
  const w = await world(t), file = appFile()
  w.github.commit('org', { 'repositories.yaml': `${w.github.file('org', 'repositories.yaml')}refunds: checkout\n` })
  w.github.addRepo('refunds', { 'app.yaml': file }); w.github.addRepo('payments', {}); w.github.addRepo('payouts', {}); w.github.addRepo('agents', AGENTS)
  for (const environment of ['staging', 'production']) {
    const cell = cellOf({ app: readApp(file), environment, version: 'v1.0.0', image: `ghcr.io/pavedroads/refunds@sha256:${'a'.repeat(64)}`, record: 'R-1', versions: { api: '3.1.0' } } as any)
    w.github.commit('deployments', { [`apps/refunds/${environment}.yaml`]: cellText(cell) }); w.kube.wish(cell); w.kube.healthy('refunds', environment)
  }
  const program = await w.start(), look = (await w.call(program, 'leila-haddad', 'POST', '/v1/access', { app: 'refunds', environment: 'staging', reason: 'Refunds are stuck' })).body.record
  return { w, program, look }
}

test('Every reading call of the contract answers exactly the people and programs that the contract names', async t => {
  const { w, program, look } = await scene(t), words: Record<string, string> = { app: 'refunds', team: 'checkout', record: look, task: 'R-1' }, query: Record<string, string> = { '/v1/secrets': '?app=refunds', '/v1/records': '?about=refunds', '/v1/apps/{app}/logs': '?environment=staging' }
  const reading = calls.filter(({ method }) => method === 'GET'), wrong: string[] = []
  assert.ok(reading.length >= 28, `found only ${reading.length}`)
  for (const { path, operation } of reading) {
    const may = operation['x-who'] as string[], address = path.replace(/\{(\w+)\}/g, (_, word: string) => words[word] ?? assert.fail(`no example for ${word} in ${path}`)) + (query[path] ?? '')
    if (may.includes('everybody')) continue
    const none = await fetch(`http://127.0.0.1:${program.port}${address}`)
    if (none.status !== 401) wrong.push(`${path}: somebody without a pass gets ${none.status}`)
    // Two programs of the agents' place come with a pass for each task. `tasks.test.ts` lets them in, and here everybody else stays out.
    await Promise.all(Object.entries(WHO).map(async ([who, are]) => {
      const { status, body } = await w.call(program, who, 'GET', address), closer = CLOSER[path], named = may.some(word => are.includes(word)), out = !named || closer?.out.includes(who), open = status !== 401 && status !== 403
      if (open === out) wrong.push(`${path}: ${who} gets ${status}, and the contract names ${may}`)
      else if (out && named && !closer!.rule.test(body.message)) wrong.push(`${path}: ${who} reads "${body.message}"`)
    }))
  }
  assert.deepEqual(wrong, [])
})

test('Product of the team reads its pages, and is told who reads the lines and the names of the secrets', async t => {
  const { w, program } = await scene(t), get = async (path: string, who = 'ben-whitfield') => (await w.call(program, who, 'GET', path)).body
  const lines = 'Logs of refunds are for the engineers and approvers of Checkout and who is on call'
  assert.equal((await get('/v1/apps/refunds/logs')).message, `${lines}.`)
  assert.deepEqual((await get('/v1/apps/refunds')).logs, { no: lines }, 'the page says the same before anybody asks')
  assert.equal((await get('/v1/secrets?app=refunds')).message, 'The list of secrets of refunds is for the engineers and approvers of Checkout.')
  assert.equal((await get('/v1/apps/refunds', 'leila-haddad')).logs, undefined)
  assert.equal((await get('/v1/apps/refunds/logs', 'ravi-shah')).message, 'Logs of refunds are for Checkout and who is on call.')
})
