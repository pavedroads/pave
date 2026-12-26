import assert from 'node:assert/strict'
import { test } from 'node:test'
import { day, moment } from '../say.ts'
import { platform, terminal } from './help.ts'
import { soon } from './words.ts'
import { step } from '../follow.ts'

test('Leila asks', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const ran = await pave('release promote refunds')
  assert.equal(ran.exit, 10)
  assert.match(ran.out, /^copies 2 to 3, REFUND_WINDOW_DAYS 90 to 120, read by Sofia, error budget 82% left\nSofia and Yuki are asked\.\nAccepted\. Run record R-1077\n/)
  assert.deepEqual(it.asked.at(-1)!.body, { app: 'refunds' })
})

test('A quiet Sunday', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.says['GET /v1/apps/refunds/releases'] = () => ({ status: 200, body: { next: { version: 'v1.2.0', says: 'v1.2.0 waits for calls: it got 20 of the 200 that a step needs', record: 'R-1077' }, versions: [] } })
  assert.match((await pave('release status refunds')).out, /it got 20 of the 200 that a step needs\nToo few call it\? Another approver of your team can let it go on: pave release promote refunds --few-calls\n/)
  it.says['POST /v1/apps/refunds/go-on'] = () => ({ status: 202, body: { record: 'R-1078', page: 'http://approve.pavedroads.localhost:7080/requests/R-1078', waitsFor: 'a yes from Sofia or Yuki', usually: 'as long as the yes takes', asked: ['Sofia', 'Yuki'] } })
  const ran = await pave('release promote refunds --few-calls --reason "A quiet Sunday"')
  assert.deepEqual([ran.exit, ran.out.split('\n')], [10, ['Sofia and Yuki are asked.', 'Accepted. Run record R-1078', 'Waiting for: a yes from Sofia or Yuki', 'Usually takes: as long as the yes takes', 'Page: http://approve.pavedroads.localhost:7080/requests/R-1078', 'Look again: pave release status refunds']])
  assert.deepEqual([it.asked.at(-1)!.path, it.asked.at(-1)!.body], ['/v1/apps/refunds/go-on', { reason: 'A quiet Sunday' }])
})

test('A release on its way: who has the calls, how both versions do, when it goes on, and nothing twice', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const one = (version: string, word: string, share: number) => ({ version, word, what: 'A change', wrote: 'Leila Haddad', asked: 'Leila Haddad', live: '2026-12-25T05:52:00Z', share, record: 'R-1077' }), says = 'v1.2.0 gets 10 of 100 calls since 05:53. It failed 0 of 46 calls, and v1.1.0 0 of 404. 50 of 100 from 06:03 on at the earliest, if it does no worse than v1.1.0'
  it.says['GET /v1/apps/refunds/releases'] = () => ({ status: 200, body: { next: { version: 'v1.2.0', says, record: 'R-1077' }, versions: [one('v1.2.0', 'Pre-release', 10), one('v1.1.0', 'Latest', 90)] } })
  assert.deepEqual((await pave('release status refunds')).out.split('\n').slice(0, 3), ['v1.1.0 gets 90 of 100 calls', says, 'Run record R-1077'])
  it.says['GET /v1/apps/refunds/releases'] = () => ({ status: 200, body: { next: { version: 'v1.2.0', says: 'v1.2.0 gets every call since 06:13. Latest from 06:43 on at the earliest, if it does no worse than v1.1.0', record: 'R-1077' }, versions: [one('v1.2.0', 'Pre-release', 100), one('v1.1.0', 'Latest', 0)] } })
  assert.deepEqual((await pave('release status refunds')).out.split('\n').slice(0, 2), ['v1.2.0 gets every call since 06:13. Latest from 06:43 on at the earliest, if it does no worse than v1.1.0', 'Run record R-1077'])
  for (const says of ['v1.2.0 has every call, and the old copies change to it too', 'v1.2.0: no figures for five minutes, so every call goes to v1.1.0']) {
    it.says['GET /v1/apps/refunds/releases'] = () => ({ status: 200, body: { next: { version: 'v1.2.0', says, record: 'R-1077' }, versions: [one('v1.2.0', 'Pre-release', says.includes('has every') ? 100 : 0)] } })
    assert.deepEqual((await pave('release status refunds')).out.split('\n').filter(line => line.startsWith('v1.2.0')), [says])
  }
})

