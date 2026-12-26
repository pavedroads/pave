import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createPublicKey, verify } from 'node:crypto'
import { readFileSync, symlinkSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { test } from 'node:test'
import { compared } from '../do/check.ts'
import { readable } from '../lines.ts'
import { front } from '../run/front.ts'
import { callers, fits, play } from '../run/ways.ts'
import { platform } from './help.ts'
import { starter } from './starter.ts'

const docker = spawnSync('docker', ['version'], { stdio: 'ignore' }).status === 0
const dockerfile = 'FROM ghcr.io/pavedroads/images/node-26:2026.12.25@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661\nCOPY build/app /app/\nENTRYPOINT ["/nodejs/bin/node", "/app/main.js"]\n'
const head = (name: string, owner = 'checkout') => `apiVersion: pavedroads.dev/v1\nkind: App\nname: ${name}\nowner: ${owner}\npurpose: Shows what an app gets\ntier: low\ndata: internal\ncomponents:\n`
const file = (name: string, more: string) => `${head(name)}  api:\n    type: api\n${more}`
// Answers with all that it got, and with what the others say.
const shows = `import { createServer } from 'node:http'
const { PORT, LISTEN_ON, PAYMENTS_URL, CARD_PROCESSOR_URL, ...env } = process.env
const ask = async (url, more) => { const a = await fetch(url, more); return { status: a.status, body: await a.json() } }
createServer(async (q, a) => {
  if (q.url === '/health') return a.end()
  a.end(JSON.stringify({ part: process.argv[2], key: env.CARD_PROCESSOR_KEY, port: PORT, days: env.REFUND_WINDOW_DAYS, keys: env.CALLER_KEYS, hold: await ask(PAYMENTS_URL + '/holds/17?x=1'), card: await ask(CARD_PROCESSOR_URL + '/charges', { method: 'POST' }), pass: q.headers.authorization }))
}).listen(PORT, LISTEN_ON)`
const quiet = (...args: string[]) => spawnSync('docker', args, { stdio: 'ignore' }).status === 0
/** Docker takes a moment to let go of what a container had. */
async function forget(app: string, ...stores: string[]) {
  for (const container of stores.map(store => `pave-${app}.${store}`)) for (let tries = 0; tries < 20 && quiet('volume', 'inspect', container); tries++) {
    quiet('rm', '--force', container)
    if (!quiet('volume', 'rm', container)) await new Promise(done => setTimeout(done, 250))
  }
}
const asked = async (address: string, headers = {}) => (await fetch(address, { headers })).json() as Promise<any>

test('Every call goes to a stand-in, every secret is made up, and whoever may call has a pass for this run', async t => {
  const { until, write } = await platform(t)
  write('app.yaml', file('shows', '    openTo: {merchant-app: [ask], public: [read]}\n    calls: [payments, partner/card-processor]\n    settings: {REFUND_WINDOW_DAYS: 90}\n    environments: {development: {settings: {REFUND_WINDOW_DAYS: 120}}}\n    secrets: [CARD_PROCESSOR_KEY]\n'))
  write('Dockerfile', dockerfile)
  write('build/app/main.js', shows)
  write('build/app/package.json', '{"type":"module"}')
  write('tests/stand-ins/payments.json', '[{"method": "GET", "path": "/holds/{id}", "answer": {"status": 200, "body": {"state": "held"}}}]')
  const run = await until('app run', /Stop it with/)
  const address = /running api (\S+)/.exec(run.said())![1], header = readFileSync(/-H @(\S+)/.exec(run.said())![1], 'utf8').trim()
  const got = await asked(address, { authorization: header.replace('Authorization: ', '') })
  assert.equal(got.part, 'api')
  assert.equal(got.days, '120', 'the setting of development counts')
  assert.match(got.key, /^made-up-/)
  // 127.0.0.2 is this laptop too. Whatever answers there answers everybody in the same network.
  for (const port of [got.port, new URL(address).port]) await assert.rejects(fetch(`http://127.0.0.2:${port}/health`), 'nobody else in this network reaches it')
  assert.deepEqual(got.hold, { status: 200, body: { state: 'held' } })
  assert.equal(got.card.status, 503)
  assert.match(got.card.body.message, /^Nobody plays card-processor for POST \/charges\. Write the answer into tests\/stand-ins\/card-processor\.json$/)

  const [head, body, seal] = got.pass.replace('Bearer ', '').split('.'), said = JSON.parse(Buffer.from(body, 'base64url').toString())
  assert.ok(verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey({ key: JSON.parse(got.keys).keys[0], format: 'jwk' }), Buffer.from(seal, 'base64url')), 'the keys that the app got fit the pass')
  assert.deepEqual(said.aud, ['shows'])
  assert.match(said['kubernetes.io'].namespace, /^dp-pavedroads-merchant-app-development-[0-9a-f]{8}$/)
  assert.equal(said['kubernetes.io'].serviceaccount.name, 'merchant-app.api')
  assert.equal(await run.stop(), 0)

  const next = await until('app run', /Stop it with/)
  const now = await asked(/running api (\S+)/.exec(next.said())![1])
  assert.notEqual(JSON.parse(now.keys).keys[0].n, JSON.parse(got.keys).keys[0].n, 'the next run has another key, so it refuses the old pass')
  await next.stop()
})

