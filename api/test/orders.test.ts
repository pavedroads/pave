import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import { cellOf, cellText, readApp } from '../cell.ts'
import { dueBetween } from '../clock.ts'
import { VERSIONS } from './company.ts'
import { world, type World } from './world.ts'

const PAYOUTS = 'apiVersion: pavedroads.dev/v1\nkind: App\nname: payouts\nowner: settlement\npurpose: Pays businesses out\ntier: critical\ndata: confidential\ncomponents:\n  api:\n    type: api\n  payout-file:\n    type: job\n    schedule: "30 2 * * 1-5"\n'
/** payouts runs in production, with a job that sends the file to the bank. */
async function scene(t: TestContext) {
  const w = await world(t), cell = cellOf({ app: readApp(PAYOUTS), environment: 'production', version: 'v1.4.0', image: `sha256:${'4'.repeat(64)}`, record: 'R-900', versions: parse(VERSIONS)['v1.3.0'] })
  w.github.addRepo('product-api-payouts', { 'app.yaml': PAYOUTS })
  w.github.commit('platform-deployments', { 'apps/payouts/production.yaml': cellText(cell) })
  w.deploy(); w.kube.healthy('payouts', 'production', 60)
  const program = await w.start(), hear = () => { const ask = w.kube.order('payouts', 'production'); if (ask) w.kube.state('payouts', 'production', state => ({ asked: ask.id, paused: ask.do === 'pause' ? [...new Set([...state.paused, ask.part ?? '*'])] : ask.do === 'resume' ? state.paused.filter(part => ask.part && part !== ask.part) : state.paused })) }, obey = () => { w.approve(); hear() }
  return { w, program, hear, obey, ended: (record: string) => w.until(`${record} ends`, async () => (await program.pave.records.row(record))!.state === 'done', obey) }
}
const file = (w: World) => parse(w.github.file('platform-deployments', 'apps/payouts/production.yaml')!)