test('How far is the next version of one of our own tools?', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const out = { version: 'v1.0.1', word: 'Latest', what: 'Give Maven more time', wrote: 'Owen', asked: '', live: '2021-09-14T01:12:00Z', share: 100 }, answers = (body: object) => { it.says['GET /v1/apps/platform-workflows/releases'] = () => ({ status: 200, body }) }
  answers({ versions: [out], next: { version: 'v1.0.2', says: 'Nobody has asked for it yet' } })
  assert.equal((await pave('release status platform-workflows')).out, 'v1.0.1 is the newest version, since 14 September 2021\nv1.0.2: Nobody has asked for it yet\nAsk for it: pave release promote platform-workflows')
  assert.equal((await pave('release list platform-workflows')).out, 'v1.0.1  Latest  14 September 2021  Give Maven more time  by hand')
  answers({ versions: [out], next: { version: 'v1.0.2', says: 'Waits for a yes from Tom', record: 'R-1085', yes: 'http://approve.pavedroads.localhost:7080/requests/R-1085' } })
  const waits = await pave('release status platform-workflows')
  assert.deepEqual([waits.exit, waits.out.split('\n').slice(1)], [10, ['v1.0.2: Waits for a yes from Tom', 'Run record R-1085, decide at http://approve.pavedroads.localhost:7080/requests/R-1085', 'Wait here: pave release status platform-workflows --wait']])
  answers({ versions: [], next: { version: 'v1.0.0', says: 'Nobody has asked for it yet' } })
  assert.equal((await pave('release status platform-workflows')).out, 'platform-workflows has no version yet. A person makes the first one by hand.\nv1.0.0: Nobody has asked for it yet')
  // What it brings may be long, so each change has a line of its own.
  it.says['POST /v1/releases'] = () => ({ status: 202, body: { record: 'R-1085', page: 'http://approve.pavedroads.localhost:7080/requests/R-1085', waitsFor: 'a second look at the draft', usually: '10 minutes', version: 'v1.0.2', changes: ['Give Maven more time (#11)', 'Ask GitHub again (#14)'], asked: ['Tom'] } })
  assert.match((await pave('release promote platform-workflows')).out, /^Give Maven more time \(#11\)\nAsk GitHub again \(#14\)\nTom is asked\.\n/)
})

test('A rule says no', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.says['POST /v1/releases'] = () => ({ status: 422, body: { message: 'Rule SEC-04: a serious flaw has had a fix for 16 days.', limit: 'The limit is 14', fix: 'merge pull request 41, it is ready', ask: 'pave exception request SEC-04', owner: 'Security', rule: 'SEC-04', page: 'https://pavedroads.dev/rules/sec-04/' } })
  const ran = await pave('release promote refunds')
  assert.equal(ran.exit, 6)
  assert.equal(ran.err, `Rule SEC-04: a serious flaw has had a fix for 16 days.
The limit is 14.
Fix: merge pull request 41, it is ready
Ask: pave exception request SEC-04
Owner: Security`)
  assert.equal(ran.page, 'https://pavedroads.github.io/company-handbook/rules/sec-04/')
})

test('03:12', async t => {
  const { it, pave } = await platform(t)
  it.person = 'owen-price'
  await pave('login')
  const ran = await pave('release rollback refunds v1.1.0 --reason INC-209 --wait')
  assert.equal(ran.exit, 0, ran.err)
  assert.match(ran.out, /^v1\.2\.0 back to v1\.1\.0\n/)
  assert.match(ran.out, /Done in \d+ s\.\nNo approval needed: v1\.1\.0 ran healthy here before\.\nCheckout was told\.$/)
  assert.deepEqual(it.asked.find(a => a.method === 'POST')!.body, { version: 'v1.1.0', reason: 'INC-209' })
})