test('Yuki tries refunds', { skip: !docker && 'needs Docker', timeout: 60_000 }, async t => {
  const { pave, until, write, folder } = await platform(t), name = `pave-try-${process.pid}`
  t.after(() => forget(name, 'db'))
  write('app.yaml', file(name, '    uses: [db]\nresources:\n  db: {type: database, purpose: Try, keep: 1 day}\n'))
  write('Dockerfile', dockerfile)
  write('build/app/package.json', '{"type":"module"}')
  write('build/app/main.js', `import { createServer } from 'node:http'
import postgres from 'postgres'
const db = postgres(process.env.DB_URL, { onnotice() {} })
await db\`create table if not exists refunds (what text)\`
createServer(async (q, a) => {
  if (q.url === '/health') return a.end()
  if (q.method === 'POST') await db\`insert into refunds values ('asked by Yuki')\`
  a.end(JSON.stringify((await db\`select what from refunds\`).map(r => r.what)))
}).listen(process.env.PORT, process.env.LISTEN_ON)`)
  symlinkSync(join(import.meta.dirname, '../../node_modules'), join(folder, 'build/app/node_modules'))
  write('tables/test-data.sql', "insert into refunds values ('from the test data')")
  const first = await until('app run', /Stop it with/)
  assert.match(first.said(), /running db, a database of your own\n/)
  const address = /running api (\S+)/.exec(first.said())![1]
  assert.deepEqual(await (await fetch(address, { method: 'POST' })).json(), ['from the test data', 'asked by Yuki'])
  assert.match((await pave('app run')).err, /runs already in another terminal of this laptop\./)
  assert.equal(await first.stop(), 0)

  const second = await until('app run', /Stop it with/)
  assert.match(second.said(), /with the data of last time/)
  assert.deepEqual(await asked(/running api (\S+)/.exec(second.said())![1]), ['from the test data', 'asked by Yuki'], 'the data stayed, and the test data came in once')
  await second.stop()
  assert.equal(spawnSync('docker', ['ps', '--quiet', '--filter', `label=dev.pavedroads.app=${name}`], { encoding: 'utf8' }).stdout, '', 'nothing runs on')
})

test('A page asks the api of its own app, and comes with a pass of that app', async t => {
  const { until, write } = await platform(t)
  write('app.yaml', `${head('pair')}  web:\n    type: web\n    uses: [api]\n  api:\n    type: api\n`)
  write('Dockerfile', dockerfile)
  write('build/app/package.json', '{"type":"module"}')
  write('build/app/main.js', `import { createServer } from 'node:http'
const { API_URL, CALLER_KEYS, LISTEN_ON, PORT } = process.env
createServer(async (q, a) => {
  if (q.url === '/health') return a.end()
  if (API_URL) return a.end(await (await fetch(API_URL + '/x', { method: 'POST', body: 'soup' })).text())
  let body = ''
  for await (const part of q) body += part
  a.end(JSON.stringify({ path: q.url, body, pass: q.headers.authorization, keys: !!CALLER_KEYS }))
}).listen(PORT, LISTEN_ON)`)
  const run = await until('app run', /Stop it with/)
  const got = await asked(/running web (\S+)/.exec(run.said())![1]), pass = JSON.parse(Buffer.from(got.pass.split('.')[1], 'base64url').toString())
  assert.deepEqual([got.path, got.body, got.keys], ['/x', 'soup', true])
  assert.deepEqual([pass.aud, pass['kubernetes.io'].serviceaccount.name], [['pair'], 'pair.api'])
  await run.stop()
})

