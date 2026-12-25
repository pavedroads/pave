// A look inside a running app, from the command to the last line. Pave is played by the stand-in.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { plain } from '../do/look.ts'
import { platform } from './help.ts'

const record = 'R-1094', typed = 'access request refunds --reason "INC-209, stuck refunds" --wait'
async function look(t: TestContext, { lines = {} as Record<string, string[]>, ends = '' } = {}) {
  const { it, pave } = await platform(t), words: { number: number, word: string, lines?: string[] }[] = [], until = new Date(Date.now() + 3_600_000).toISOString()
  let asked = 0
  const now = () => { const over = words.at(-1)?.word === 'end'; return { record, app: 'refunds', environment: 'production', component: 'api', state: ends ? 'over' : asked < 3 ? 'waits' : over ? 'over' : 'open', ...(ends || asked < 3 ? { waitsFor: 'a yes from Sofia' } : { until }), ...(ends ? { says: ends } : over ? { says: 'The look is over: it was ended' } : {}), words: words.map(one => ({ ...one, lines: lines[one.word] ?? ['fine'] })) } }
  it.person = 'owen-price'
  it.says['POST /v1/access'] = () => ({ status: 202, body: { record, page: `http://approve.pavedroads.localhost:7080/requests/${record}`, waitsFor: 'a yes from Sofia', usually: 'as long as the yes takes' } })
  it.says[`GET /v1/access/${record}`] = () => { asked++; return { status: 200, body: now() } }
  it.says[`POST /v1/access/${record}/words`] = ({ word }) => { words.push({ number: words.length + 1, word }); return { status: 200, body: { record, number: words.length } } }
  it.says[`GET /v1/records/${record}`] = () => ({ status: 200, body: { record, ask: 'access', app: 'refunds', state: ends ? 'refused' : 'open', asked: { person: 'owen-price', at: new Date().toISOString() }, agreed: [{ person: 'sofia-marques', at: new Date().toISOString() }], page: `https://portal.example/records/${record}`, entries: [{ n: 1, at: new Date().toISOString(), who: 'owen-price', what: 'asked', data: {} }, ...(ends ? [{ n: 2, at: new Date().toISOString(), who: 'sofia-marques', what: 'refused', data: { text: ends } }] : [])] } })
  await pave('login')
  return { it, pave, sent: () => words.map(one => one.word) }
}

test('Yuki looks for stuck refunds: she waits for the yes, types words, and ends the look', async t => {
  const { pave, sent, it } = await look(t, { lines: { settings: ['REFUND_WINDOW_DAYS = 120', '\x1b[2J\x1b]0;another title\x07NAME = \u202Edetrever'] } })
  const said = await pave(typed, { input: 'setings\nsettings\ncat /etc/passwd\n\nhelp\nEND\n' })
  assert.equal(said.exit, 0, said.err)
  assert.deepEqual(it.asked.find(one => one.path === '/v1/access')!.body, { app: 'refunds', environment: 'production', minutes: 60, reason: 'INC-209, stuck refunds' })
  assert.match(said.out, /^Accepted\. Run record R-1094\nWaiting for: a yes from Sofia at http:\/\/approve\.pavedroads\.localhost:7080\/requests\/R-1094\nSofia Marques agreed\. Open until \d\d:\d\d\. It ends by itself\.\n/)
  assert.match(said.out, /There is no word setings\. Did you mean settings\?\nlook> settings\nREFUND_WINDOW_DAYS = 120\n\[2J\]0;another titleNAME = detrever\nThere is no word cat \/etc\/passwd\.\n/)
  assert.match(said.out, /The look is over: it was ended\.\nWho asked, who agreed and what was typed: https:\/\/portal\.example\/records\/R-1094$/)
  assert.deepEqual(sent(), ['settings', 'end'], 'nothing else left this computer')
  assert.doesNotMatch(said.out, /[\x1b\x07\u202E]/)
  assert.doesNotMatch(said.out, /password is changed/, 'we promise only what happens')
})

test('Nobody types any more: the look ends too', async t => {
  const { pave, sent } = await look(t), said = await pave(typed, { input: 'health\n' })
  assert.deepEqual([said.exit, sent()], [0, ['health', 'end']])
})

test('Somebody says no, or the approval machine is down', async t => {
  const refused = await look(t, { ends: 'Sofia Marques said no' }), said = await refused.pave(typed, { input: 'settings\n' })
  assert.deepEqual([said.exit, refused.sent()], [6, []]); assert.match(said.err, /Sofia Marques said no/)
  const down = await look(t)
  down.it.says['POST /v1/access'] = () => ({ status: 503, body: { message: 'The approval machine does not answer. Platform is on it. Going back still works: pave release rollback refunds.', page: 'https://pavedroads.dev/no/our-turn/' } })
  const silent = await down.pave(typed)
  assert.deepEqual([silent.exit, silent.err], [9, 'The approval machine does not answer. Platform is on it. Going back still works: pave release rollback refunds.'])
})

test('A script that does not wait gets the number, and two hours are too long', async t => {
  const { pave, sent } = await look(t), said = await pave('access request refunds --reason "INC-209"')
  assert.equal(said.exit, 10); assert.match(said.out, /^Accepted\. Run record R-1094\nWaiting for: a yes from Sofia\n/); assert.deepEqual(sent(), [])
  const long = await pave('access request refunds --reason "INC-209" --minutes 120')
  assert.deepEqual([long.exit, long.err.split('\n')[0]], [3, '--minutes 120: a look lasts 5 to 60 minutes.'])
})

test('A line of a program is plain text', () => { assert.equal(plain('a\x1b[31mb\u200B\u2066c\u009b2Jd\r'), 'a[31mbc2Jd') })