test('After going back, and while a release moves, the command names the versions that have the calls', async t => {
  const { it, pave } = await platform(t), live = new Date().toISOString(), one = { what: 'A change', wrote: 'Owen Price', asked: 'Owen Price', live, record: 'R-1077' }
  await pave('login')
  const says = async (versions: object[]) => { it.says['GET /v1/apps/refunds/releases'] = () => ({ status: 200, body: { versions } }); return (await pave('release status refunds')).out }
  assert.equal(await says([{ ...one, version: 'v1.2.0', word: 'Pre-release', share: 0, back: { at: live, by: 'Chloe Dubois', record: 'R-1093' } }, { ...one, version: 'v1.1.0', word: 'Latest', share: 100 }]), `v1.1.0 has every call, since today\nv1.2.0 went back at ${moment(live)}, by Chloe Dubois. Why: pave why R-1093`)
  assert.equal(await says([{ ...one, version: 'v1.2.1', word: 'Latest', share: 100 }, { ...one, version: 'v1.2.0', word: 'Pre-release', share: 0, back: { at: live, by: 'Pave', record: 'R-1088' } }]), 'v1.2.1 has every call, since today', 'a newer one is live, so nobody asks for the old story')
  assert.equal(await says([{ ...one, version: 'v1.2.0', word: 'Pre-release', share: 10 }, { ...one, version: 'v1.1.0', word: 'Latest', share: 90 }]), 'v1.2.0 gets 10 of 100 calls\nv1.1.0 gets 90 of 100 calls')
  assert.equal(await says([{ ...one, version: 'v1.2.0', word: 'Pre-release', share: 100 }, { ...one, version: 'v1.1.0', word: 'Latest', share: 0 }]), 'v1.2.0 has every call')
  assert.equal(await says([{ ...one, version: 'v1.0.0', word: 'Pre-release', share: 0 }]), 'No customer has refunds yet.', 'a first version is closed for ten minutes')
  assert.equal(await says([{ ...one, version: 'v1.2.0', word: 'Latest', share: 0 }, { ...one, version: 'v1.1.0', word: 'Older', share: 0 }]), 'No call gets to refunds right now. See why: pave app status refunds', 'somebody stopped it')
})

test('GitHub lets nobody comment at 03:12: the command does not claim that Checkout was told', async t => {
  const { it, pave } = await platform(t), at = new Date().toISOString()
  it.person = 'owen-price'
  await pave('login')
  it.says['GET /v1/records/R-1080'] = () => ({ status: 200, body: { record: 'R-1080', ask: 'rollback', app: 'refunds', team: 'checkout', to: 'v1.1.0', state: 'done', asked: { person: 'owen-price', at }, entries: ['asked', 'not-told', 'done'].map((what, n) => ({ n: n + 1, at, who: 'pave', what })) } })
  const ran = await pave('release rollback refunds v1.1.0 --reason INC-209 --wait')
  assert.equal(ran.exit, 0, ran.err)
  assert.match(ran.out, /No approval needed: v1\.1\.0 ran healthy here before\.$/)
})

test('The auditor asks about a database', async t => {
  const { pave } = await platform(t)
  await pave('login')
  // Whoever tries the command with the stand-in reads these days, so they count back from today.
  const ago = (days: number) => day(Date.now() - days * 86_400_000)
  const ran = await pave('why refunds/db --env production')
  assert.equal(ran.out, `Database, medium, in production
since ${ago(20)}

Why     Remembers every refund
Asked   Leila Haddad, ${ago(21)}, with pave
Agreed  Sofia Marques, pull request 3
Live    v1.0.0, asked by Leila
        approved by Sofia Marques
Rules   8 passed, 0 exceptions
Cost    £9 a month, paid by Checkout
Backup  every 5 min, last restore test ${ago(9)}

Still used: 41 calls a minute
Run records R-1042, R-1058`)
})

