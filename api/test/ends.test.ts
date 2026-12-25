import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { BEFORE, tellEnds } from '../ends.ts'
import { world } from './world.ts'

const IMAGE = (name: string, use: string, ends: string) => `apiVersion: pavedroads.dev/v1\nkind: Image\nname: ${name}\nowner: platform\nuse: ${use}\nends: ${ends}\n`
const at = (day: string) => Date.parse(`${day}T08:00:00Z`)
async function scene(t: TestContext, day: string) {
  const w = await world(t), { github } = w
  t.mock.timers.enable({ apis: ['Date'], now: at(day) })
  github.commit('org', { 'repositories.yaml': `${github.file('org', 'repositories.yaml')}images: platform\nagents: platform\n` })
  github.addRepo('images', { 'java-25.yaml': IMAGE('java-25', 'base', '2027-09'), 'node-26.yaml': IMAGE('node-26', 'base', '2028-04'), 'nats.yaml': IMAGE('nats', 'server', '2027-09'), 'tests.yaml': 'nothing: {to: do, with: us' })
  github.addRepo('agents')
  for (const [app, base] of [['payments', 'java-25'], ['payouts', 'node-26']] as const) github.addRepo(app, { 'app.yaml': `apiVersion: pavedroads.dev/v1\nkind: App\nname: ${app}\nowner: checkout\npurpose: x\ntier: standard\ndata: internal\ncomponents:\n  api: {type: api}\n`, Dockerfile: `FROM ghcr.io/pavedroads/images/${base}:2026.12.25@sha256:${'1'.repeat(64)}\nCOPY build /app\n` })
  const { pave } = w.pave(), all = () => [...github.repos.values()].flatMap(repo => repo.issues.map(issue => [repo.name, issue.title] as [string, string]))
  return { w, github, pave, all, look: async (day: string) => { t.mock.timers.setTime(at(day)); await tellEnds(pave); await Promise.all(pave.steps.busy.values()) } }
}

test('The end of java-25 is 90 days away: Platform has a card, and Checkout hears that nothing new ships on it after it ends', async t => {
  const { github, all, look } = await scene(t, '2027-07-01')
  await look('2027-07-01')
  assert.deepEqual(all(), [], '91 days before nobody hears anything')
  await look('2027-07-02')
  assert.deepEqual(all().sort(), [['images', 'java-25 ends on 30 September 2027'], ['images', 'nats ends on 30 September 2027'], ['payments', 'java-25 ends on 30 September 2027']], 'payouts stands on node-26')
  assert.match(github.repo('payments').issues[0]!.body, /After that day nothing new ships on it/)
  for (const day of ['2027-07-03', '2027-09-30', '2027-10-05']) await look(day)
  assert.equal(all().length, 3, 'once, and not again each day')
})

test('An exception ends in seven days, a partner in sixty: the team of the app hears it once, and a new day is a new card', async t => {
  const { github, pave, all, look } = await scene(t, '2026-12-28'), file = (ends: string) => ({ 'exceptions/sec-04-payouts.yaml': `rule: SEC-04\napp: payouts\nreason: The new library breaks our file\nprotects: Nobody can call the job\nends: ${ends}\nrecord: R-1040\n` })
  github.commit('guardrails', file('2027-01-20'))
  await look('2027-01-12')
  assert.deepEqual(all(), [])
  await look('2027-01-13'); await look('2027-01-14')
  assert.deepEqual(all(), [['org', 'The visit of an-auditor ends on 20 January 2027'], ['payouts', 'The exception from SEC-04 ends on 20 January 2027']])
  assert.doesNotMatch(JSON.stringify(github.repo('payouts').issues), /library|Nobody can call/, 'the page is public: no reason, and not what protects us')
  assert.equal((await pave.records.sql<any[]>`select team from records where reason like 'The exception%'`)[0].team, 'settlement')
  github.commit('guardrails', file('2027-02-10'))
  await look('2027-01-15'); await look('2027-02-03')
  assert.deepEqual(all().filter(([where]) => where === 'payouts').map(([, title]) => title), ['The exception from SEC-04 ends on 20 January 2027', 'The exception from SEC-04 ends on 10 February 2027'])
  await look('2027-10-24')
  assert.equal(all().some(([, title]) => /partner/.test(title)), false)
  await look('2027-10-25')
  assert.deepEqual(all().filter(([, title]) => /partner/.test(title)), [['payments', 'The way from payments to partner/card-processor ends on 24 December 2027']])
  assert.deepEqual(BEFORE, { base: 90, partner: 60, exception: 7, guest: 7 })
})

test('Owen forgot a practice app: after seven quiet days his team is asked, once, and a change begins the days anew', async t => {
  const { github, pave, all, look } = await scene(t, '2026-12-28'), changed = (day: string) => pave.records.sql`insert into records (record, ask, app, team, person, asked_at) values (${`R-9${day.slice(8)}`}, 'image', 'practice-owen', 'checkout', 'owen-price', ${new Date(at(day))})`
  github.commit('org', { 'repositories.yaml': `${github.file('org', 'repositories.yaml')}practice-owen: checkout\n` })
  github.addRepo('practice-owen')
  await changed('2026-12-28')
  await look('2027-01-03')
  assert.deepEqual(all(), [])
  await look('2027-01-04'); await look('2027-01-05')
  assert.deepEqual(all(), [['practice-owen', 'Does anybody still need practice-owen?']])
  await changed('2027-01-06'); await look('2027-01-12')
  assert.equal(all().filter(([where]) => where === 'practice-owen').length, 1)
  await look('2027-01-13')
  assert.equal(all().filter(([where]) => where === 'practice-owen').length, 2)
})
