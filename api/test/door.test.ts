import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { test, type TestContext } from 'node:test'
import { broken } from '../records.ts'
import { GUEST_UNTIL, appFile } from './company.ts'
import { carry, tellLate } from '../papers.ts'
import { world } from './world.ts'

async function scene(t: TestContext) {
  const w = await world(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() }); w.github.addRepo('product-api-payments', {}); w.github.addRepo('product-api-payouts', {}); w.github.addRepo('platform-clusters', {})
  const program = await w.start(), image = w.build('refunds')
  await w.until('it is in staging', async () => (await program.pave.records.sql`select 1 from records where ask = 'image' and state = 'done'`)[0], () => { w.approve(); w.deploy(); w.porthos() })
  return { w, program, image }
}

test('A guest reads a run record, is refused everything else, and finds every door closed on the day after', async t => {
  const { w, program } = await scene(t), get = async (path: string) => { const { status, body } = await w.call(program, 'an-auditor', 'GET', path); return [status, body.message ?? body.record ?? body.guest] }
  assert.deepEqual(await get('/v1/records/R-1001'), [200, 'R-1001'])
  assert.deepEqual(await get('/v1/me'), [200, GUEST_UNTIL])
  assert.deepEqual(await get('/v1/apps/refunds'), [403, 'A guest reads run records, and nothing else.'])
  assert.equal((await w.call(program, 'an-auditor', 'POST', '/v1/apps/refunds/pause', { reason: 'x' })).status, 403)
  w.github.commit('company-org', { 'guests.yaml': 'an-auditor: {reason: yearly audit, until: 2026-11-30}\n' })
  assert.deepEqual(await get('/v1/records/R-1001'), [403, 'Your time as a guest ended on 30 November. Ask Security.'])
})

test('Nobody comes in without a pass, with an old one, or with the pass of a program', async t => {
  const w = await world(t), program = await w.start(), ask = async (authorization?: string, path = '/v1/me') => { const answer = await fetch(`http://127.0.0.1:${program.port}${path}`, { headers: authorization ? { authorization } : {} }); return [answer.status, (await answer.json() as any).message] }
  assert.equal((program.server.address() as AddressInfo).address, '127.0.0.1', 'and a test opens no door to the network')
  assert.deepEqual(await ask(), [401, 'Sign in first. Type: pave login.'])
  assert.equal((await ask('Bearer a.b.c'))[0], 401)
  const pass = w.signIn.person('leila-haddad')
  assert.equal((await ask(pass))[0], 200)
  assert.equal((await ask(w.signIn.program('production', 'write-production')))[0], 403)
  assert.equal((await ask(w.signIn.program('production', 'write-production'), '/v1/approval/asks'))[0], 403)
  assert.equal((await ask(w.signIn.program('nonprod', 'write-production'), '/v1/letters'))[0], 403, 'the letterbox of production stands in the cluster production')
  assert.equal((await ask(w.signIn.program('production', 'write-production', 'refunds'), '/v1/letters'))[0], 403, 'an app that calls itself letterbox')
  assert.deepEqual(await ask(w.signIn.program('nonprod', 'write-staging'), '/v1/letters'), [200, undefined], 'the letterbox comes with the account that may write its shelf')
  assert.equal((await ask(w.signIn.person('leila-haddad'), '/v1/approval/asks'))[0], 403)
  const other = w.signIn.person('leila-haddad', 1)
  w.signIn.end(other)
  assert.deepEqual(await ask(other), [401, 'Your sign-in has ended. Type: pave login.'])
  assert.equal((await ask(undefined, '/health'))[0], 200)
  const beat = await (await fetch(`http://127.0.0.1:${program.port}/v1/heartbeat`)).json() as object
  assert.deepEqual(Object.keys(beat), ['api', 'steps', 'github', 'releases', 'clock', 'papers', 'outside', 'database'])
})

test('The same key twice is one ask, and a key for another ask is refused', async t => {
  const { w, program } = await scene(t), ask = (purpose: string, key = 'one-key-of-leila') => w.call(program, 'leila-haddad', 'POST', '/v1/apps', { name: 'fees', team: 'checkout', type: 'api', purpose, tier: 'low', data: 'internal' }, { key }), one = await ask('Works out fees'), two = await ask('Works out fees'), other = await ask('Something else')
  assert.deepEqual([one.body.record, two.body.record, other.status], [one.body.record, one.body.record, 409], JSON.stringify(other.body))
  const answer = await fetch(`http://127.0.0.1:${program.port}/v1/apps`, { method: 'POST', headers: { authorization: w.signIn.person('leila-haddad') }, body: '{}' })
  assert.match((await answer.json() as any).message, /Idempotency-Key/)
})

