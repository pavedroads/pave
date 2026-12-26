import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import { appFile } from './company.ts'
import { AGENTS } from './our-agents.ts'
import { world } from './world.ts'

const paper = (said: object): string => `a.${Buffer.from(JSON.stringify({ aud: 'pave', at: '2026-12-25T04:00:00.000Z', ...said })).toString('base64url')}.c`
async function scene(t: TestContext) {
  const w = await world(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() }); w.github.addRepo('product-api-payments', {}); w.github.addRepo('product-api-payouts', {}); w.github.addRepo('platform-clusters', {})
  const program = await w.start(), order = (said: object) => w.call(program, 'pave-approval', 'POST', '/v1/approval/orders', { paper: paper(said) })
  const ended = (record: string, turn: () => void = () => w.approve()) => w.until(`${record} ends`, async () => { const { state } = (await program.pave.records.row(record))!; return state !== 'open' && state }, turn)
  return { w, program, order, ended }
}

test('One person from Security blocks an image, and two take the block away: one line in security-guardrails, there and gone', async t => {
  const { w, program, order, ended } = await scene(t), about = `sha256:${'b'.repeat(64)}`, said = { order: 'block', about, by: 'amara-nwosu', reason: 'It sends card numbers away', n: 1, app: 'product-api-refunds' }
  const one = await order(said), again = await order(said)
  assert.deepEqual([one.status, again.body.record], [202, one.body.record], 'the same order twice is one record')
  assert.equal(await ended(one.body.record), 'done')
  assert.match(w.github.file('security-guardrails', 'blocked.yaml')!, new RegExp(`- ${about} # ${one.body.record}`))
  const pull = w.github.repo('security-guardrails').pulls.at(-1)!
  assert.doesNotMatch(`${pull.title} ${pull.body}`, /amara|card numbers/i, 'the public text names nobody and gives no reason')
  const row = (await program.pave.records.row(one.body.record))!
  assert.deepEqual([row.ask, row.person, row.reason, row.app, row.team], ['block', 'amara-nwosu', 'It sends card numbers away', 'refunds', 'checkout'], 'whoever says the name of the repository means the app')
  const over = { ...said, order: 'block again', people: ['tom-okafor', 'daniel-cho'] }, back = await order(over)
  assert.notEqual(back.body.record, one.body.record)
  assert.equal((await order(over)).body.record, back.body.record)
  assert.equal(await ended(back.body.record), 'done')
  assert.doesNotMatch(w.github.file('security-guardrails', 'blocked.yaml')!, /bbbb/)
  assert.match(w.github.repo('security-guardrails').pulls.at(-1)!.body, /Decided on the approval page, by two people\. Who and why stands in the run record\./)
  const end = (await program.pave.records.row(back.body.record))!, entries = await program.pave.records.entries(back.body.record)
  assert.deepEqual([end.person, end.reason, entries.filter(entry => entry.what === 'agreed').map(entry => entry.who)], ['tom-okafor', 'It was stopped because: It sends card numbers away', ['daniel-cho']], 'who took it away, and not who blocked it')
})

test('While there is one real person, one takes a block away, and nothing says that there were two', async t => {
  const { w, program, order, ended } = await scene(t), said = { about: `sha256:${'d'.repeat(64)}`, by: 'amara-nwosu', reason: 'A trial', n: 13, app: 'refunds' }
  await ended((await order({ ...said, order: 'block' })).body.record)
  const { body } = await order({ ...said, order: 'block again', people: ['amara-nwosu'] })
  assert.equal(await ended(body.record), 'done')
  assert.match(w.github.repo('security-guardrails').pulls.at(-1)!.body, /Decided on the approval page\. Who and why/)
  assert.deepEqual((await program.pave.records.entries(body.record)).filter(entry => entry.what === 'agreed'), [])
})