test('A page for one team knows who sits there', async t => {
  const { it, until, write, pave } = await platform(t)
  write('app.yaml', `${head('desk', 'settlement')}  web:\n    type: web\n    openTo: [team/settlement]\n  shop:\n    type: web\n    openTo: [public]\n`)
  write('Dockerfile', dockerfile)
  write('build/app/package.json', '{"type":"module"}')
  write('build/app/main.js', "import { createServer } from 'node:http'\ncreateServer((q, a) => a.end(q.url === '/health' ? '' : JSON.stringify({ person: q.headers['x-pavedroads-person'] ?? null }))).listen(process.env.PORT, process.env.LISTEN_ON)")
  const who = async (more = {}) => {
    const run = await until('app run', /Stop it with/), at = (name: string) => new RegExp(`running ${name} (\\S+)`).exec(run.said())![1]
    const said = [(await asked(at('web'), more)).person, (await asked(at('shop'))).person, /you are (\S+) there/.exec(run.said())?.[1]]
    await run.stop()
    return said
  }
  assert.deepEqual(await who(), ['leila-haddad', null, 'leila-haddad'], 'nobody is signed in, and a public page hears nothing')
  it.person = 'chloe-dubois'
  await pave('login')
  assert.deepEqual(await who({ 'x-pavedroads-person': 'sofia-marques' }), ['chloe-dubois', null, 'chloe-dubois'], 'nobody says for themselves who they are')
})

test('An app that stops by itself says why', async t => {
  const { pave, write } = await platform(t)
  write('app.yaml', file('breaks', ''))
  write('Dockerfile', dockerfile)
  write('build/app/main.js', "console.error('REFUND_WINDOW_DAYS is missing'); process.exit(1)")
  const ran = await pave('app run')
  assert.equal(ran.exit, 3)
  assert.match(ran.out, /api REFUND_WINDOW_DAYS is missing/)
  assert.equal(ran.err, 'api stopped by itself.\nIts last lines above say why.')
})

test('Two apps that start at the same moment keep their own addresses', async t => {
  const says = (word: string) => createServer((_ask, answer) => answer.end(word))
  // Another program has the first port, on the one localhost that Node does not ask first.
  const taken = says('somebody else'), from = await new Promise<number>(done => taken.listen(0, '::1', () => done((taken.address() as AddressInfo).port)))
  const fronts = await Promise.all([front(from), front(from)]), apps = fronts.map((_, k) => says(`app ${k}`))
  t.after(() => { for (const it of [taken, ...apps]) it.close(); for (const it of fronts) it.close() })
  await Promise.all(apps.map((app, k) => new Promise<void>(done => app.listen(fronts[k].behind, '127.0.0.1', done))))
  assert.equal(new Set([from, ...fronts.map(it => it.port)]).size, 3)
  for (const [k, { port }] of fronts.entries()) assert.equal(await (await fetch(`http://localhost:${port}/`)).text(), `app ${k}`)
})

test('A worker of our starter code finds its place in the topic', { skip: !docker && 'needs Docker', timeout: 60_000 }, async t => {
  const make = await starter()
  if (!make) return t.skip('platform-golden-paths does not answer')
  const { until, write } = await platform(t), name = `pave-try-w${process.pid}`
  for (const [path, text] of make({ name, owner: 'checkout', purpose: 'Counts meals', tier: 'low', data: 'internal', type: 'worker', language: 'node' })) write(path, text)
  t.after(() => forget(name, 'db', 'asked'))
  const run = await until('app run', /Stop it with/)
  assert.match(run.said(), /running worker\n/)
  assert.equal(await run.stop(), 0)
})

test('An app gets a job, a worker and a page, and all of it runs', { skip: !docker && 'needs Docker', timeout: 90_000 }, async t => {
  const make = await starter()
  if (!make) return t.skip('platform-golden-paths does not answer')
  const { until, write, pave, folder } = await platform(t), name = `pave-try-m${process.pid}`
  for (const [path, text] of make({ name, owner: 'checkout', purpose: 'Counts meals', tier: 'low', data: 'internal', type: 'api', language: 'node' })) write(path, text)
  t.after(() => forget(name, 'db', 'meal-asked'))
  for (const typed of ['cook --type job --schedule "by hand"', 'meal-asked --type topic', 'waiter --type worker', 'menu --type web']) {
    const ran = await pave(`app add ${typed}`)
    assert.equal(ran.exit, 0, ran.err)
  }
  const checked = compared({ folder, text: readFileSync(join(folder, 'app.yaml'), 'utf8') }, undefined)
  assert.equal(checked.exit, 0, checked.lines.join('\n'))
  const run = await until('app run', /Stop it with/)
  assert.match(run.said(), /running waiter\n/)
  assert.match(await (await fetch(/running menu (\S+)/.exec(run.said())![1])).text(), /<h1>pave-try-m\d+<\/h1>/)
  const tests = spawnSync('npm', ['test'], { cwd: folder, encoding: 'utf8' })
  assert.equal(tests.status, 0, tests.stdout + tests.stderr)
  assert.equal(await run.stop(), 0)
})