test('An ask for a release names the app and nothing of its own: no run, no image, no version, no commit', async t => {
  const { w, program } = await scene(t), records = async () => Number((await program.pave.records.sql`select count(*) as n from records`)[0]!.n), before = await records()
  for (const own of [{ run: 99999999999 }, { image: `sha256:${'a'.repeat(64)}` }, { version: 'v9.9.9' }, { commit: 'b'.repeat(40) }]) {
    const { status, body } = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds', ...own })
    assert.deepEqual([status, body.message], [400, `${Object.keys(own)[0]} is not a key. Known: app, reason.`])
  }
  assert.equal(await records(), before, 'nothing is written')
})

test('A team reads its own records, and nobody can read or say yes in the name of another', async t => {
  const { w, program } = await scene(t), read = async (who: string) => (await w.call(program, who, 'GET', '/v1/records/R-1001')).status
  assert.deepEqual([await read('leila-haddad'), await read('ben-whitfield'), await read('daniel-okafor'), await read('ravi-shah')], [200, 200, 200, 403])
  const record = (await w.call(program, 'leila-haddad', 'GET', '/v1/records/R-1001')).body
  assert.equal(broken(record.entries), undefined, 'the chain holds')
  const fees = (await w.call(program, 'leila-haddad', 'POST', '/v1/apps', { name: 'fees', team: 'checkout', type: 'api', purpose: 'Works out fees', tier: 'low', data: 'internal' })).body.record
  assert.deepEqual([(await w.call(program, 'leila-haddad', 'POST', `/v1/records/${fees}/yes`, {})).body.message, (await w.call(program, 'sofia-marques', 'POST', `/v1/records/${fees}/yes`, {})).body.page], ['You asked for this. Somebody else has to agree.', `http://approve.pavedroads.localhost:7080/requests/${fees}`])
})

test('That was not me: what waits is refused, the image is blocked, and Security hears', async t => {
  const { w, program, image } = await scene(t)
  w.kube.healthy('refunds', 'staging', 31)
  const asked = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' }), { record } = asked.body
  assert.equal(asked.status, 202, JSON.stringify(asked.body))
  await w.until('the request', () => /to production/.test(w.github.repo('platform-deployments').pulls.at(-1)!.title))
  assert.equal((await w.call(program, 'ravi-shah', 'POST', `/v1/records/${record}/not-me`, {})).status, 403)
  const said = await w.call(program, 'leila-haddad', 'POST', `/v1/records/${record}/not-me`, {})
  assert.deepEqual([said.status, said.body.asked], [202, ['Daniel', 'Amara']], JSON.stringify(said.body))
  await w.until('it is refused', async () => (await program.pave.records.row(record))!.state === 'refused')
  assert.equal(w.github.repo('platform-deployments').pulls.at(-1)!.state, 'closed')
  await w.until('the image is blocked', () => w.github.file('security-guardrails', 'blocked.yaml')!.includes(image.image), () => w.approve())
  const out = await w.call(program, 'leila-haddad', 'GET', '/v1/me', undefined, { minutesAgo: 1 })
  assert.deepEqual([out.status, out.body.message], [401, 'You said "that was not me", so every sign-in of yours has ended. Sign in again.'])
  await w.until('Security hears', () => w.github.repo('platform-clusters').issues[0])
  assert.match(w.github.repo('platform-clusters').issues[0]!.body, new RegExp(`^Somebody says ${record} was not them\\. Security has to look`))
  await new Promise(done => setTimeout(done, 1100))                                              // signed in anew
  assert.match((await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).body.message, /blocked/)
})

