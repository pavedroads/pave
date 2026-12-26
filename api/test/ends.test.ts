import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { BEFORE, tellEnds } from '../ends.ts'
import { Silent } from '../github.ts'
import { PARTNER_ENDS } from './company.ts'
import { world } from './world.ts'

const IMAGE = (name: string, use: string, ends: string) => `apiVersion: pavedroads.dev/v1\nkind: Image\nname: ${name}\nowner: platform\nuse: ${use}\nends: ${ends}\n`
const at = (day: string) => Date.parse(`${day}T08:00:00Z`)
async function scene(t: TestContext, day: string) {
  t.mock.timers.enable({ apis: ['Date'], now: at(day) })
  const w = await world(t), { github } = w
  // These tests play the days before an end, so the ends of the example company stand still here.
  const processor = 'partners/card-processor.yaml', guest = 'an-auditor: {reason: yearly audit, until: 2027-01-20}\n'
  github.commit('company-org', { 'guests.yaml': guest, 'repositories.yaml': `${github.file('company-org', 'repositories.yaml')}platform-images: platform\nplatform-agents: platform\nteam-platform: platform\n` })
  github.commit('security-guardrails', { [processor]: github.file('security-guardrails', processor)!.replace(PARTNER_ENDS, '2027-12-24') })
  github.addRepo('platform-images', { 'java-25.yaml': IMAGE('java-25', 'base', '2027-09'), 'node-26.yaml': IMAGE('node-26', 'base', '2028-04'), 'nats.yaml': IMAGE('nats', 'server', '2027-09'), 'tests.yaml': 'nothing: {to: do, with: us' })
  github.addRepo('platform-agents'); github.addRepo('team-platform', { 'org/calendar.yaml': '# Nothing yet\n' })
  for (const [app, base] of [['payments', 'java-25'], ['payouts', 'node-26']] as const) github.addRepo(`product-api-${app}`, { 'app.yaml': `apiVersion: pavedroads.dev/v1\nkind: App\nname: ${app}\nowner: checkout\npurpose: x\ntier: standard\ndata: internal\ncomponents:\n  api: {type: api}\n`, Dockerfile: `FROM ghcr.io/pavedroads/images/${base}:2026.12.25@sha256:${'1'.repeat(64)}\nCOPY build /app\n` })
  const { pave } = w.pave(), all = () => [...github.repos.values()].flatMap(repo => repo.issues.map(issue => [repo.name, issue.title] as [string, string]))
  return { w, github, pave, all, look: async (day: string) => { t.mock.timers.setTime(at(day)); await tellEnds(pave); await Promise.all(pave.steps.busy.values()) } }
}

test('The end of java-25 is 90 days away: Platform has a card, and Checkout hears that nothing new ships on it after it ends', async t => {
  const { github, pave, all, look } = await scene(t, '2027-07-01')
  await look('2027-07-01')
  assert.deepEqual(all(), [], '91 days before nobody hears anything')
  await look('2027-07-02')
  assert.deepEqual(all().sort(), [['platform-images', 'java-25 ends on 30 September 2027'], ['platform-images', 'nats ends on 30 September 2027'], ['product-api-payments', 'java-25 ends on 30 September 2027']].sort(), 'payouts stands on node-26')
  assert.match(github.repo('product-api-payments').issues[0]!.body, /After that day nothing new ships on it/)
  assert.deepEqual((await pave.records.sql<{ says: string }[]>`select data->>'says' as says from entries where what = 'card-written' order by 1`).map(one => one.says), ['a card about it stands in platform-images, number 1', 'a card about it stands in platform-images, number 2', 'a card about it stands in product-api-payments, number 1'])
  for (const day of ['2027-07-03', '2027-09-30', '2027-10-05']) await look(day)
  assert.equal(all().length, 3, 'once, and not again each day')
})

test('An exception ends in seven days, a partner in sixty: the team of the app hears it once, and a new day is a new card', async t => {
  const { github, pave, all, look } = await scene(t, '2026-12-28'), file = (ends: string) => ({ 'exceptions/sec-04-payouts.yaml': `rule: SEC-04\napp: payouts\nreason: The new library breaks our file\nprotects: Nobody can call the job\nends: ${ends}\nrecord: R-1040\n` })
  github.commit('security-guardrails', file('2027-01-20'))
  await look('2027-01-12')
  assert.deepEqual(all(), [])
  await look('2027-01-13'); await look('2027-01-14')
  assert.deepEqual(all(), [['company-org', 'The visit of an-auditor ends on 20 January 2027'], ['product-api-payouts', 'The exception from SEC-04 ends on 20 January 2027']])
  assert.doesNotMatch(JSON.stringify(github.repo('product-api-payouts').issues), /library|Nobody can call/, 'the page is public: no reason, and not what protects us')
  assert.equal((await pave.records.sql<any[]>`select team from records where reason like 'The exception%'`)[0].team, 'settlement')
  github.commit('security-guardrails', file('2027-02-10'))
  await look('2027-01-15'); await look('2027-02-03')
  assert.deepEqual(all().filter(([where]) => where === 'product-api-payouts').map(([, title]) => title), ['The exception from SEC-04 ends on 20 January 2027', 'The exception from SEC-04 ends on 10 February 2027'])
  await look('2027-10-24')
  assert.equal(all().some(([, title]) => /partner/.test(title)), false)
  await look('2027-10-25')
  assert.deepEqual(all().filter(([, title]) => /partner/.test(title)), [['product-api-payments', 'The way from payments to partner/card-processor ends on 24 December 2027']])
  assert.deepEqual(BEFORE, { base: 90, partner: 60, calendar: 30, often: 7, exception: 7, guest: 7 })
})

