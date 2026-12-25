// The command against the Pave of this repository, not against a stand-in: only GitHub, the clusters and the sign-in are played.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { parse } from 'yaml'
import { world } from '../../api/test/world.ts'
import { noSuchCall } from '../pave.ts'
import { platform } from './help.ts'
import { soon } from './words.ts'

const docker = spawnSync('docker', ['version'], { stdio: 'ignore' }).status === 0

test('Security reads what the new partner does and where it is, in the pull request that the command asked for', { skip: !docker && 'needs Docker', timeout: 60_000 }, async t => {
  const w = await world(t), program = await w.start(), { pave } = await platform(t)
  const as = (name: string) => ({ more: { PAVE_ADDRESS: `pavedroads.localhost:${program.port}`, PAVE_PASS: w.signIn.person(name).replace('Bearer ', '') } })
  const typed = 'partner request new-bank --app payouts --reason "A second bank" --sends amount'

  const less = await pave(typed, as('ravi-shah'))
  assert.deepEqual([less.exit, less.err], [3, 'new-bank is new. Say what it does for us, and its address in each environment.\nAdd --purpose "…" and --address staging=…'])
  const ran = await pave(`${typed} --purpose "Pays businesses out" --address staging=test.bank.example --address production=api.bank.example`, as('ravi-shah'))
  assert.equal(ran.exit, 10, ran.err)
  const again = /Look again: pave (why P-\d+)$/.exec(ran.out)![1]
  const pull = await w.until('the pull request', () => w.github.repo('guardrails').pulls[0])
  const file = parse(w.github.file('guardrails', 'partners/new-bank.yaml', pull.head)!)
  assert.deepEqual([file.purpose, file.addresses], ['Pays businesses out', { staging: ['test.bank.example'], production: ['api.bank.example'] }])
  assert.match((await pave(again, as('ravi-shah'))).out, /Why +A second bank/)

  // Where an app opens, Pave says from its file: here a page for one team, in production only for its people.
  const cell = (environment: string) => `apiVersion: pavedroads.dev/v1\nkind: Cell\napp: payouts\nenvironment: ${environment}\nversion: v1.0.0\nimage: sha256:${'a'.repeat(64)}\nrecord: R-1\nowner: settlement\ntier: critical\ndata: confidential\ncomponents:\n  api: {type: api 3.1.0, openTo: {merchant-app: [read]}, objectives: {availability: 99.9%, within: 1 s}, size: small}\n  desk: {type: web 3.1.0, openTo: [team/settlement], objectives: {availability: 99.9%, within: 2.5 s}, size: small}\n`
  w.github.commit('deployments', { 'apps/payouts/production.yaml': cell('production'), 'apps/payouts/staging.yaml': cell('staging') })
  await w.until('Pave has read it', async () => (await pave('app open payouts --env production', as('ravi-shah'))).out === 'http://desk-payouts.staff.production.pavedroads.localhost:7080')
  assert.equal((await pave('app open payouts --env staging', as('ravi-shah'))).out, 'http://desk-payouts.staff.staging.pavedroads.localhost:7080\nhttp://payouts.staging.pavedroads.localhost:7080')
  assert.match((await pave('app open payouts --env development', as('ravi-shah'))).err, /^payouts does not run in development yet\./)

  // What Pave says about a call that it does not have is what the command listens for.
  const nothing = await fetch(`http://127.0.0.1:${program.port}/v1/nothing`, { headers: { authorization: w.signIn.person('ravi-shah') } })
  assert.deepEqual([nothing.status, ((await nothing.json()) as { message: string }).message.startsWith(noSuchCall)], [404, true])
  assert.equal((await pave(`exception request SEC-04 --app payouts --reason "The new library breaks our file" --protects "Nobody can call the job" --until ${soon}`, as('ravi-shah'))).exit, 10)
})