test('Somebody has to go at once: Pave carries the order of pave-approval to the sign-in, also when that was away for a moment', async t => {
  const w = await world(t), papers: string[] = [], tries: string[] = []
  let mood = 503, slow = 0
  const people = createServer(async (ask, answer) => { let text = ''; for await (const piece of ask) text += piece; tries.push(text); if (slow) await new Promise(done => setTimeout(done, slow)); if (mood === 200) papers.push(`${ask.method} ${ask.url} ${text}`); answer.writeHead(mood).end(mood === 404 ? '{"error": "x has no account here"}' : '{}') })
  await new Promise<void>(done => people.listen(0, '127.0.0.1', done))
  t.after(() => { people.closeAllConnections(); people.close() })
  w.parts.settings.people = `http://127.0.0.1:${(people.address() as { port: number }).port}`
  const program = await w.start(), send = (paper: string) => w.call(program, 'pave-approval', 'POST', '/v1/approval/orders', { paper }), said = await send('one.signed.paper')
  assert.deepEqual([said.status, said.body.state, papers], [202, 'waits', []])
  mood = 200
  await w.until('it is there', () => papers.length)
  const two = await send('another.signed.paper'), once = await w.until('it was heard', async () => { const { body } = await send('one.signed.paper'); return body.state === 'done' && body })
  assert.deepEqual([two.body.state, papers], ['done', ['POST /v1/orders one.signed.paper', 'POST /v1/orders another.signed.paper']], 'each one once, however often somebody asks how it went')
  assert.ok(Date.now() - Date.parse(once.at) < 15_000, 'and since when')
  // What the sign-in does not take is not brought again, and whoever sent it hears that it was not done.
  for (const [status, state] of [[403, 'refused'], [404, 'nobody'], [409, 'done']] as const) { mood = status; assert.equal((await send(`paper.of.${status}`)).body.state, state) }
  // A slow sign-in keeps nobody waiting, and the second paper never passes the first one.
  tries.length = 0; papers.length = 0; mood = 200; slow = 4_000
  const [out, back] = await Promise.all([send('the.out.paper'), new Promise(done => setTimeout(done, 100)).then(() => { slow = 0; return send('the.in.paper') })])
  assert.deepEqual([out.body.state, back.body.state], ['waits', 'waits'])
  await w.until('both are there', () => papers.length === 2)
  assert.deepEqual(papers, ['POST /v1/orders the.out.paper', 'POST /v1/orders the.in.paper'])
  assert.equal((await w.call(program, 'daniel-okafor', 'POST', '/v1/approval/orders', { paper: 'one.of.mine' })).status, 403)
})

test('Somebody who has to go and can still sign in after a minute: Platform is called at any hour, in public without a name, until it is done', async t => {
  const w = await world(t)
  let mood = 503
  const people = createServer((_, answer) => { answer.writeHead(mood, { 'content-type': 'application/json' }).end(JSON.stringify(mood === 200 ? {} : { error: 'played' })) })
  await new Promise<void>(done => people.listen(0, '127.0.0.1', done))
  t.after(() => { people.closeAllConnections(); people.close() })
  w.parts.settings.people = `http://127.0.0.1:${(people.address() as { port: number }).port}`
  w.github.addRepo('platform-clusters', {})
  const { pave } = w.pave(), { sql } = pave.records, alarms = () => w.github.repo('platform-clusters').issues, part = (what: object) => Buffer.from(JSON.stringify(what)).toString('base64url')
  const arrives = (id: string, order: 'out' | 'in', seconds: number) => sql`insert into seen (source, mark, at) values (${`paper:${id}`}, ${`${part({ typ: 'order+jwt' })}.${part({ order, name: 'owen-price', by: 'amara-mensah', jti: id })}.signed`}, ${new Date(Date.now() - seconds * 1000)})`
  const calls = async () => (await sql<{ state: string }[]>`select state from records where ask = 'alarm'`).map(one => one.state)
  const silent = async () => { mood = 503; await assert.rejects(carry(pave), /The sign-in does not take an order/) }, answers = async (status: number) => { mood = status; await carry(pave) }

  await arrives('back', 'in', 70); await silent(); await tellLate(pave)
  assert.deepEqual(await calls(), [], 'letting somebody in again can wait')
  await answers(200)

  await arrives('one', 'out', 50); await silent(); await tellLate(pave)
  assert.deepEqual(await calls(), [], 'it may be over in a moment')
  await sql`update seen set at = ${new Date(Date.now() - 70_000)} where source = 'paper:one'`
  await tellLate(pave); await tellLate(pave)
  await w.until('Platform is called', () => alarms().length)
  assert.equal(alarms()[0]!.title, 'The sign-in does not take an order of Security')
  assert.match(alarms()[0]!.body, /Platform has to look\.[\s\S]*close their sign-in by hand[\s\S]*http:\/\/approve\.pavedroads\.localhost:7080\/hurry/)
  assert.doesNotMatch(alarms()[0]!.body, /owen|amara/i)

  // The first paper gets too old, and a new one is on its way: they can still sign in, so nothing is fine again.
  await answers(403); await tellLate(pave)
  assert.equal(alarms()[0]!.state, 'open', 'nothing waits, and nobody is out')
  await arrives('two', 'out', 0); await silent(); await tellLate(pave)
  assert.equal(alarms()[0]!.state, 'open')
  await answers(200); await tellLate(pave)
  assert.deepEqual([alarms().map(one => one.state), await calls()], [['closed'], ['done']])
})