test('No command can say yes', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const ran = await pave('approve R-1077')
  assert.equal(ran.exit, 0)
  assert.equal(ran.out, `Read what changes, then touch your key:\nhttp://approve.${it.address}/requests/R-1077`)
  assert.equal((await pave('approve refunds')).err.split('\n')[0], 'refunds is not the number of an ask.')
})

test('A release Leila did not ask for', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const ran = await pave('refuse R-1077 --not-me')
  assert.equal(ran.exit, 0)
  assert.equal(it.asked.at(-1)!.path, '/v1/records/R-1077/not-me')
  assert.match(ran.out, /R-1077 stops\. Security is told/)
})

test('Leila does not want it any more: the ask ends', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const ran = await pave('refuse R-1077 --take-back')
  assert.deepEqual([ran.exit, ran.out], [0, 'R-1077 ends. Nobody has to answer it any more.'])
  assert.equal(it.asked.at(-1)!.path, '/v1/records/R-1077/take-back')
})

test('An ask for an exception and for a partner carry all that Security needs', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  assert.equal((await pave(`exception request SEC-04 --app payouts --reason "The new library breaks our file" --protects "Nobody can call the job" --until ${soon}`)).exit, 10)
  assert.deepEqual(it.asked.at(-1)!.body, { rule: 'SEC-04', app: 'payouts', reason: 'The new library breaks our file', protects: 'Nobody can call the job', ends: soon })
  const ran = await pave('partner request identity-check --app merchant-app --reason "Check a business is real" --sends "name, address, company number"')
  assert.match(ran.out, /^Sent to Security as P-17\./)
  assert.deepEqual(it.asked.at(-1)!.body, { partner: 'identity-check', app: 'merchant-app', reason: 'Check a business is real', sends: ['name', 'address', 'company-number'] })
  await pave('partner request card-processor --app refunds --reason "Give the money back" --sends "amount, token" --answers')
  assert.deepEqual(it.asked.at(-1)!.body, { partner: 'card-processor', app: 'refunds', reason: 'Give the money back', sends: ['amount', 'token'], answers: true })
  assert.match((await pave('exception request SEC-04 --app payouts --reason x --protects y --until tomorrow')).err, /tomorrow is not a day/)
})

test('Whoever asked looks again at the ask itself, because pave todo shows only what waits for them', async t => {
  const { pave } = await platform(t)
  await pave('login')
  assert.match((await pave(`exception request SEC-04 --app payouts --reason x --protects y --until ${soon}`)).out, /Look again: pave why E-9$/)
  assert.match((await pave('partner request identity-check --app merchant-app --reason x --sends name')).out, /Look again: pave why P-17$/)
})

const isNew = () => ({ status: 400, body: { message: 'new-bank is new. Say what it does for us, and its address in each environment.', page: 'https://pavedroads.dev/paths/connect-a-partner/' } })
const whole = { partner: 'new-bank', app: 'payouts', reason: 'A second bank', sends: ['amount'], purpose: 'Pays businesses out', addresses: { staging: ['test.bank.example'], production: ['api.bank.example'] } }
test('A partner that nobody knows yet: at a terminal it asks for the two things that Security wants to know', { skip: !terminal && 'needs a terminal from `script`', timeout: 20_000 }, async t => {
  const { it, pave, atTerminal } = await platform(t)
  await pave('login')
  it.says['POST /v1/partners?plan=yes'] = isNew
  const typed = 'partner request new-bank --app payouts --reason "A second bank" --sends amount'
  const { exit, screen } = await atTerminal(typed, [[/What do they do for us\?/, 'Pays businesses out\r'], [/Where do we reach them\?.*:/, 'staging=test.bank.example, production=api.bank.example\r']])
  assert.equal(exit, 10, screen)
  assert.match(screen, /new-bank is new here, so Security wants to know two things more\.\n/)
  assert.deepEqual(it.asked.at(-1)!.body, whole)

  // A script gives both as flags, and hears it when they are missing.
  assert.equal((await pave(`${typed} --purpose "Pays businesses out" --address staging=test.bank.example --address production=api.bank.example`)).exit, 10)
  assert.deepEqual(it.asked.at(-1)!.body, whole)
  it.says['POST /v1/partners'] = isNew
  assert.deepEqual((({ exit, err }) => [exit, err])(await pave(typed)), [3, 'new-bank is new. Say what it does for us, and its address in each environment.\nAdd --purpose "…" and --address staging=…'])
})