test('Owen forgot a practice app: after seven quiet days the team is asked, once, and a change begins the days anew', async t => {
  const { github, pave, all, look } = await scene(t, '2026-12-28'), changed = (day: string) => pave.records.sql`insert into records (record, ask, app, team, person, asked_at) values (${`R-9${day.slice(8)}`}, 'image', 'practice-owen', 'checkout', 'owen-price', ${new Date(at(day))})`
  github.commit('company-org', { 'repositories.yaml': `${github.file('company-org', 'repositories.yaml')}product-api-practice-owen: checkout\n` })
  github.addRepo('product-api-practice-owen')
  await changed('2026-12-28')
  await look('2027-01-03')
  assert.deepEqual(all(), [])
  await look('2027-01-04'); await look('2027-01-05')
  assert.deepEqual(all(), [['product-api-practice-owen', 'Does anybody still need practice-owen?']])
  await changed('2027-01-06'); await look('2027-01-12')
  assert.equal(all().filter(([where]) => where === 'product-api-practice-owen').length, 1)
  await look('2027-01-13')
  assert.equal(all().filter(([where]) => where === 'product-api-practice-owen').length, 2)
})

const LINE = (name: string, what: string, day: string, more = 'who: platform') => `${name}:\n  what: ${what}\n  day: ${day}\n  ${more}\n  page: domain.md\n  source: the account at the registrar\n`
const calendar = (github: { commit: (repo: string, files: Record<string, string>) => unknown }, ...lines: string[]) => github.commit('team-platform', { 'org/calendar.yaml': `# The next one on top\n\n${lines.join('')}` })

test('The domain ends in 30 days: Platform has one card with the day and the page, a moved day is a new card, and a day that passed is told once', async t => {
  const { github, pave, all, look } = await scene(t, '2028-11-01'), line = (day: string) => LINE('domain', 'pavedroads.dev ends. The owner renews it', day, 'every: 2 years\n  who: platform')
  calendar(github, line('2028-12-24'))
  await look('2028-11-23')
  assert.deepEqual(all(), [], '31 days before nobody hears anything')
  await look('2028-11-24'); await look('2028-11-25'); await look('2028-12-24')
  assert.deepEqual(all(), [['team-platform', 'Due on 24 December 2028: pavedroads.dev ends']], 'once, also on the day itself')
  const { body } = github.repo('team-platform').issues[0]!, about = 'https://github.com/pavedroads/team-platform/blob/main/org'
  for (const part of ['The owner renews it.', 'The day is 24 December 2028. Where it comes from: the account at the registrar', `What to do: ${about}/domain.md`, `write the next day into the line \`domain\` of [the calendar](${about}/calendar.yaml)`]) assert.ok(body.includes(part), `${part}\n\n${body}`)
  assert.equal((await pave.records.sql<any[]>`select team from records where reason like '%pavedroads.dev%'`)[0].team, 'platform')
  await look('2028-12-25'); await look('2028-12-26'); await look('2029-02-01')
  assert.deepEqual(all().map(([, title]) => title), ['Due on 24 December 2028: pavedroads.dev ends', 'Late, it was due on 24 December 2028: pavedroads.dev ends'], 'late is said once, not every day')
  calendar(github, line('2030-12-24'))
  await look('2029-02-02'); await look('2030-11-23')
  assert.equal(all().length, 2)
  await look('2030-11-24')
  assert.equal(all().at(-1)![1], 'Due on 24 December 2030: pavedroads.dev ends')
})

test('What comes back sooner than every two months is told seven days before, and everything else thirty', async t => {
  const { github, all, look } = await scene(t, '2027-01-01'), rounds = ['2 weeks', '1 month', '8 weeks', '2 months', '1 year', 'now and then']
  calendar(github, ...rounds.map((every, i) => LINE(`n${i}`, every, '2027-03-31', `every: ${every}\n  who: security`)), LINE('once', 'once', '2027-03-31', 'who: security'))
  const heard = () => all().map(([where, title]) => `${where} ${title.split(': ')[1]}`).sort()
  await look('2027-02-28')
  assert.deepEqual(heard(), [])
  await look('2027-03-01'); await look('2027-03-23')
  assert.deepEqual(heard(), ['company-org 1 year', 'company-org 2 months', 'company-org now and then', 'company-org once'], 'Security has its cards in company-org. Words that nobody can read are no reason to be late')
  await look('2027-03-24')
  assert.deepEqual(heard(), ['company-org 1 month', 'company-org 1 year', 'company-org 2 months', 'company-org 2 weeks', 'company-org 8 weeks', 'company-org now and then', 'company-org once'])
})