test('What the portal and the command read: people, apps, a team, costs, and why something is here', async t => {
  const { w, program } = await scene(t), get = async (path: string, who = 'leila-haddad') => (await w.call(program, who, 'GET', path)).body
  assert.deepEqual(await get('/v1/me'), { account: 'leila-haddad', name: 'Leila Haddad', teams: [{ team: 'checkout', role: 'engineer' }], onCall: false, invented: true })
  const apps = await get('/v1/apps')
  assert.deepEqual(apps.apps.map((one: any) => one.name).sort(), ['payments', 'payouts', 'refunds'])
  assert.equal(apps.apps.find((one: any) => one.name === 'refunds').purpose, 'Gives a customer their money back')
  const app = await get('/v1/apps/refunds')
  assert.deepEqual(app.runs.places.map(({ since, ...place }: any) => place), [{ environment: 'production', waitsFor: 'the first release' }, { environment: 'staging', version: 'v1.0.0', healthy: true }, { environment: 'development', version: 'v1.0.0', healthy: true }])
  assert.deepEqual(app.runs.places.map((place: any) => !!Date.parse(place.since)), [false, true, true], 'since when it runs as it does now')
  assert.deepEqual([app.porthos.ready, app.cost.total, app.logs], [true, 11, undefined])
  assert.equal(app.links.runbook, 'https://github.com/pavedroads/product-api-refunds/blob/main/docs/when-it-fails.md', 'the page that each golden path brings along')
  assert.deepEqual((await get('/v1/apps/refunds', 'ravi-shah')).logs, { no: 'Logs of refunds are for Checkout and who is on call' })
  assert.deepEqual((await get('/v1/apps/refunds/releases')).next.version, 'v1.0.0')
  const { bill, places, budget } = await get('/v1/apps/refunds/cost')
  assert.deepEqual([budget, bill.total, places], [{ team: 'checkout', used: 11, limit: 400 }, 11, [{ environment: 'staging', pounds: 11 }, { environment: 'development', pounds: 11 }]], 'each place has its price, and the furthest one counts')
  assert.equal((await get('/v1/teams/checkout')).people.length, 5)
  assert.match((await get('/v1/teams/checkout', 'ravi-shah')).waits.no, /Only Checkout/)
  assert.deepEqual((await get('/v1/records?about=refunds/api')).parts.map((one: any) => [one.name, one.records]), [['api', ['R-1001']]])
  for (const path of ['/v1/apps/refunds/objectives', '/v1/apps/refunds/security', '/v1/apps/refunds/why', '/v1/waiting']) assert.equal((await w.call(program, 'leila-haddad', 'GET', path)).status, 200, path)
})

test('Somebody types the name of the repository where an app is wanted: Pave understands it, in the address, behind the question mark and in what is sent', async t => {
  const { w, program } = await scene(t), call = async (method: string, path: string, body?: object, key?: string) => (await w.call(program, 'leila-haddad', method, path, body, key ? { key } : {})).body, same = async (path: string) => { const [one, other] = [await call('GET', path), await call('GET', path.replace('refunds', 'product-api-refunds'))]; assert.deepEqual({ ...other, asOf: '' }, { ...one, asOf: '' }, path) }
  for (const path of ['/v1/apps/refunds', '/v1/apps/refunds/releases', '/v1/apps/refunds/cost', '/v1/apps/refunds/why', '/v1/records?about=refunds/api', '/v1/secrets?app=refunds']) await same(path)
  assert.equal((await call('GET', '/v1/apps/product-api-refund')).message, 'There is no app called refund. Did you mean refunds?')
  w.kube.healthy('refunds', 'staging', 31)
  const { record } = await call('POST', '/v1/releases', { app: 'product-api-refunds' }, 'one-key-of-leila')
  assert.equal((await program.pave.records.row(record))!.app, 'refunds')
  assert.equal((await call('POST', '/v1/releases', { app: 'refunds' }, 'one-key-of-leila')).record, record, 'it is the same ask')
  assert.match((await call('POST', '/v1/apps', { name: 'product-api-fees', team: 'checkout', type: 'api', purpose: 'Works out fees', tier: 'low', data: 'internal' })).message, /Take fees/, 'the name of a new app stays as it was typed')
})