test('Sofia says no', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  for (const [state, says, exit] of [['refused', 'Sofia Marques said no: not on a Friday', 6], ['gone-back', 'api failed 22 of 583 calls, and the old one 0 of 5417', 6], ['failed', 'the build could not be fetched', 9]] as const) {
    it.says['GET /v1/records/R-1077'] = () => ({ status: 200, body: { record: 'R-1077', ask: 'release', app: 'refunds', state, asked: { person: 'leila-haddad', at: '2027-09-06T12:40:00Z' }, entries: [{ n: 1, at: '2027-09-06T12:40:00Z', who: 'leila-haddad', what: 'asked' }, { n: 2, at: '2027-09-06T12:47:00Z', who: 'sofia-marques', what: state, data: { says } }] } })
    const ran = await pave('release promote refunds --wait')
    assert.equal(ran.exit, exit, state)
    assert.equal(ran.err, `Release R-1077: ${says}.`)
  }
})

test('An approver who asks hears that their own yes counts, and where to give it', async t => {
  const { it, pave } = await platform(t), page = 'http://approve.pavedroads.localhost:7080/requests/R-1068', asked = { person: 'Marta Nowak', at: new Date().toISOString() }
  await pave('login')
  it.says['POST /v1/releases'] = () => ({ status: 202, body: { record: 'R-1068', page, waitsFor: 'a yes from Marta or Ravi', usually: '15 minutes after the yes', version: 'v1.0.0', changes: ['It costs about £15 a month more'], asked: ['you', 'Ravi'] } })
  const states = [{ state: 'open', waitsFor: 'a yes from Marta or Ravi', yes: page }, { state: 'open', waitsFor: 'v1.0.0 runs. It stays closed for ten minutes, until 05:10, and then it gets every call' }, { state: 'done', entries: [{ n: 1, at: asked.at, who: 'pave', what: 'latest', data: { version: 'v1.0.0', reach: 'payments can call v1.0.0 now. It has no public address, because app.yaml opens nothing to the public', says: 'v1.0.0 is Latest' } }] }]
  it.says['GET /v1/records/R-1068'] = () => ({ status: 200, body: { record: 'R-1068', ask: 'release', app: 'refunds', asked, entries: [], ...states.shift()! } })
  const ran = await pave('release promote refunds --wait')
  assert.deepEqual([ran.exit, ran.out.split('\n').map(line => line.trim()).filter(Boolean)], [0, [
    'It costs about £15 a month more', 'You and Ravi are asked.', 'waiting for: a yes from Marta or Ravi', `the yes is given here: ${page}`,
    'waiting for: v1.0.0 runs. It stays closed for ten minutes, until 05:10, and then it gets every call', '00:00 v1.0.0 is Latest',
    'refunds: payments can call v1.0.0 now. It has no public address, because app.yaml opens nothing to the public.',
  ]], ran.err)
})