test('The bank asks to wait: Chloe stops one job at once, and it stays stopped in Git', async t => {
  const { w, program, ended } = await scene(t), said = await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/payouts/pause', { component: 'payout-file', reason: 'The bank asks us to wait' })
  assert.equal(said.status, 202, JSON.stringify(said.body))
  assert.deepEqual(w.kube.order('payouts', 'production'), { id: `${said.body.record}-1`, do: 'pause', by: 'chloe-dubois', part: 'payout-file' }, 'the order is there before the answer')
  await ended(said.body.record)
  assert.equal(file(w).components['payout-file'].paused, said.body.record)
  assert.equal(file(w).components.api.paused, undefined)
  const read = (await w.call(program, 'marta-nowak', 'GET', `/v1/records/${said.body.record}`)).body
  assert.equal(read.reason, 'The bank asks us to wait')
  assert.equal((await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/payouts/pause', { component: 'payout-file', reason: 'Again' })).status, 409)

  const on = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/payouts/resume', { component: 'payout-file' })
  assert.equal(on.status, 202, JSON.stringify(on.body))
  await ended(on.body.record)
  assert.equal(file(w).components['payout-file'].paused, undefined)
})

test('The bank asked to wait, and now Chloe types start for the whole app: they read that the word is resume, and it works', async t => {
  const { w, program, ended } = await scene(t), start = async (body: object = {}) => { const { status, body: { message, fix } } = await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/payouts/start', body); return [status, message, fix] }
  const running = await start()
  assert.deepEqual([running[0], running[2]], [400, undefined])
  assert.match(running[1], /^component is missing/, 'nobody stopped it, so start is about a job')
  await ended((await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/payouts/pause', { reason: 'The bank asks us to wait' })).body.record)
  assert.deepEqual(await start(), [400, 'payouts is stopped, and the word that lets it go on is resume. With start one job runs by hand.', 'pave app resume payouts'])
  assert.match((await start({ environment: 'staging' }))[1], /^component is missing/, 'it was stopped in production, and not there')
  assert.match((await start({ reason: 'password: hunter2hunter2' }))[1], /^This looks like a password/, 'what must not be written down comes first')
  assert.deepEqual(await start(null as any), await start(), 'null is JSON as well')
  const on = await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/payouts/resume', {})
  assert.equal(on.status, 202, JSON.stringify(on.body))
  await ended(on.body.record)
  assert.equal(file(w).paused, undefined)
})

test('Stopped, and let go on before the line came into Git: the last word counts, and nothing stops it once more', async t => {
  const { w, program, hear, ended } = await scene(t), paused = () => file(w).components['payout-file'].paused, ask = async (who: string, what: 'pause' | 'resume', more = {}) => {
    const { status, body } = await w.call(program, who, 'POST', `/v1/apps/payouts/${what}`, { component: 'payout-file', ...more })
    assert.equal(status, 202, JSON.stringify(body))
    // The release controller does it at once. Nobody lets the line for Git through yet, as in an hour in which GitHub does not answer.
    await w.until(`${what} is done`, async () => (await program.pave.records.entries(body.record)).some(entry => entry.what === 'done'), hear)
    return body.record as string
  }
  const stop = await ask('chloe-dubois', 'pause', { reason: 'The bank asks us to wait' }), on = await ask('ravi-shah', 'resume')
  await ended(on); await ended(stop)
  assert.equal(paused(), undefined, 'it goes on')
  const [first, second, last] = [await ask('chloe-dubois', 'pause', { reason: 'The bank asks us to wait' }), await ask('ravi-shah', 'resume'), await ask('chloe-dubois', 'pause', { reason: 'They ask once more' })]
  for (const record of [last, second, first]) await ended(record)
  assert.equal(paused(), last, 'it stays stopped')
})

test('What Security stopped, only Security starts again', async t => {
  const { w, program, ended } = await scene(t), said = await w.call(program, 'daniel-okafor', 'POST', '/v1/apps/payouts/stop', { reason: 'Somebody is inside' })
  assert.equal(said.status, 202, JSON.stringify(said.body))
  await ended(said.body.record)
  assert.equal(file(w).paused, said.body.record)
  const no = await w.call(program, 'marta-nowak', 'POST', '/v1/apps/payouts/resume', {})
  assert.deepEqual([no.status, no.body.message], [403, 'Security stopped payouts, and only Security starts it again.'])
  const yes = await w.call(program, 'daniel-okafor', 'POST', '/v1/apps/payouts/resume', {})
  assert.equal(yes.status, 202, JSON.stringify(yes.body))
  await ended(yes.body.record)
  assert.equal(file(w).paused, undefined)
})

test('A job by hand: alone when a stop swallowed its run, with a second person for an extra run in production', async t => {
  const { w, program, ended } = await scene(t), { sql } = program.pave.records, order = async (what: string, body: object, at: number) => {
    const said = await w.call(program, 'ravi-shah', 'POST', `/v1/apps/payouts/${what}`, { component: 'payout-file', ...body })
    await ended(said.body.record)
    await sql`update records set asked_at = ${new Date(at)} where record = ${said.body.record}`.catch(() => {})
    return said
  }
  // It was stopped over one of its times, whatever day this test runs on: 02:30, Monday to Friday, in London.
  const due = dueBetween('30 2 * * 1-5', Date.now() - 7 * 24 * 3600_000, Date.now())!
  await order('pause', { reason: 'The bank asks us to wait' }, due - 1200_000)
  await order('resume', {}, Date.now())
  const missed = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/payouts/start', { component: 'payout-file' })
  assert.deepEqual([w.kube.order('payouts', 'production').do, w.kube.order('payouts', 'production').id], ['run', `${missed.body.record}-1`], JSON.stringify(missed.body))
  // Nobody has to say yes to this one, so nobody is sent to the page for a yes.
  const alone = async (who: string, path: string) => (await w.call(program, who, 'GET', path)).body
  assert.deepEqual([(await alone('ravi-shah', `/v1/records/${missed.body.record}`)).yes, (await alone('marta-nowak', '/v1/waiting')).waits], [undefined, []])
  await ended(missed.body.record)
  const says = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/payouts/start?plan=yes', { component: 'payout-file', missed: true })
  assert.match(says.body.would.at(-1), /needs a yes from Marta or Chloe/, 'saying that it was missed does not make it so')
  const extra = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/payouts/start', { component: 'payout-file' })
  assert.deepEqual([extra.status, extra.body.waitsFor], [202, 'a yes from Marta or Chloe, or from somebody in Checkout'])
  assert.equal(w.kube.order('payouts', 'production').id, `${missed.body.record}-1`, 'nothing starts before the yes')
  const [ask] = (await w.call(program, 'pave-approval', 'GET', '/v1/approval/asks')).body
  assert.deepEqual([ask.record, ask.kind, ask.app, ask.person], [extra.body.record, 'run', 'payouts', 'ravi-shah'])
  await w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record: extra.body.record, answer: 'yes', by: 'marta-nowak' })
  await ended(extra.body.record)
  assert.equal(w.kube.order('payouts', 'production').id, `${extra.body.record}-2`)
})

test('Nobody else stops an app: another team, product, a wrong component, no reason, a secret as the reason, an old second factor', async t => {
  const { w, program } = await scene(t), stop = async (who: string, body: object, more = {}) => { const said = await w.call(program, who, 'POST', '/v1/apps/payouts/pause', body, more); return [said.status, said.body.message] }
  assert.equal((await stop('leila-haddad', { reason: 'too many errors' }))[0], 403)
  assert.equal((await stop('ben-whitfield', { reason: 'too many errors' }))[0], 403)
  assert.deepEqual(await stop('ravi-shah', { component: 'sender', reason: 'too many errors' }), [400, 'payouts has no component called sender. It has api, payout-file.'])
  assert.equal((await stop('ravi-shah', {}))[0], 400)
  assert.deepEqual(await stop('ravi-shah', { reason: 'the card 4111 1111 1111 1111 was charged twice' }), [400, 'This looks like a card number, and a run record is kept for years. Nothing was written. Name the incident instead, such as INC-209.'])
  assert.deepEqual(await stop('ravi-shah', { reason: 'password: hunter2hunter2' }), [400, 'This looks like a password, and a run record is kept for years. Nothing was written. Name the incident instead, such as INC-209.'])
  assert.deepEqual((await stop('ravi-shah', { reason: 'too many errors' }, { minutesAgo: 6 }))[0], 401)
  assert.deepEqual([...await program.pave.records.sql`select * from records`], [])
  assert.equal(w.kube.order('payouts', 'production'), null)
})

test('Pave comes back after a night: its old order never goes over a newer one', async t => {
  const { w, program, ended } = await scene(t), one = await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/payouts/pause', { component: 'payout-file', reason: 'The bank asks us to wait' })
  await ended(one.body.record)
  const two = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/payouts/resume', { component: 'payout-file' })
  await ended(two.body.record)
  // As if Pave had died right after the first order went out, and heard of it only now.
  const again = await program.pave.steps.handlers.order!({ record: one.body.record, row: (await program.pave.records.row(one.body.record))!, n: 1, name: 'order', input: { do: 'pause', environment: 'production', part: 'payout-file' }, tries: 0, results: {}, kept: undefined, say: () => {} })
  assert.deepEqual([again, w.kube.order('payouts', 'production').id], [{ done: { id: `${one.body.record}-1` } }, `${two.body.record}-1`])
})

test('The platform cluster does not answer: nothing is written down, and the answer says so', async t => {
  const { w, program } = await scene(t)
  w.kube.mood = 'off'
  const said = await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/payouts/pause', { reason: 'INC-209' })
  assert.deepEqual([said.status, said.body.message], [503, 'The platform cluster does not answer. It is not you. Nothing is written down yet, so ask again in a minute.'])
  assert.equal((await program.pave.records.sql`select 1 from records where ask = 'pause'`).length, 0, 'whoever stops an app in a hurry has to know that it still runs')
})

test('The emergency key stopped an app: the line comes into Git, and only once', async t => {
  const { w, program, obey } = await scene(t), stops = async () => (await program.pave.records.sql`select record, person, state from records where ask = 'pause'`).map(row => ({ ...row }))
  w.kube.state('payouts', 'production', { paused: ['*'], key: new Date(Date.now()).toISOString() }, 'every part stops (chloe-dubois)')
  await w.until('the line is there', () => file(w).paused !== undefined, () => w.approve())
  await w.until('the record ends', async () => (await stops())[0]!.state === 'done', () => w.approve())
  const [one] = await stops()
  assert.deepEqual([one!.person, file(w).paused], ['chloe-dubois', one!.record])
  // Starting it again is a person's ask, and the old use of the key stops nothing any more.
  const on = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/payouts/resume', {})
  assert.equal(on.status, 202, JSON.stringify(on.body))
  await w.until('it runs again', () => file(w).paused === undefined, obey)
  await new Promise(done => setTimeout(done, 300))
  assert.equal((await stops()).length, 1)
})

test('A secret or one more run needs somebody else of the team, not only an approver', async t => {
  const { w, program } = await scene(t), said = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/payouts/start', { component: 'payout-file', reason: 'The bank lost the file' })
  assert.equal(said.status, 202, JSON.stringify(said.body))
  assert.match(said.body.waitsFor, /^a yes from /)
  const names = [...said.body.waitsFor.matchAll(/[A-Z][a-z]+/g)].map(([name]: string[]) => name)
  assert.ok(names.length > 1 && !names.includes('Ravi'), said.body.waitsFor)
  const others = Object.entries<any>(parse(w.github.file('company-org', 'teams/settlement.yaml')!).members).filter(([name, line]) => name !== 'ravi-shah' && ['engineer', 'approver'].includes(line.role ?? line)).map(([name]) => name)
  for (const who of others) assert.ok((await w.call(program, who, 'GET', '/v1/waiting')).body.waits.some((one: any) => one.record === said.body.record), `${who} sees that it waits`)

  // The one who asked changes their mind: that is no "no" of somebody else.
  assert.equal((await w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record: said.body.record, answer: 'no', by: ['ravi-shah'], reason: 'The bank found it' })).status, 200)
  await w.until('it ended', async () => (await program.pave.records.row(said.body.record))!.state === 'taken-back')
})