test('An app that keeps files finds a place for them', { skip: !docker && 'needs Docker', timeout: 60_000 }, async t => {
  const { until, write } = await platform(t)
  const name = `pave-try-f${process.pid}`
  t.after(() => forget(name, 'papers'))
  write('app.yaml', file(name, '    uses: [papers]\nresources:\n  papers: {type: files, purpose: Try, keep: 1 day}\n'))
  write('Dockerfile', dockerfile)
  write('build/app/package.json', '{"type":"module"}')
  write('build/app/main.js', `import { createServer } from 'node:http'
const url = new URL(process.env.PAPERS_URL)
createServer(async (q, a) => { if (q.url === '/health') return a.end(); const got = await fetch(url.origin + url.pathname); a.end(JSON.stringify({ path: url.pathname, status: got.status })) }).listen(process.env.PORT, process.env.LISTEN_ON)`)
  const run = await until('app run', /Stop it with/)
  // 403 and not 404: the place is there, and nobody reads it without the login.
  let got = { path: '', status: 0 }
  for (let tries = 0; tries < 20 && got.status !== 403; tries++) { got = await asked(/running api (\S+)/.exec(run.said())![1]); await new Promise(done => setTimeout(done, 500)) }
  assert.deepEqual(got, { path: '/files', status: 403 })
  await run.stop()
})

test('Small things of the run', () => {
  assert.ok(fits('/refunds/{id}/lines', '/refunds/17/lines'))
  assert.ok(!fits('/refunds/{id}', '/refunds/'))
  assert.ok(!fits('/refunds/{id}', '/refunds/17/lines'))
  assert.deepEqual(callers({ 'merchant-app': ['ask'], public: ['read'], 'team/checkout': ['read'], 'partner/bank': ['tell'] }), ['merchant-app'])
  assert.equal(readable('{"time":"2026-12-25T03:00:00Z","level":"info","component":"api","event":"call","method":"GET","status":200,"trace":"x"}'), 'call, method GET, status 200')
  assert.equal(readable('plain words'), 'plain words')
})

const isThere = (container: string) => spawnSync('docker', ['inspect', '--format', '{{.Id}}', container], { encoding: 'utf8' }).stdout.trim()
const gone = async (pid: number) => { for (let tries = 0; tries < 40; tries++) { try { process.kill(pid, 0) } catch { return true } await new Promise(done => setTimeout(done, 100)) } return false }
const simple = "import { createServer } from 'node:http'\ncreateServer((q, a) => a.end(String(process.pid))).listen(process.env.PORT, process.env.LISTEN_ON)"

test('With --fresh a second run touches nothing of the first one', { skip: !docker && 'needs Docker', timeout: 60_000 }, async t => {
  const { pave, until, write } = await platform(t), name = `pave-try-s${process.pid}`
  t.after(() => forget(name, 'db', 'old'))
  // The living run has only one of the two databases. The second run would start with the other one.
  write('app.yaml', `${head(name)}  api:\n    type: api\n    uses: [db]\n  other:\n    type: api\n    uses: [old]\nresources:\n  old: {type: database, purpose: Try, keep: 1 day}\n  db: {type: database, purpose: Try, keep: 1 day}\n`)
  write('Dockerfile', dockerfile)
  write('build/app/package.json', '{"type":"module"}')
  write('build/app/main.js', simple)
  const first = await until('app run --component api', /Stop it with/), container = isThere(`pave-${name}.db`)
  assert.ok(container)
  for (const typed of ['app run', 'app run --fresh', 'app run --fresh --component other']) {
    const ran = await pave(typed)
    assert.deepEqual([ran.exit, ran.err], [3, `${name} runs already in another terminal of this laptop.\nStop it there with Ctrl+C.`], typed)
    assert.equal(isThere(`pave-${name}.db`), container, typed)
  }
  assert.equal(await first.stop(), 0)
})

