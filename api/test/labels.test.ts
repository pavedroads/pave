import assert from 'node:assert/strict'
import { test } from 'node:test'
import { world } from './world.ts'

const sizes = ['patch', 'minor', 'major']

test('Every app and every tool has the three labels for the size of a change, old ones and new ones', async t => {
  const w = await world(t), has = (name: string) => w.github.repos.get(name)?.labels.map(label => label.name) ?? []
  w.people()
  w.github.repo('product-api-payments').labels.push({ name: 'Minor', color: '000000', description: 'as somebody of Checkout made it' })
  const program = await w.start()
  await w.until('the labels of what is there', () => ['product-api-payments', 'product-api-payouts', 'platform-cli'].every(name => has(name).includes('major')))
  assert.deepEqual(has('product-api-payments'), ['bug', 'enhancement', 'Minor', 'patch', 'major'], 'one that is there stays as it is')
  assert.deepEqual(has('product-api-payouts').slice(2), sizes)
  await w.call(program, 'leila-haddad', 'POST', '/v1/apps', { name: 'refunds', team: 'checkout', type: 'api', language: 'node', purpose: 'Gives a customer their money back', tier: 'critical', data: 'confidential' })
  await w.until('the labels of a new app', () => has('product-api-refunds').includes('major'), () => { w.approve(); w.people() })
  assert.deepEqual(has('product-api-refunds').slice(2), sizes)
  assert.deepEqual([has('company-org').slice(2), has('platform-deployments').slice(2)], [[], []], 'nothing there has a version')
})