test('Our own repositories and the wikis of the teams are no apps: nobody ends one, gives one away or asks how it runs. Only a tool has versions', async t => {
  const { w, program } = await scene(t), call = async (method: string, path: string, body?: object, who = 'mateo-ruiz') => { const { status, body: said } = await w.call(program, who, method, path, body); return [status, said.message, said.hint] }
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}team-platform: platform\n` }); w.github.addRepo('platform-cli', {})
  const own = [404, 'company-org is no app. It is one of our own repositories.', 'It is here: https://github.com/pavedroads/company-org'], tool = [404, 'platform-cli is no app. It is one of our own tools.', 'Its versions: pave release list platform-cli'], wiki = [404, 'team-platform is no app. It is the wiki of a team.', 'It is here: https://github.com/pavedroads/team-platform']
  for (const [name, no] of [['company-org', own], ['platform-cli', tool], ['team-platform', wiki]] as const) {
    for (const path of ['', '/cost', '/objectives', '/security', '/why', '/logs']) assert.deepEqual(await call('GET', `/v1/apps/${name}${path}`), no, path)
    assert.deepEqual(await call('POST', `/v1/apps/${name}/retire`, {}), no); assert.deepEqual(await call('POST', `/v1/apps/${name}/move`, { team: 'checkout' }), no); assert.deepEqual(await call('POST', `/v1/apps/${name}/pause`, { reason: 'Nobody can pay, see INC-209.' }), no)
    assert.deepEqual(await call('POST', '/v1/exceptions', { rule: 'SEC-04', app: name, reason: 'The fix is not out yet.', protects: 'Nobody reaches it from outside.' }), no)
  }
  for (const name of ['company-org', 'team-platform']) { const no = name === 'company-org' ? own : wiki; assert.deepEqual(await call('GET', `/v1/apps/${name}/releases`), no); assert.deepEqual(await call('POST', '/v1/releases', { app: name }), no) }
  assert.equal((await call('GET', '/v1/apps/platform-cli/releases'))[0], 200, 'a tool has versions')
  assert.deepEqual((await call('GET', '/v1/apps/org')).slice(0, 2), [404, 'There is no app called org.'], 'and nobody is sent to one of ours')
  assert.equal(Number((await program.pave.records.sql`select count(*) as n from records where app = any(${['company-org', 'platform-cli', 'team-platform']})`)[0]!.n), 0)
  // An alarm in one of ours has a run record all the same. This is the one call that finds it by name, and an auditor may ask too.
  w.github.issue('company-org', { title: 'Alarm: a commit came past us in company-org', labels: ['alarm'], by: 'pavedroads-pave-approval[bot]', body: 'A commit came past us.' })
  const [alarm] = await w.until('the alarm has a number', async () => { const rows = await program.pave.records.sql<{ record: string }[]>`select record from records where app = 'company-org'`; return rows.length > 0 && rows }, () => { w.people() })
  const { status, body } = await w.call(program, 'an-auditor', 'GET', '/v1/records?about=company-org')
  assert.deepEqual([status, body.parts.map((one: any) => [one.name, one.what, one.records])], [200, [['company-org', 'One of our own repositories', [alarm!.record]]]])
  assert.deepEqual(await call('GET', '/v1/apps/company-org'), own, 'and it is still no app')
  assert.equal((await call('GET', '/v1/records?about=org'))[0], 404)
})

test('A quiet connection stays open: the next question on it gets its answer, also after more than five seconds', async t => {
  const { program } = await scene(t), line = connect(program.port, '127.0.0.1').on('error', () => {}), closed = new Promise<string>(done => line.once('close', () => done('Pave closed the connection')))
  const ask = () => Promise.race([closed, new Promise<string>(done => { line.once('data', part => done(String(part))).write('GET /health HTTP/1.1\r\nhost: x\r\n\r\n') })])
  t.after(() => line.destroy())
  assert.match(await ask(), /^HTTP\/1\.1 200/)
  await new Promise(done => setTimeout(done, 7_000))
  assert.match(await ask(), /^HTTP\/1\.1 200/)
})

test('GitHub is silent: whoever only looks hears that, and whoever asks for something hears that nothing is written down', async t => {
  const w = await world(t), program = await w.start(), ask = (method: string, path: string, body?: object) => w.call(program, 'leila-haddad', method, path, body)
  await ask('GET', '/v1/me')
  w.github.mood = 'off'
  const { status, body } = await ask('POST', '/v1/apps', { name: 'reports', team: 'checkout', type: 'job', purpose: 'A trial of a silent hour', tier: 'low', data: 'internal' })
  if (status === 503 && !body.record) assert.match(body.message, /does not answer\. It is not you\. Nothing is written down yet, so ask again in a minute\.$/)
  else assert.ok(body.record, JSON.stringify(body))
  const looked = await ask('GET', '/v1/apps/refunds/releases')
  if (looked.status === 503) assert.match(looked.body.message, /It is not you\.$/)
})