test('Security puts somebody out: their lines, their number, and the people they play leave company-org with one request', async t => {
  const { w, order, ended } = await scene(t), team = w.github.file('company-org', 'teams/checkout.yaml')!
  w.github.commit('company-org', { 'accounts.yaml': `${w.github.file('company-org', 'accounts.yaml') ?? ''}somebody-real: 4242\n`, 'teams/checkout.yaml': team.replace('owen-price: engineer', 'somebody-real: engineer, owen-price: {role: engineer, playedBy: somebody-real}') })
  assert.match(w.github.file('company-org', 'teams/checkout.yaml')!, /playedBy: somebody-real/)
  const { body } = await order({ order: 'out', about: 'somebody-real', by: 'amara-nwosu', reason: 'The laptop was stolen', n: 2 })
  assert.equal(await ended(body.record), 'done')
  assert.doesNotMatch(w.github.file('company-org', 'teams/checkout.yaml')! + w.github.file('company-org', 'accounts.yaml')!, /somebody-real/)
  assert.match(w.github.file('company-org', 'teams/checkout.yaml')!, /owen-price: engineer/)
})

test('Two people let somebody in again: every line that went comes back as it stood, into the files of now, and one of Security reads it', async t => {
  const { w, program, order, ended } = await scene(t), file = (path: string) => parse(w.github.file('company-org', path)!), teams = () => [file('teams/checkout.yaml').members, file('accounts.yaml')]
  w.github.commit('company-org', { 'accounts.yaml': `${w.github.file('company-org', 'accounts.yaml')}Somebody-Real: {number: 4242, person: somebody-real}\n`, 'teams/checkout.yaml': w.github.file('company-org', 'teams/checkout.yaml')!.replace('owen-price: engineer', 'Somebody-Real: {role: engineer, away: 2099-01-01}, owen-price: {role: engineer, playedBy: Somebody-Real}, ben-other: {role: engineer, playedBy: somebody-real}') })
  const before = teams(), said = { about: 'somebody-real', by: 'amara-nwosu', reason: 'The laptop was stolen', n: 20 }, out = await order({ ...said, order: 'out' })
  assert.equal(await ended(out.body.record), 'done')
  assert.doesNotMatch(JSON.stringify(teams()), /somebody-real/i)
  // While they are out, others go on: somebody new comes in, and somebody else plays Ben.
  w.github.commit('company-org', { 'accounts.yaml': `${w.github.file('company-org', 'accounts.yaml')}somebody-new: 4343\n`, 'teams/checkout.yaml': w.github.file('company-org', 'teams/checkout.yaml')!.replace('ben-other: engineer', 'ben-other: {role: engineer, playedBy: somebody-new}') })
  const back = await order({ ...said, order: 'out again', record: out.body.record, people: ['amara-nwosu', 'daniel-okafor'] }), again = await order({ ...said, order: 'out again', record: out.body.record, people: ['amara-nwosu', 'daniel-okafor'] })
  assert.deepEqual([back.status, again.body.record], [202, back.body.record])
  await w.until('Pave asks for the lines', () => w.github.repo('company-org').pulls.at(-1)?.title === 'Somebody Real comes back')
  assert.match(w.github.repo('company-org').pulls.at(-1)!.body, /^Decided on the approval page, by two people\. Who and why stands in the run record\. Each line is as it stood before\./)
  assert.doesNotMatch(w.github.repo('company-org').pulls.at(-1)!.body, /amara|laptop/i)
  assert.equal((await program.pave.records.row(back.body.record))!.state, 'open', 'it waits for its yes')
  assert.equal(await ended(back.body.record), 'done')
  const [members, accounts] = teams()
  assert.deepEqual(accounts, { ...before[1], 'somebody-new': 4343 })
  assert.deepEqual(members, { ...before[0], 'ben-other': { role: 'engineer', playedBy: 'somebody-new' } })
})

test('Let in again before their line went: the change that takes it out is closed, and nothing else happens', async t => {
  const { w, program, order, ended } = await scene(t), before = w.github.file('company-org', 'teams/checkout.yaml'), said = { about: 'owen-price', by: 'amara-nwosu', reason: 'It was another Owen', n: 21 }, out = await order({ ...said, order: 'out' })
  await w.until('the request', () => w.github.repo('company-org').pulls.length === 1)
  const back = await order({ ...said, order: 'out again', record: out.body.record, people: ['amara-nwosu', 'daniel-okafor'] })
  assert.deepEqual([await ended(out.body.record, () => {}), await ended(back.body.record, () => {})], ['taken-back', 'done'])
  assert.deepEqual([w.github.repo('company-org').pulls.map(pull => pull.state), w.github.file('company-org', 'teams/checkout.yaml')], [['closed'], before])
  assert.match((await program.pave.records.entries(back.body.record)).map(entry => entry.data.says).join(), /the line of Owen Price never left company-org, so nothing has to come back/)
})