test('While a first version is closed, no customer has it, and only one sentence says how it is', async t => {
  const { it, pave } = await platform(t), says = 'v1.0.0 runs. It stays closed for ten minutes, until 05:10, and then it gets every call'
  await pave('login')
  it.says['GET /v1/apps/refunds/releases'] = () => ({ status: 200, body: { next: { version: 'v1.0.0', says, record: 'R-1068' }, versions: [{ version: 'v1.0.0', word: 'Pre-release', what: 'The first version', wrote: '', asked: 'Marta Nowak', live: '2026-12-25T04:58:30Z', share: 0, record: 'R-1068' }] } })
  assert.deepEqual((await pave('release status refunds')).out.split('\n').slice(0, 3), ['No customer has refunds yet.', says, 'Run record R-1068'])
})

test('One of our own repositories is no app, so nothing here is called live: its run records are the answer', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.says['GET /v1/records'] = () => ({ status: 200, body: { parts: [{ name: 'company-org', what: 'One of our own repositories', why: '', asked: { by: 'before Pave', at: '2024-03-04T03:41:00Z' }, records: ['INC-5', 'INC-19'] }] } })
  assert.equal((await pave('why company-org')).out, `One of our own repositories

Asked  before Pave, 4 March 2024

Run records INC-5, INC-19`)
})

test('Why an app is here: each part begins with its name, and what never went to customers says so', async t => {
  const { it, pave } = await platform(t), asked = { by: 'Ines Carvalho', at: '2024-03-04T03:41:00Z' }, records = ['R-1012']
  await pave('login')
  it.says['GET /v1/records'] = () => ({ status: 200, body: { parts: [{ name: 'merchant-app', what: 'The app', why: 'Shows a business its money', asked, live: { version: 'v1.0.0', asked: 'Ines Carvalho' }, records }, { name: 'web', what: 'A component of the type web', why: 'Shows a business its money', asked, records }] } })
  assert.equal((await pave('why merchant-app')).out, `merchant-app, the app

Why    Shows a business its money
Asked  Ines Carvalho, 4 March 2024
Live   v1.0.0, asked by Ines Carvalho

Run records R-1012

web, a component of the type web

Why    Shows a business its money
Asked  Ines Carvalho, 4 March 2024
Live   not yet

Run records R-1012`)
})

test('02:12 on Tuesday', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.says['GET /v1/apps/refunds/releases'] = () => ({ status: 200, body: { versions: [{ version: 'v1.2.0', word: 'Pre-release', what: 'Faster', wrote: 'leila-haddad', asked: 'leila-haddad', live: '2021-09-14T01:12:00Z', share: 0, record: 'R-1088', back: { at: '2021-09-14T01:21:00Z', by: 'Pave', incident: 'INC-209', record: 'R-1088' } }] } })
  assert.equal((await pave('release list refunds')).out, 'v1.2.0  Pre-release  14 September 2021  Faster  R-1088, went back 14 September 2021, INC-209')
  it.says['GET /v1/agents'] = () => ({ status: 200, body: { agents: [{ name: 'upkeep', team: 'platform', purpose: 'Keeps images current', level: 3 }, { name: 'triage', team: 'checkout', purpose: 'Sorts issues', level: 2, paused: 'R-1120' }, { name: 'walker', team: 'platform', purpose: 'Reads pages', level: 0, counts: false, why: 'nobody tested it yet' }] } })
  assert.equal((await pave('agent list')).out, 'upkeep  platform  Keeps images current  level 3\ntriage  checkout  Sorts issues          paused, R-1120\nwalker  platform  Reads pages           nobody tested it yet')
})

test('An end says why, also in the words that Pave writes down itself', () => {
  assert.equal(step({ n: 2, at: '2026-12-25T03:37:26Z', who: 'pave', what: 'refused', data: { text: 'Somebody closed pull request 13 in company-org' } }), 'refused: Somebody closed pull request 13 in company-org')
  assert.equal(step({ n: 2, at: '2026-12-25T03:37:26Z', who: 'pave', what: 'refused', data: { says: 'Sofia said no' } }), 'Sofia said no')
})