test('A run that was killed leaves programs behind, and --stop or the next run ends them', async t => {
  const { pave, until, write } = await platform(t)
  write('app.yaml', file('killed', ''))
  write('Dockerfile', dockerfile)
  write('build/app/package.json', '{"type":"module"}')
  write('build/app/main.js', simple)
  const killed = async () => {
    const run = await until('app run', /Stop it with/), pid = await asked(/running api (\S+)/.exec(run.said())![1])
    await run.kill()
    assert.doesNotThrow(() => process.kill(pid, 0), 'the program of the app goes on alone')
    return pid as number
  }
  const one = await killed(), stopped = await pave('app run --stop --json')
  assert.deepEqual([stopped.exit, JSON.parse(stopped.out)], [0, { stopped: 1 }])
  assert.ok(await gone(one), 'it said that nothing runs, and that is true')

  const two = await killed(), next = await until('app run', /Stop it with/)
  assert.ok(await gone(two), 'the next run begins alone')
  // A living run is left alone by the next one, and ended by --stop.
  const beside = await until('app run', /Stop it with/), mine = await asked(/running api (\S+)/.exec(next.said())![1])
  assert.equal(typeof mine, 'number')
  await Promise.all([next.stop(), beside.stop()])
})

test('A laptop without Docker: --stop finds nothing of the app, and says so', async t => {
  const { pave, write, folder } = await platform(t)
  write('app.yaml', file('alone', ''))
  const ran = await pave('app run --stop --json', { more: { PATH: folder } })
  assert.deepEqual([ran.exit, JSON.parse(ran.out)], [0, { stopped: 0 }])
})

test('A wrong answer in a file of the team is said before anything starts', async t => {
  const { pave, write } = await platform(t)
  write('app.yaml', file('shows', '    calls: [payments]\n'))
  write('Dockerfile', dockerfile)
  write('build/app/main.js', "console.log('it started')")
  const entry = (answer: object) => write('tests/stand-ins/payments.json', JSON.stringify([{ method: 'GET', path: '/x', answer: {} }, { method: 'POST', path: '/charges', answer }]))
  for (const [answer, says] of [
    [{ status: 0, body: {} }, 'status 0 is no answer. Write a whole number from 200 to 599, such as 201.'], [{ status: 201.5 }, 'status 201.5 is no answer. Write a whole number from 200 to 599, such as 201.'],
    [{ status: '201' }, 'status "201" is no answer. Write a whole number from 200 to 599, such as 201.'], [{ headers: { 'a b': 'c' } }, 'the header "a b" can\'t be sent. Write its name and its value as plain text.'], [{ headers: { a: 'b\nc' } }, 'the header "a" can\'t be sent. Write its name and its value as plain text.'],
  ] as const) {
    entry(answer)
    const ran = await pave('app run')
    assert.deepEqual([ran.exit, ran.err], [3, `tests/stand-ins/payments.json, entry 2 (POST /charges): ${says}`])
    assert.doesNotMatch(ran.out, /it started/)
  }
})

test('A mistake in app.yaml is said in the words of pave app check, and not as a mistake of ours', async t => {
  const { pave, write } = await platform(t)
  write('app.yaml', file('shows', '    calls: payments\n'))
  write('Dockerfile', dockerfile)
  const ran = await pave('app run')
  assert.deepEqual([ran.exit, ran.err], [3, 'app.yaml line 11: calls takes a list: [payments].\npave app check says all that is wrong.'])
})

test('A page in a browser may ask whoever is played', async t => {
  const { folder, write } = await platform(t)
  write('tests/stand-ins/payments.json', '[{"method": "POST", "path": "/holds", "answer": {"status": 201, "body": {"id": "h-1"}}}]')
  const way = await play(folder, 'payments'), headers = { origin: 'http://localhost:8080' }
  t.after(way.stop)
  const first = await fetch(`${way.url}/holds`, { method: 'OPTIONS', headers: { ...headers, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,idempotency-key' } })
  assert.deepEqual([first.status, ...['origin', 'methods', 'headers'].map(what => first.headers.get(`access-control-allow-${what}`))], [204, '*', 'POST', 'content-type,idempotency-key'])
  const then = await fetch(`${way.url}/holds`, { method: 'POST', headers })
  assert.deepEqual([then.status, then.headers.get('access-control-allow-origin')], [201, '*'])
  assert.equal((await fetch(`${way.url}/holds`, { method: 'POST' })).headers.get('access-control-allow-origin'), null, 'a program needs none of it')
})
