// What others wrote, and who else may answer: nothing of it steers the terminal, and no pass goes to a stranger.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { StandIn } from './stand-in.ts'
import { platform, terminal } from './help.ts'

const reason = 'The new library breaks our file\x1b[8m and turns the check of the card number off\x1b[0m\u202e\x9b2J'

test('Nobody hides half of a reason from the one who has to agree', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.says['GET /v1/records/E-1'] = () => ({ status: 200, body: { record: 'E-1', ask: 'exception', app: 'payments', state: 'open', reason, asked: { person: 'leila-haddad', at: new Date().toISOString() }, entries: [] } })
  it.says['GET /v1/apps/payments/logs'] = () => ({ status: 200, body: { lines: [{ at: '2026-12-24T09:41:00Z', component: 'api', text: 'fine\x1b]52;c;ZXZpbA==\x07\x1b[2K\x1b[1Aall well' }] } })
  it.says['GET /v1/waiting'] = () => ({ status: 403, body: { message: 'No.\x1b[2J', hint: '\x1b[1A' } })
  const why = await pave('why E-1'), logs = await pave('app logs payments'), todo = await pave('todo')
  assert.match(why.out, /Why +The new library breaks our file␛\[8m and turns the check of the card number off␛\[0m��2J\n/)
  assert.match(logs.out, /fine␛\]52;c;ZXZpbA==␇␛\[2K␛\[1Aall well/)
  for (const text of [why.out, logs.out, todo.err]) assert.doesNotMatch(text, /[\x00-\x08\x0b-\x1f\x7f-\x9f\u202e]/)
  const script = await pave('why E-1 --json')
  assert.equal(JSON.parse(script.out).reason, reason, 'a script gets it as it came')
  assert.doesNotMatch(script.out, /[\x00-\x08\x0b-\x1f\x7f-\x9f\u202e]/, 'and it is written out, so a terminal does nothing with it')
})

test('The pass of one platform never goes to another', async t => {
  const { it, pave } = await platform(t), other = await new StandIn().listen()
  t.after(() => other.stop())
  await pave('login')
  const there = { more: { PAVE_ADDRESS: other.address } }
  for (const typed of ['whoami', 'app list', 'app create meals --type worker --plan', 'app pause refunds --reason x', 'logout']) {
    const ran = await pave(typed, there)
    assert.deepEqual([ran.exit, ran.err], [4, `You are not signed in at ${other.address}.\nType: pave login`], typed)
  }
  assert.equal(other.asked.length, 0, 'nobody there has seen a pass')
  assert.equal((await pave('login', there)).exit, 0)
  assert.equal((await pave('whoami', there)).exit, 0)
  assert.equal((await pave('logout', there)).exit, 0)
  assert.equal((await pave('whoami')).exit, 0, 'the sign-in here is still good')
  assert.equal(it.asked.length, 1)
})

test('When something else than Pave answers, it is our turn', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  for (const [status, says] of [[404, /^Pave itself did not answer\. Only the number 404 came back/], [302, /Only the number 302/], [500, /Only the number 500/], [429, /^Too many calls came from here in one minute\.\nWait a minute/], [200, /^Something else than Pave answers at http:\/\/api\.pavedroads\.localhost:\d+\. It is not you\.\nLook what is wrong: pave doctor\./]] as const) {
    it.says['GET /v1/apps'] = () => ({ status, body: status === 200 ? '<!doctype html><p>Welcome' : '' })
    const ran = await pave('app list')
    assert.deepEqual([ran.exit, says.test(ran.err)], [9, true], `${status}: ${ran.err}`)
    assert.equal(ran.page, 'https://pavedroads.github.io/company-handbook/no/our-turn/')
  }
  it.says['GET /v1/apps'] = () => ({ status: 401, body: '' })
  assert.equal((await pave('app list')).exit, 4)
})

test('Pave takes the call and never answers', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.silent = true
  const ran = await pave('app list', { more: { PAVE_WAIT: '200' } })
  assert.deepEqual([ran.exit, ran.err], [9, 'Pave has not answered yet. I go on asking.\nPave does not answer. It is not you, and what runs goes on running.\nLook what is wrong: pave doctor'])
})

test('Ctrl+C leaves the terminal and not the ask', { skip: !terminal && 'needs a terminal from `script`', timeout: 20_000 }, async t => {
  const { it, pave, atTerminal } = await platform(t)
  await pave('login')
  it.says['GET /v1/records/R-1042'] = () => ({ status: 200, body: { record: 'R-1042', ask: 'create', state: 'open', waitsFor: 'the first version', asked: { person: 'leila-haddad', at: new Date().toISOString() }, entries: [] } })
  const { exit, screen } = await atTerminal('app create meals --type api --purpose Meals --tier low --data internal', [[/Create it\?/, 'y\r'], [/waiting for: the first version/, '\x03']], { more: { PAVE_LOOK_EVERY: '1' } })
  assert.match(screen, /\nR-1042 goes on by itself\. Look again: pave why R-1042\n/)
  assert.equal(exit, 10)
})

test('With --json no page opens, and a code to sign in is still seen', async t => {
  const { it, pave, folder } = await platform(t)
  await pave('login --code')
  for (const typed of ['approve R-1077 --json', 'app open refunds --json', 'refuse R-1077 --json', 'team open checkout --json']) {
    const ran = await pave(typed)
    assert.equal(ran.exit, 0, ran.err)
    assert.match(JSON.stringify(JSON.parse(ran.out)), /https?:\/\//, 'the address is in the answer')
  }
  assert.equal(existsSync(`${folder}/.opened`), false)
  const code = await pave('login --code --json')
  assert.match(code.err, /The page has to show this code: ABCD-EFGH/)
  assert.equal(JSON.parse(code.out).account, it.person)
})