test('A broken line of the calendar is named in the log, and every other one has its card', async t => {
  const said: any[] = [], { github, pave, all, look } = await scene(t, '2027-01-01')
  Object.assign(pave, { log: (line: any) => said.push(line) })
  const broken = ['half:\n  what: Kubernetes: no more mends\n  day: 2027-01-20\n', 'word\n', 'empty:\n', LINE('no-day', 'x', 'soon'), LINE('no-such-day', 'x', '2027-02-30'), LINE('only-a-year', 'x', '2027'), LINE('nobody', 'x', '2027-01-20', 'who: constructor'), LINE('a-list', '[x]', '2027-01-20')]
  calendar(github, LINE('first', 'The first one', '2027-01-20'), ...broken, LINE('last', 'The last one', '2027-01'))
  await look('2027-01-05')
  assert.deepEqual(all().filter(([where]) => where === 'team-platform').map(([, title]) => title), ['Due on 20 January 2027: The first one', 'Due on 31 January 2027: The last one'])
  const named = said.filter(line => line.file === 'team-platform/org/calendar.yaml')
  assert.deepEqual(named.map(line => line.line), ['half:', 'word', 'empty:', 'no-day:', 'no-such-day:', 'only-a-year:', 'nobody:', 'a-list:'])
  assert.match(named[3].text, /needs what, day .* and who/)
  github.commit('team-platform', { 'org/calendar.yaml': null }); await look('2027-01-06')
  assert.match(said.at(-2).text, /not there/)
})

test('`team-platform` is silent: every other end is told, the look comes again, and then the calendar has its card too', async t => {
  const { github, pave, all, look } = await scene(t, '2027-01-01'), main = pave.ours.main.bind(pave.ours), away = async (repository: string, newest?: boolean) => { if (repository === 'team-platform') throw new Silent('GitHub does not answer'); return main(repository, newest) }
  calendar(github, LINE('domain', 'pavedroads.dev ends', '2027-01-30'))
  Object.assign(pave.ours, { main: away })
  await assert.rejects(look('2027-01-13'), Silent, 'the clock does not count this look, and asks again a minute later')
  await Promise.all(pave.steps.busy.values())
  assert.deepEqual(all(), [['company-org', 'The visit of an-auditor ends on 20 January 2027']])
  Object.assign(pave.ours, { main })
  await look('2027-01-13')
  assert.deepEqual(all(), [['company-org', 'The visit of an-auditor ends on 20 January 2027'], ['team-platform', 'Due on 30 January 2027: pavedroads.dev ends']])
})

test('A line goes to another team: it has a card of its own, and nothing after it waits', async t => {
  const { github, all, look } = await scene(t, '2027-01-01')
  calendar(github, LINE('kyverno', 'Kyverno 1.20', '2027-01-20', 'who: platform'))
  await look('2027-01-05')
  calendar(github, LINE('kyverno', 'Kyverno 1.20', '2027-01-20', 'who: security'), LINE('next', 'The next one', '2027-01-21'))
  await look('2027-01-06'); await look('2027-01-07')
  assert.deepEqual(all(), [['company-org', 'Due on 20 January 2027: Kyverno 1.20'], ['team-platform', 'Due on 20 January 2027: Kyverno 1.20'], ['team-platform', 'Due on 21 January 2027: The next one']])
})

test('An app goes to another team while one of its ends is near: its card goes along, and no other end waits for it', async t => {
  const { github, all, look } = await scene(t, '2027-01-13')
  github.commit('security-guardrails', { 'exceptions/sec-04-payouts.yaml': 'rule: SEC-04\napp: payouts\nreason: The new library breaks our file\nprotects: Nobody can call the job\nends: 2027-01-20\nrecord: R-1040\n' })
  calendar(github, LINE('kubernetes-1.35', 'Kubernetes 1.35 gets no more mends', '2027-02-13'))
  await look('2027-01-13')
  const teams = github.file('company-org', 'repositories.yaml')!, moved = teams.replace('product-api-payouts: settlement', 'product-api-payouts: checkout')
  assert.notEqual(moved, teams)
  github.commit('company-org', { 'repositories.yaml': moved })
  await look('2027-01-14')
  assert.deepEqual(all().filter(([where]) => where !== 'company-org').sort(), [['product-api-payouts', 'The exception from SEC-04 ends on 20 January 2027'], ['team-platform', 'Due on 13 February 2027: Kubernetes 1.35 gets no more mends']], 'the card is an issue of the app, so it is told once')
})
