// The last lines of an app: who may read them, where they come from, and what is taken out.
import assert from 'node:assert/strict'
import { randomBytes, randomInt } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { cellOf, cellText, readApp } from '../cell.ts'
import { HIDDEN, asText, passFrom, shown, sinceWhen } from '../logs.ts'
import { appFile, world } from './world.ts'

const BEGAN = Date.now()      // a store keeps the time of a line, so it is the same at each question
const HOUR = 3600_000, esc = '\u001b', at = (minutes: number) => new Date(BEGAN - minutes * 60_000).toISOString()
/** OpenRiti's Observer and the sign-in, as `openapi/observer-api.yaml` and Keycloak describe them. */
async function observer(t: TestContext) {
  const it = { asked: [] as any[], passes: 0, mood: 'well' as 'well' | 'off' | 'no', lines: [] as { minutes: number; component: string; pod: string; log: string }[], url: '' }, good = randomBytes(12).toString('hex')
  const server = createServer(async (ask, answer) => {
    let text = ''
    for await (const piece of ask) text += piece
    if (it.mood === 'off') return void ask.socket.destroy()
    const say = (status: number, body: unknown) => answer.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (ask.url === '/realms/pavedroads/protocol/openid-connect/token') { const form = new URLSearchParams(text); it.passes++; return form.get('client_id') === 'pave-api' && form.get('client_assertion') === 'token-of-the-pod' ? say(200, { access_token: good, expires_in: 240 }) : say(401, {}) }
    if (it.mood === 'no' || ask.headers.authorization !== `Bearer ${good}`) return say(403, { title: 'forbidden' })
    const { searchScope, searchPhrase = '', limit, startTime, endTime } = JSON.parse(text)
    it.asked.push(searchPhrase ? { ...searchScope, searchPhrase } : searchScope)
    const logs = it.lines.filter(one => at(one.minutes) >= startTime && at(one.minutes) <= endTime && one.log.includes(searchPhrase) && !/"/.test(searchPhrase || ' ') && (!searchScope.component || searchScope.component === one.component)).sort((a, b) => a.minutes - b.minutes).slice(0, limit)
    say(200, { logs: logs.map(one => ({ timestamp: at(one.minutes), log: one.log, level: 'INFO', metadata: { componentName: one.component, podName: one.pod, environmentName: searchScope.environment } })), total: logs.length, tookMs: 3 })
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  it.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  t.after(() => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()) }))
  return it
}
async function scene(t: TestContext, more = '') {
  const store = await observer(t), w = await world(t), file = appFile('refunds', 'checkout', '    settings: {REFUND_WINDOW_DAYS: 90}\n  sender:\n    type: worker\n' + more), token = join(tmpdir(), `pave-token-${randomBytes(4).toString('hex')}`)
  writeFileSync(token, 'token-of-the-pod\n'); t.after(async () => (await import('node:fs/promises')).rm(token))
  w.parts.lines = { url: store.url, pass: passFrom(`${store.url}/realms/pavedroads`, token) }
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` }); w.github.addRepo('product-api-refunds', { 'app.yaml': file })
  w.github.commit('platform-deployments', { 'apps/refunds/staging.yaml': cellText(cellOf({ app: readApp(file), environment: 'staging', version: 'v1.0.0', image: `ghcr.io/pavedroads/refunds@sha256:${'a'.repeat(64)}`, record: 'R-1', versions: { api: '3.1.0', worker: '2.0.4', database: '1.0.0' } })) })
  const program = await w.start(), read = (path: string, who = 'leila-haddad') => w.call(program, who, 'GET', `/v1/apps/refunds/logs${path}`)
  store.lines = [
    { minutes: 3, component: 'refunds-api', pod: 'refunds-api-57d794c56-9r8cn', log: '{"level":"info","event":"calls ledger"}' }, { minutes: 1, component: 'refunds-sender', pod: 'refunds-sender-6b54b9f98f-pbq2m', log: 'refund re_71 sent, 1 try' },
    { minutes: 2, component: 'refunds-api', pod: 'refunds-api-57d794c56-r6w2z', log: 'an error, trying again' }, { minutes: 200, component: 'refunds-api', pod: 'refunds-api-57d794c56-9r8cn', log: 'an error of this morning' },
  ]
  return { store, read, program, w }
}

test('Ines opens the logs of refunds: they read only that these are for Checkout and who is on call', async t => {
  const { read, store } = await scene(t), ines = await read('?environment=staging', 'ravi-shah')       // somebody of another team
  assert.deepEqual([ines.status, ines.body.message], [403, 'Logs of refunds are for Checkout and who is on call.'])
  assert.equal(store.asked.length, 0, 'nobody even asked for them')
  assert.equal((await read('?environment=staging', 'chloe-dubois')).status, 200, 'Chloe is on call, and of another team')
  assert.equal((await read('?environment=staging', 'an-auditor')).status, 403, 'a guest reads no line')
})

test('pave app logs refunds --env staging: the last lines, the oldest first, from which component and copy', async t => {
  const { read, store } = await scene(t), { status, body } = await read('?environment=staging')
  assert.equal(status, 200)
  assert.deepEqual(body.lines.map((one: any) => [one.component, one.copy, one.environment, one.text]), [
    ['api', '9r8cn', 'staging', '{"level":"info","event":"calls ledger"}'], ['api', 'r6w2z', 'staging', 'an error, trying again'], ['sender', 'pbq2m', 'staging', 'refund re_71 sent, 1 try'],
  ])
  assert.equal(body.hidden, HIDDEN)
  assert.deepEqual((await read('?environment=staging&since=1d&text=error')).body.lines.map((one: any) => one.text), ['an error of this morning', 'an error, trying again'])
  assert.deepEqual((await read('?environment=staging&component=sender&since=15m')).body.lines.length, 1)
  const staging = { namespace: 'pavedroads', project: 'refunds', environment: 'staging' }
  assert.deepEqual(store.asked.sort((a, b) => Object.keys(a).length - Object.keys(b).length), [staging, staging, { ...staging, searchPhrase: 'error' }, { namespace: 'pavedroads', project: 'refunds', environment: 'staging', component: 'refunds-sender', allReleaseLines: true }])
  assert.equal(store.passes, 1, 'one pass serves for its four minutes')
})

test('Looking for a text: capitals and quotes make no difference, and a line comes once', async t => {
  const { read } = await scene(t), found = async (text: string) => (await read(`?environment=staging&text=${encodeURIComponent(text)}`)).body.lines.map((one: any) => one.text)
  assert.deepEqual(await found('ERROR'), ['an error, trying again'])
  assert.deepEqual(await found('"level":"info"'), ['{"level":"info","event":"calls ledger"}'])
  assert.deepEqual(await found('trying'), ['an error, trying again'])
})

test('A question that makes no sense is refused in a sentence, and a silent store is not the fault of who asks', async t => {
  const { read, store } = await scene(t), no = async (path: string) => { const { status, body } = await read(path); return [status, body.message] }
  assert.deepEqual(await no(''), [404, 'refunds does not run in production yet.'])
  assert.deepEqual(await no('?environment=staging&component=db'), [404, 'refunds has no component called db. It has api, sender.'])
  assert.deepEqual(await no('?environment=staging&since=yesterday'), [404, 'since is a time that has passed, or how long ago, such as 15m.'])
  assert.deepEqual(await no('?environment=nowhere'), [404, 'There is no environment called nowhere. We have development, staging, production.'])
  store.mood = 'no'
  assert.deepEqual(await no('?environment=staging'), [503, "OpenRiti's store of lines says 403. It is not you."])
  store.mood = 'off'
  assert.deepEqual(await no('?environment=staging'), [503, "OpenRiti's store of lines does not answer. It is not you."])
})

test('A secret, an account or a person in a line: nobody sees them, and asking for them finds nothing', async t => {
  const key = `sk_test_${randomBytes(12).toString('hex')}`, pass = `eyJ${randomBytes(9).toString('hex')}.${randomBytes(9).toString('hex')}.x`
  for (const [line, seen] of [
    [`calling the bank with ${key}`, 'calling the bank with (hidden)'], [`authorization: Bearer ${pass}`, 'authorization: (hidden) (hidden)'], ['DB_PASSWORD=hunter22 set', 'DB_PASSWORD=(hidden) set'], ['postgres://app:hunter22@db:5432/app', 'postgres://(hidden)@db:5432/app'],
    ['paid with 4242 4242 4242 4242 today', 'paid with (hidden) today'], ['order 1234567890123456 is ready', 'order 1234567890123456 is ready'], ['to GB82 WEST 1234 5698 7654 32 now', 'to (hidden) now'], ['asked by jane.doe@example.com', 'asked by (hidden)'], ['refund for Mrs Jane Doe sent', 'refund for Mrs (hidden) sent'],
    ['{"event":"refund","customer":{"name":"Jane Doe","since":2019},"account":"12345678","cardNumber":4242424242424242,"amount":12.5,"note":"ask jane.doe@example.com"}', '{"event":"refund","customer":{"name":"(hidden)","since":2019},"account":"(hidden)","cardNumber":"(hidden)","amount":12.5,"note":"ask (hidden)"}'],
    ['calls ledger: refused, the file does not say so', 'calls ledger: refused, the file does not say so'],
  ] as const) assert.equal(shown(line), seen)
  const { store, read } = await scene(t)
  store.lines.push({ minutes: 1, component: 'refunds-api', pod: 'refunds-api-57d794c56-9r8cn', log: 'refund for Mrs Jane Doe sent' })
  assert.deepEqual((await read('?environment=staging&text=Jane')).body.lines, [])
})

test('A trace, a number of ours and the day of a file stay, whatever digits they are made of', () => {
  const sign = 'abcdefghijklmnopqrstuvwxyz0123456789', some = (length: number) => Array.from({ length }, () => sign[randomInt(sign.length)]).join('')
  // Every ninth trace lost its middle: sixteen digits in a row, a letter e among them, looked like a card or a phone.
  for (let i = 0; i < 4000; i++) {
    const line = JSON.stringify({ event: 'call', caller: 'merchant-app', trace: randomBytes(16).toString('hex'), span: randomBytes(8).toString('hex'), refund: `ref_${some(16)}`, key: `pay_${some(16)}:refund` })
    assert.equal(shown(line), line)
  }
  for (const line of ['{"event":"message done","topic":"refund-asked","key":"ref_coldcoffee000001"}', '{"event":"the bank and the ledger know this file","key":"2026-12-25.json"}']) assert.equal(shown(line), line)
  // The name alone opens nothing, and neither does the form where a secret may stand.
  for (const [line, seen] of [
    ['{"key":"sk_9fA2"}', '{"key":"(hidden)"}'], ['{"key":"Jane Doe"}', '{"key":"(hidden)"}'], ['{"trace":"jane.doe@example.com"}', '{"trace":"(hidden)"}'], ['{"trace":"4242424242424242"}', '{"trace":"(hidden)"}'],
    ['{"token":"ref_coldcoffee000001"}', '{"token":"(hidden)"}'], ['{"password":"pay_coldcoffee000001"}', '{"password":"(hidden)"}'], ['{"account":"12345678"}', '{"account":"(hidden)"}'],
  ] as const) assert.equal(shown(line), seen)
})

test('A database repeats the row that it refused: the columns stay, and what stood in them goes', () => {
  const record = (more: object) => shown(JSON.stringify({ level: 'info', logger: 'postgres', msg: 'record', record: { error_severity: 'ERROR', ...more } }))
  const lines = [
    record({ message: 'duplicate key value violates unique constraint "payee_name"', detail: 'Key (name, city)=(Jane Doe, Leeds (West)) already exists.', query: "insert into payee (name, city, number) values ('Jane O''Doe', 'Leeds', 31926819)" }),
    record({ message: 'null value in column "bank" violates not-null constraint', detail: 'Failing row contains (7, Jane Doe, Leeds, null).' }),
    record({ message: 'invalid input syntax for type integer: "Jane Doe"', context: 'COPY payee, line 2, column city: "Leeds"', detail: "Parameters: $1 = 'Jane Doe', $2 = 'Leeds'" }),
    shown("PostgresError: duplicate key value, Key (name)=(Jane Doe) already exists. Query: update payee set city = 'Leeds' where name = 'Jane Doe'"),
  ]
  for (const line of lines) assert.doesNotMatch(line, /Jane|Doe|Leeds|West|31926819/, line)
  assert.match(lines[0]!, /Key \(name, city\)=\(hidden\) already exists.*insert into payee \(name, city, number\) values/)
  assert.equal(shown('refund 7 sent, 1 try, order 1234567'), 'refund 7 sent, 1 try, order 1234567', 'a line without a row stays as it is')
})

test('The lines of the database say db, not the name of the app, and come only to whoever asks for them', async t => {
  const { store, read } = await scene(t, 'resources:\n  db: {type: database, purpose: Refunds and their state}\n'), lines = async (more = '') => (await read(`?environment=staging${more}`)).body.lines.map((one: any) => [one.component, one.copy, one.text])
  store.lines = [{ minutes: 2, component: 'refunds-api', pod: 'refunds-api-57d794c56-9r8cn', log: 'ready' }, { minutes: 1, component: undefined as any, pod: 'refunds-db-1', log: 'checkpoint starting: time' }]
  assert.deepEqual(await lines(), [['api', '9r8cn', 'ready']])
  assert.deepEqual(await lines('&component=db'), [['db', '1', 'checkpoint starting: time']])
})

test('What an app writes is text, never an order to a terminal', () => {
  assert.equal(asText(`${esc}[31mred${esc}[0m ${esc}]0;a new title\u0007and ${esc}]8;;http://evil.example${esc}\\a link${esc}]8;;${esc}\\ \u009b2Jgone\u0008\u0000`), 'red and a link gone')
  assert.equal(asText('one\r\ntwo\u2028three\tfour'), 'one two three four')
  assert.equal(asText('safe\u202egnp.exe'), 'safegnp.exe')
  assert.equal(shown(JSON.stringify({ event: `${esc}[2Jgone` })), '{"event":"gone"}')
  assert.match(shown('x'.repeat(5000)), /^x{2000} \.\.\. \(3000 letters more\)$/)
})

test('Since when: fifteen minutes, a day, or a time', () => {
  const now = Date.parse('2026-12-25T10:00:00Z')
  assert.deepEqual([sinceWhen(undefined, now), sinceWhen('15m', now), sinceWhen('1d', now), sinceWhen('2026-12-25T09:30:00Z', now)], [now - HOUR, now - HOUR / 4, now - 24 * HOUR, now - HOUR / 2])
  assert.throws(() => sinceWhen('2027-01-01', now), /since is a time that has passed/)
})
