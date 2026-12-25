import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parse } from 'yaml'
import { cellOf, cellText, differences, readApp } from '../cell.ts'

const VERSIONS = { api: '3.1.0', web: '3.1.0', worker: '2.0.4', job: '1.3.0', custom: '1.0.2', database: '1.6.2', topic: '1.2.0', files: '1.1.0' }
const image = `sha256:${'9f2c61d4b0a75e83'.repeat(4)}`
const refunds = readApp(`
apiVersion: pavedroads.dev/v1
kind: App
name: refunds
owner: checkout
purpose: Gives a customer their money back
tier: critical
data: confidential
components:
  api:
    type: api
    openTo:
      merchant-app: [ask, read]
      partner/card-processor: [reply]
    calls: [payments]
    uses: [db, refund-asked]
    settings: {REFUND_WINDOW_DAYS: 120}
    objectives: {availability: 99.9%, within: 500 ms}
    environments: {production: {copies: 3}}
  sender:
    type: worker
    calls: [payments, ledger, partner/card-processor]
    uses: [db, refund-asked]
    secrets: [CARD_PROCESSOR_KEY]
    objectives: {within: 5 minutes}
resources:
  db:
    type: database
    purpose: Remembers every refund
    keep: 5 years
    environments: {production: {size: medium}}
  refund-asked: {type: topic}
`)

test('refunds in production is the example of the contract, letter for letter', () => {
  assert.equal(cellText(cellOf({ app: refunds, environment: 'production', version: 'v1.1.0', image, record: 'R-1077', versions: VERSIONS })), `apiVersion: pavedroads.dev/v1
kind: Cell
app: refunds
environment: production
version: v1.1.0
image: ${image}
record: R-1077
owner: checkout
tier: critical
data: confidential
components:
  api:
    type: api 3.1.0
    openTo: {merchant-app: [ask, read], partner/card-processor: [reply]}
    calls: [payments]
    uses: [db, refund-asked]
    settings: {REFUND_WINDOW_DAYS: 120}
    objectives: {availability: 99.9%, within: 500 ms}
    copies: 3
    size: small
  sender:
    type: worker 2.0.4
    calls: [payments, ledger, partner/card-processor]
    uses: [db, refund-asked]
    secrets: [CARD_PROCESSOR_KEY]
    objectives: {within: 5 minutes}
    copies: 2
    size: small
resources:
  db:
    type: database 1.6.2
    keep: 5 years
    size: medium
  refund-asked:
    type: topic 1.2.0
`)
})

test('What nobody wrote is filled in, and what was paused stays paused', () => {
  const smallest = readApp('{name: fees, owner: settlement, purpose: Works out fees, tier: standard, data: internal, components: {api: {type: api}, nightly: {type: job, schedule: "0 6 * * 1-5"}}}')
  const cell = cellOf({ app: smallest, environment: 'staging', version: 'v1.0.0', image, record: 'R-1', versions: VERSIONS })
  assert.deepEqual(cell.components, { api: { type: 'api 3.1.0', objectives: { availability: '99.5%', within: '1 s' }, copies: 1, size: 'small' }, nightly: { type: 'job 1.3.0', schedule: '0 6 * * 1-5', objectives: { within: '1 hour' }, size: 'small' } })
  assert.equal(cellOf({ app: smallest, environment: 'production', version: 'v1.0.0', image, record: 'R-1', versions: VERSIONS }).components.api!.copies, 2)
  const stopped = { ...cell, components: { ...cell.components, nightly: { ...cell.components.nightly!, paused: 'R-1101' } } }, next = cellOf({ app: smallest, environment: 'staging', version: 'v1.1.0', image, record: 'R-2', versions: VERSIONS, before: stopped })
  assert.equal(next.components.nightly!.paused, 'R-1101')
  assert.deepEqual(parse(cellText(next)), next)
})

test('Sofia reads five lines', () => {
  const old = structuredClone(refunds)
  old.components.api!.settings = { REFUND_WINDOW_DAYS: 90 }; delete old.components.api!.environments
  const before = cellOf({ app: old, environment: 'production', version: 'v1.0.0', image: `sha256:${'0'.repeat(64)}`, record: 'R-1058', versions: VERSIONS })
  const after = cellOf({ app: refunds, environment: 'production', version: 'v1.1.0', image, record: 'R-1077', versions: VERSIONS })
  assert.deepEqual(differences(before, after), ['version: v1.0.0 to v1.1.0', `image: sha256:${'0'.repeat(64)} to ${image}`, 'api REFUND_WINDOW_DAYS: 90 to 120', 'api copies: 2 to 3'])
})
