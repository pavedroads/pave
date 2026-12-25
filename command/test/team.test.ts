import assert from 'node:assert/strict'
import { test } from 'node:test'
import { StandIn as Contract } from '@pavedroads/specs/stand-in'
import { platform } from './help.ts'
import { soon } from './words.ts'

test('Ines begins alone', async t => {
  const { it, pave } = await platform(t)
  it.person = 'ines-carvalho'
  await pave('login')
  const plan = await pave('team create merchants --buddy checkout --purpose "Looks after our merchants" --plan')
  assert.equal(plan.exit, 0)
  assert.equal(it.asked.filter(ask => ask.method === 'POST' && !ask.path.includes('plan=yes')).length, 0)
  const ran = await pave('team create merchants --buddy checkout --purpose "Looks after our merchants" --wait')
  assert.equal(ran.exit, 0)
  assert.deepEqual(it.asked.at(-1)?.method === 'POST' ? it.asked.at(-1)?.body : it.asked.findLast(ask => ask.method === 'POST')?.body, { name: 'merchants', buddy: 'checkout', purpose: 'Looks after our merchants' })
  assert.match(ran.out, /Merchants is ready\. You lead it\.\nIts board: pave team open merchants\. Its wiki: pave team open merchants --wiki$/)
})

test('Somebody without a team hears how to get into one', async t => {
  const { it, pave } = await platform(t)
  it.person = 'ines-carvalho'
  await pave('login')
  const ran = await pave('app create meals --type api --purpose x --tier low --data internal')
  assert.deepEqual([ran.exit, ran.err], [5, 'You are in no team yet.\nBegin one: pave team create NAME. Or a team lead adds you: pave team add'])
})

test('Each change of a team is one thing about one person', async t => {
  const { it, pave } = await platform(t)
  it.contract = new Contract()
  await pave('login')
  const asked = async (typed: string) => { await pave(typed); const { path, body } = it.contract!.asked.findLast(ask => ask.method === 'POST')!; return [path, body] }
  assert.deepEqual(await asked('team add @owen-price --role approver'), ['/v1/teams/checkout/people', { person: 'owen-price', role: 'approver' }])
  assert.deepEqual(await asked('team move owen-price --team settlement'), ['/v1/teams/checkout/people', { person: 'owen-price', to: 'settlement' }])
  assert.deepEqual(await asked('team remove owen-price'), ['/v1/teams/checkout/people', { person: 'owen-price', leaves: true }])
  assert.deepEqual(await asked(`team away --until ${soon}`), ['/v1/teams/checkout/people', { person: 'leila-haddad', away: soon }], 'without a name it is whoever types')
  assert.deepEqual(await asked('team away owen-price --back'), ['/v1/teams/checkout/people', { person: 'owen-price', away: false }])
  assert.match((await pave('team away --until tomorrow')).err, /^tomorrow is not a day\./)
})

test('One person stops an agent, or all of them', async t => {
  const { it, pave } = await platform(t)
  it.contract = new Contract()
  await pave('login')
  const asked = async (typed: string) => { assert.equal((await pave(typed)).exit, 10); const { path, body } = it.contract!.asked.findLast(ask => ask.method === 'POST')!; return [path, body] }
  assert.deepEqual(await asked('agent pause upkeep --reason "Too many pull requests"'), ['/v1/agents/upkeep/pause', { reason: 'Too many pull requests' }])
  assert.deepEqual(await asked('agent pause all --reason INC-231'), ['/v1/agents/all/pause', { reason: 'INC-231' }])
  assert.deepEqual(await asked('agent pause upkeep --serious --reason "It merged a change that nobody asked for"'), ['/v1/agents/upkeep/pause', { reason: 'It merged a change that nobody asked for', serious: true }])
})