test('A rehearsal gets its run record, and changes no line of ours', async t => {
  const { w, order, ended } = await scene(t), before = [w.github.file('security-guardrails', 'blocked.yaml'), w.github.file('company-org', 'teams/checkout.yaml')]
  for (const said of [{ order: 'block', about: `sha256:${'c'.repeat(64)}`, n: 3 }, { order: 'out', about: 'owen-price', n: 4 }, { order: 'out again', about: 'owen-price', n: 4 }, { order: 'not-me', about: 'leila-haddad', n: 6 }]) {
    const { status, body } = await order({ ...said, by: 'amara-nwosu', reason: 'A rehearsal', rehearsal: true })
    assert.deepEqual([status, await ended(body.record, () => {})], [202, 'done'], JSON.stringify(body))
  }
  assert.deepEqual([w.github.file('security-guardrails', 'blocked.yaml'), w.github.file('company-org', 'teams/checkout.yaml')], before)
  assert.equal(w.github.repo('security-guardrails').pulls.length + w.github.repo('company-org').pulls.length, 0)
})

test('"That was not me" from the approval page does what the command does, and calls Security once', async t => {
  const { w, program, order } = await scene(t), image = w.build('refunds')
  await w.until('it is in staging', async () => (await program.pave.records.sql`select 1 from records where ask = 'image' and state = 'done'`)[0], () => { w.approve(); w.deploy(); w.porthos() })
  w.kube.healthy('refunds', 'staging', 31)
  const asked = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' }), { record } = asked.body
  assert.equal(asked.status, 202, JSON.stringify(asked.body))
  await w.until('the request', () => /to production/.test(w.github.repo('platform-deployments').pulls.at(-1)!.title))
  const said = await order({ order: 'not-me', about: 'leila-haddad', by: 'leila-haddad', record, n: 7 })
  assert.deepEqual([said.status, said.body.record], [202, record], JSON.stringify(said.body))
  await w.until('the image is blocked', () => w.github.file('security-guardrails', 'blocked.yaml')!.includes(image.image), () => w.approve())
  await w.until('it is refused', async () => (await program.pave.records.row(record))!.state === 'refused')
  assert.equal(w.github.repo('platform-clusters').issues.length, 0, 'pave-approval has called Security already')
})

test('An order that nobody knows, or without a name, is refused, and only pave-approval gives one', async t => {
  const { w, program, order } = await scene(t)
  assert.deepEqual([(await order({ order: 'everything', about: 'x', by: 'amara-nwosu', n: 8 })).status, (await order({ order: 'block', about: 'latest', by: 'amara-nwosu', n: 9 })).status, (await order({ order: 'out', by: 'amara-nwosu', n: 10 })).status], [400, 400, 400])
  assert.equal((await w.call(program, 'amara-nwosu', 'POST', '/v1/approval/orders', { paper: paper({ order: 'out', about: 'owen-price', by: 'amara-nwosu', n: 11 }) })).status, 403)
})

test('An agent stops for one person, and goes on when two said so on the approval page', async t => {
  const w = await world(t)
  w.github.addRepo('platform-agents', AGENTS)
  const program = await w.start(), order = (said: object) => w.call(program, 'pave-approval', 'POST', '/v1/approval/orders', { paper: paper({ about: 'upkeep', by: 'leila-haddad', reason: 'It changes the wrong lines', n: 12, ...said }) })
  const paused = async (): Promise<unknown> => (await w.call(program, 'ben-whitfield', 'GET', '/v1/agents')).body.agents[0].paused
  const stopped = await order({ order: 'agent' })
  assert.deepEqual([stopped.status, await paused(), (await order({ order: 'agent' })).body.record], [202, stopped.body.record, stopped.body.record], JSON.stringify(stopped.body))
  assert.equal((await order({ order: 'agent again' })).status, 400, 'nobody agreed')
  const back = await order({ order: 'agent again', people: ['leila-haddad', 'sofia-marques'] })
  assert.equal(back.status, 202, JSON.stringify(back.body))
  await w.until('it goes on', async () => await paused() === undefined && (await program.pave.records.row(back.body.record))!.state === 'done')
  assert.deepEqual((await program.pave.records.entries(back.body.record)).filter(entry => ['asked', 'agreed'].includes(entry.what)).map(entry => entry.who), ['leila-haddad', 'sofia-marques'])
})
