import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { platform } from './help.ts'

const file = `name: payouts
owner: settlement
purpose: Pays our merchants each night

components:
  api:
    type: api        # our people start it here
    uses: [db]

# where the money is remembered
resources:
  db:
    type: database
`

test('refunds starts', async t => {
  const { it, pave, folder } = await platform(t)
  // The new repository, as GitHub would give it.
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Leila', '-c', 'user.email=leila@example.com', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd: folder, stdio: 'pipe' })
  git('init', '--quiet', '.github/meals.git')
  git('-C', '.github/meals.git', 'commit', '--quiet', '--allow-empty', '-m', 'Begin meals')
  await pave('login')
  const ran = await pave('app create meals --type api --purpose "Lunch for all" --tier standard --data internal --wait')
  assert.equal(ran.exit, 0, ran.err)
  assert.equal(ran.out, `00:09 accepted, run record R-1042
00:31 repository ready, and copied to ./meals
04:58 first version built and signed
Running in development after 7 min 46 s
http://meals.development.${it.address}

Next: cd meals && pave app check
Its page: pave app open meals. The way to customers: github.com/pavedroads/meals, then pave release promote meals`)
  assert.ok(existsSync(join(folder, 'meals', '.git')))
  assert.deepEqual(it.asked.find(a => a.path === '/v1/apps')!.body, { name: 'meals', type: 'api', team: 'checkout', purpose: 'Lunch for all', tier: 'standard', data: 'internal' })
})

test('A script does not wait, and hears how to look again', async t => {
  const { pave } = await platform(t)
  await pave('login')
  const ran = await pave('app create meals --type api --purpose "Lunch for all" --tier standard --data internal')
  assert.equal(ran.exit, 10)
  assert.match(ran.out, /^Accepted\. Run record R-1042\n/)
  assert.match(ran.out, /Look again: pave app status meals --wait$/)
})

test('A taken name', async t => {
  const { pave } = await platform(t)
  await pave('login')
  const ran = await pave('app create payments --type api --purpose x --tier low --data internal')
  assert.equal(ran.exit, 3)
  assert.match(ran.err, /^payments belongs to Checkout\. A name is never given twice\./)
})

test('payouts gets a job', async t => {
  const { pave, folder, write } = await platform(t)
  write('app.yaml', file)
  const ran = await pave('app add payout-file --type job --schedule "30 2 * * 1-5"')
  assert.equal(ran.exit, 0, ran.err)
  assert.match(ran.out, /02:30, Monday to Friday, London time\. Next run: /)
  const now = readFileSync(join(folder, 'app.yaml'), 'utf8')
  assert.match(now, /    uses: \[db\]\n  payout-file:\n    type: job\n    schedule: "30 2 \* \* 1-5"\n\n# where the money is remembered\nresources:/, 'one block came in, and no other letter changed')
  assert.equal(now.replace(/  payout-file:\n    type: job\n    schedule: "30 2 \* \* 1-5"\n/, ''), file)
})

test('No type called background-worker', async t => {
  const { pave, folder, write } = await platform(t)
  write('app.yaml', file)
  const ran = await pave('app add mail --type background-worker')
  assert.deepEqual([ran.exit, ran.err], [3, 'background-worker is not a type.\nDoes a message start it? Use worker. The clock? Use job.\nAnother program? Use api. A person in a browser? Use web.'])
  assert.equal(readFileSync(join(folder, 'app.yaml'), 'utf8'), file)
})

test('fees is still called', async t => {
  const { pave } = await platform(t)
  await pave('login')
  const ran = await pave('app retire fees')
  assert.equal(ran.exit, 6)
  assert.match(ran.err, /^Not yet: payouts still calls it\.\nRemove that line, then ask again\./)
})

test('The state of an app on one screen', async t => {
  const { pave } = await platform(t)
  await pave('login')
  const ran = await pave('app status refunds')
  assert.equal(ran.exit, 0)
  assert.equal(ran.out, `production    v1.2.0 healthy
staging       v1.2.0 healthy
development   v1.2.0 healthy
error budget  82% left
cost          £38 a month, £6 shared
last change   Owen, yesterday`)
})

test('Accepted is not ready', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.says['GET /v1/apps/refunds'] = () => ({ status: 200, body: { name: 'refunds', team: 'checkout', open: [{ record: 'R-1042', waitsFor: 'the database', since: new Date(Date.now() - 80_000).toISOString(), usually: '3 minutes' }] } })
  const ran = await pave('app status refunds')
  assert.deepEqual([ran.exit, ran.out], [10, `Accepted 1 min 20 s ago, not ready.
Waiting for: the database
Usually takes: 3 minutes
Or wait here: pave app status refunds --wait`])
})

test('In the folder of an app its name can be left out', async t => {
  const { it, pave, write } = await platform(t)
  write('app.yaml', file)
  await pave('login')
  assert.equal((await pave('app logs')).out, '09:41  api  called payments: blocked\nnames and accounts are hidden')
  assert.equal(it.asked.at(-1)!.path, '/v1/apps/payouts/logs')
})
