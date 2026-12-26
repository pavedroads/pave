import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import postgres from 'postgres'
import { parse } from 'yaml'
import { TIMED, alarm, dueBetween, fineAgain, lastDue, turnClock, working } from '../clock.ts'
import { untar } from '../org.ts'
import { nightly } from '../program.ts'
import { Bucket, compare, pastTheCopy, sendOutside } from '../outside.ts'
import { standInStore } from './store.ts'
import { world } from './world.ts'

const at = (text: string) => Date.parse(text)
async function scene(t: TestContext, now: string) {
  t.mock.timers.enable({ apis: ['Date'], now: at(now) })      // before all else: a clock that jumps back in the middle of a test stops what waits for a later hour
  const w = await world(t)
  w.github.addRepo('platform-agents'); w.github.addRepo('platform-clusters')
  const { pave } = w.pave(), hourly = TIMED.filter(one => one.repository === 'company-org'), events = (repository: string) => w.github.repo(repository).events.map(event => event.type)
  return { w, pave, hourly, events, go: (time: string) => t.mock.timers.setTime(at(time)) }
}

test('The hourly check in company-org runs before 14:01, and its run says that Pave started it', async t => {
  const { w, pave, hourly, events, go } = await scene(t, '2026-12-28T13:59:30Z')
  await turnClock(pave, [], hourly)
  go('2026-12-28T14:00:20Z')
  assert.deepEqual(await turnClock(pave, [], hourly), ['people', 'settings'])
  assert.deepEqual(await turnClock(pave, [], hourly), [], 'once, not each minute')
  assert.deepEqual(events('company-org'), ['people', 'settings', 'people', 'settings'])
  assert.deepEqual(w.github.repo('company-org').events.at(-1)!.payload, { startedBy: 'pave', due: '2026-12-28T14:00:00.000Z' })
})

test('A night without Pave: each missed run once', async t => {
  const { pave, events, go } = await scene(t, '2026-12-27T21:59:00Z')
  await turnClock(pave)
  const before = events('company-org').length
  go('2026-12-28T06:00:10Z')
  assert.deepEqual((await turnClock(pave)).sort(), ['does anybody look from outside', 'people', 'porthos', 'settings', 'tests of agents'])
  assert.equal(events('company-org').length, before + 2)
})

test("Pave was down at 14:00, and GitHub's timer began at 14:37: Pave starts the next one at 15:00", async t => {
  const { w, pave, hourly, events, go } = await scene(t, '2026-12-28T13:00:10Z')
  await turnClock(pave, [], hourly)
  go('2026-12-28T14:37:00Z')
  for (const file of ['people', 'settings']) w.github.run('company-org', { path: `.github/workflows/${file}.yml`, event: 'schedule' })
  go('2026-12-28T14:50:00Z')
  assert.deepEqual(await turnClock(pave, [], hourly), [])
  go('2026-12-28T15:00:05Z')
  assert.deepEqual(await turnClock(pave, [], hourly), ['people', 'settings'])
  assert.equal(events('company-org').length, 4)
})

test('Porthos hangs: at nine there is one message with a link, not one for each hour', async t => {
  const { w, pave, go } = await scene(t, '2026-12-28T05:00:10Z'), look = TIMED.filter(one => one.name === 'porthos'), said = () => w.github.repo('platform-clusters').issues
  await turnClock(pave, [], look)
  w.github.run('security-scanning', { path: '.github/workflows/look.yml', event: 'repository_dispatch', status: 'in_progress', conclusion: null })
  for (const time of ['06:30', '07:30', '08:00', '08:30']) { go(`2026-12-28T${time}:00Z`); await turnClock(pave, [], look); await Promise.all(pave.steps.busy.values()) }
  assert.equal(said().length, 0, 'nobody is woken')
  for (const time of ['09:06', '10:06', '11:06']) { go(`2026-12-28T${time}:00Z`); await turnClock(pave, [], look); await pave.steps.look(); await Promise.all(pave.steps.busy.values()) }
  assert.equal(said().length, 1)
  assert.match(said()[0]!.body, /actions\/runs\/\d+[^]*Run record: INC-1/)
  said()[0]!.state = 'closed'
  go('2026-12-28T11:12:00Z')
  await pave.steps.look(); await Promise.all(pave.steps.busy.values())
  assert.equal((await pave.records.row('INC-1'))!.state, 'done')
})

test('Pave starts a run, and GitHub makes none: ten minutes later it rings once, and it is over as soon as one begins', async t => {
  const { w, pave, go } = await scene(t, '2026-12-28T09:00:10Z'), settings = TIMED.filter(one => one.name === 'settings'), issues = () => w.github.repo('platform-clusters').issues
  const turn = async (time: string) => { go(`2026-12-28T${time}:00Z`); await turnClock(pave, [], settings); await pave.steps.look(); await Promise.all(pave.steps.busy.values()) }, run = (event: string) => w.github.run('company-org', { path: '.github/workflows/settings.yml', event })
  await turn('09:01'); run('pull_request'); await turn('09:09')
  assert.equal(issues().length, 0, 'it has its ten minutes')
  for (const time of ['09:12', '09:40', '10:01', '10:15', '13:30']) await turn(time)
  assert.deepEqual(issues().map(one => [one.title, one.state]), [['The run settings of company-org did not begin', 'open']], 'once, and a run of a pull request is not this one')
  assert.match(issues()[0]!.body, /Platform has to look\.[^]*actions\/workflows\/settings\.yml/)
  run('repository_dispatch'); await turn('13:31')
  assert.deepEqual([issues()[0]!.state, (await pave.records.row('INC-1'))!.state], ['closed', 'done'])
})

test('A timed run with a wrong word in it rings too, and does not only stay away', async t => {
  const { w, pave, go } = await scene(t, '2026-12-28T09:00:10Z'), lost = [{ ...TIMED[1]!, name: 'lost', repository: 'not-there' }], said: any[] = []
  Object.assign(pave, { log: (line: object) => said.push(line) })
  await turnClock(pave, [], lost)
  assert.equal(await pave.records.row('INC-1'), undefined)
  go('2026-12-28T09:12:00Z')
  await turnClock(pave, [], lost); await Promise.all(pave.steps.busy.values())
  assert.deepEqual(w.github.repo('platform-clusters').issues.map(one => one.title), ['The run lost of not-there did not begin'])
  assert.ok(said.filter(line => line.timed === 'lost' && /422/.test(line.text)).length >= 2, 'the log says why each time')
})

test("GitHub's own timer started nothing of ours in its first night. So Pave starts every run that has a time, and a new one is found here", async t => {
  /** These may stay away: what they look at is looked at on each pull request too, and the daily `site` looks at every live page. */
  const may = ['company-handbook/ci.yml', '.github/ci.yml'], packed = (name: string) => fetch(`https://codeload.github.com/pavedroads/${name}/tar.gz/refs/heads/main`).then(async answer => (answer.ok ? untar(Buffer.from(await answer.arrayBuffer())) : undefined), () => undefined)
  const org = await packed('company-org')
  if (!org) return t.skip('GitHub does not answer')
  const ours = Object.entries(parse(org.get('repositories.yaml')!) as Record<string, any>).filter(([name, line]) => !name.startsWith('team-') && !line.retired && !line.visibility).map(([name]) => name), missing: string[] = []
  await Promise.all(ours.map(async name => {
    for (const [path, text] of await packed(name) ?? []) {
      const file = /^\.github\/workflows\/([^/]+\.ya?ml)$/.exec(path)?.[1]
      if (file && parse(text)?.on?.schedule && !may.includes(`${name}/${file}`) && !TIMED.some(one => one.repository === name && one.workflow === file)) missing.push(`${name}/${file}`)
    }
  }))
  assert.deepEqual(missing, [], 'it needs a line in TIMED, and `repository_dispatch` in its file')
})

test('All is well again in the very moment in which an alarm opens its issue: that issue closes too', async t => {
  const w = await world(t), { pave } = w.pave(), { records } = pave
  w.github.addRepo('platform-clusters')
  const write = records.together.bind(records), written = Promise.withResolvers<void>(), issues = () => w.github.repo('platform-clusters').issues
  records.together = async (...given) => { await written.promise; return write(...given) }           // GitHub has the issue, and we have not written down its number yet
  const record = await alarm(pave, 'The disk is full', 'platform', { soon: true })
  await w.until('the issue is there', () => issues().length)
  const over = fineAgain(pave, 'The disk is full')
  setTimeout(written.resolve, 200)
  await over
  assert.deepEqual([issues().map(one => one.state), (await records.row(record))!.state], [['closed'], 'done'])
})

test('The answer with the number of the issue is lost, and all is well again before the next try: that issue closes too', async t => {
  const w = await world(t), { pave } = w.pave(), issues = () => w.github.repo('platform-clusters').issues
  w.github.addRepo('platform-clusters')
  w.github.loses = { method: 'POST', path: /platform-clusters\/issues$/ }
  const record = await alarm(pave, 'The disk is full', 'platform', { soon: true })
  await pave.steps.busy.get(record)
  assert.deepEqual(issues().map(one => one.state), ['open'], 'GitHub has it, and we do not know its number')
  await fineAgain(pave, 'The disk is full')
  assert.deepEqual([issues().map(one => one.state), (await pave.records.row(record))!.state], [['closed'], 'done'])
})

test('GitHub refuses each question about the alarm: its end holds up nobody', async t => {
  const w = await world(t), { pave } = w.pave()                                                     // there is no repository for alarms here
  const record = await alarm(pave, 'The disk is full', 'platform', { soon: true })
  await pave.steps.busy.get(record)
  await fineAgain(pave, 'The disk is full')
  assert.equal((await pave.records.row(record))!.state, 'done')
})

test('It was never told to anybody, because nine in the morning has not come: then it ends without an issue', async t => {
  const { w, pave } = await scene(t, '2026-12-28T05:00:00Z')
  const record = await alarm(pave, 'The disk is full', 'platform')
  await pave.steps.busy.get(record)
  await fineAgain(pave, 'The disk is full')
  assert.deepEqual([w.github.repo('platform-clusters').issues, (await pave.records.row(record))!.state], [[], 'done'])
})

test('INC-1 waits for the morning, and INC-10 rang at night: at nine INC-1 is told too', async t => {
  const { w, pave, go } = await scene(t, '2026-12-28T05:00:00Z'), told = () => w.github.repo('platform-clusters').issues.map(one => one.title)
  const first = await alarm(pave, 'The disk is nearly full', 'platform')
  for (let n = 2; n <= 10; n++) await alarm(pave, `Number ${n} can not wait`, 'platform', { soon: true })
  await Promise.all(pave.steps.busy.values())
  assert.deepEqual([first, told().length, told().includes('The disk is nearly full')], ['INC-1', 9, false])
  go('2026-12-28T09:06:00Z'); await pave.steps.look(); await Promise.all(pave.steps.busy.values())
  assert.ok(told().includes('The disk is nearly full'), 'the number 10 begins like the number 1')
})

test('London time, in winter and in summer', () => {
  const daily = { ...TIMED[2]! }, iso = (time: string) => new Date(lastDue(daily, at(time))).toISOString()
  assert.deepEqual([iso('2026-12-28T04:59:00Z'), iso('2026-12-28T05:00:00Z'), iso('2026-07-01T03:59:00Z'), iso('2026-07-01T04:00:00Z')], ['2026-12-27T05:00:00.000Z', '2026-12-28T05:00:00.000Z', '2026-06-30T04:00:00.000Z', '2026-07-01T04:00:00.000Z'])
  assert.equal(new Date(lastDue(TIMED[3]!, at('2026-12-30T12:00:00Z'))).toISOString(), '2026-12-28T04:00:00.000Z', 'the last Monday')
  const due = (schedule: string, from: string, to: string) => { const found = dueBetween(schedule, at(from), at(to)); return found && new Date(found).toISOString().slice(0, 16) }
  assert.equal(due('30 2 * * 1-5', '2026-12-25T02:10:00Z', '2026-12-25T09:00:00Z'), '2026-12-25T02:30')
  assert.equal(due('30 2 * * 1-5', '2026-12-26T02:10:00Z', '2026-12-27T09:00:00Z'), undefined, 'nothing on a weekend')
  assert.equal(due('*/15 9-17 * * *', '2026-07-01T07:00:00Z', '2026-07-01T08:20:00Z'), '2026-07-01T08:15', 'summer time')
  assert.equal(due('0 6 1 * *', '2026-12-02T00:00:00Z', '2026-12-31T00:00:00Z'), undefined)
  assert.equal(due('0 6 1,15 * *', '2026-12-02T00:00:00Z', '2026-12-31T00:00:00Z'), '2026-12-15T06:00')
  assert.equal(due('by hand', '2026-12-02T00:00:00Z', '2026-12-31T00:00:00Z'), undefined)
  assert.deepEqual([working(at('2026-12-28T09:00:00Z')), working(at('2026-12-26T10:00:00Z')), working(at('2026-07-01T08:30:00Z'))], [true, false, true])
})

test('Somebody deletes a record, or changes a line: that night Security hears, and the copy still has it', async t => {
  const { w, pave } = await scene(t, '2026-12-28T02:00:10Z'), store = await standInStore(t), bucket = new Bucket(store.settings), ask = (key: string) => pave.records.begin({ ask: 'practice', person: 'leila-haddad', what: { key }, caller: 'test', key, steps: [] })
  const [one, two, three] = [(await ask('one')).record, (await ask('two')).record, (await ask('three')).record]
  await pave.records.say(one, 'sofia-marques', 'agreed', { note: 'rehearsal' })
  assert.equal(await sendOutside(pave, bucket), 4)
  assert.equal(await sendOutside(pave, bucket), 0, 'only what is new')
  assert.deepEqual([...store.objects.keys()].sort(), [`${one}/000001.json`, `${one}/000002.json`, `${two}/000001.json`, `${three}/000001.json`])
  assert.deepEqual(await compare(pave, bucket), [])
  await assert.rejects(new Bucket({ ...store.settings, secret: 'another' }).add('x', '{}'), /says 403/)
  await bucket.add(`${one}/000001.json`, '{"changed": true}')
  assert.doesNotMatch(store.objects.get(`${one}/000001.json`)!, /changed/, 'the copy takes additions only')

  const admin = postgres(w.parts.database.replace('app@', 'postgres@'), { max: 1 })                 // somebody with every right on the database
  await admin`alter table entries disable trigger all`
  await admin`delete from entries where record = ${two}`
  await admin`update entries set who = 'daniel-okafor' where record = ${one} and n = 2`
  await admin.end()
  assert.deepEqual((await compare(pave, bucket)).sort(), [`${one}, line 2: ours and the copy outside differ`, `${two} is missing. The copy outside still has it`])
  await nightly(pave, bucket)
  await Promise.all(pave.steps.busy.values())
  assert.match(w.github.repo('platform-clusters').issues[0]!.body, new RegExp(`Security has to look[^]*${two} is missing`))
  store.over(`${one}/000001.json`, store.objects.get(`${one}/000001.json`)!)
  assert.ok((await compare(pave, bucket)).includes(`${one}, line 1: somebody wrote over the copy outside. The first text is still there, below the new one`), 'also when the new text is the same: ours may have been changed first')
  store.objects.delete(`${three}/000001.json`)
  assert.ok((await compare(pave, bucket)).includes(`${three}, line 1: the copy outside does not have it any more`), 'and the other way round')
})

test('The database was lost and is back a few minutes younger than the copy outside: no number is given a second time', async t => {
  const { w, pave } = await scene(t, '2026-12-28T14:00:00Z'), store = await standInStore(t), bucket = new Bucket(store.settings), ask = async (key: string) => (await pave.records.begin({ ask: 'practice', person: 'leila-haddad', what: { key }, caller: 'test', key, steps: [] })).record
  await pastTheCopy(pave, bucket)
  assert.equal(await ask('one'), 'R-1001', 'an empty copy changes nothing')
  await sendOutside(pave, bucket)
  for (const name of ['R-1007/000001.json', 'R-1007/000002.json', 'INC-12/000001.json', 'boards/2026-12-28.json']) store.objects.set(name, '{}')      // written in the minutes that are lost
  await pastTheCopy(pave, bucket); await pastTheCopy(pave, bucket)
  assert.deepEqual([await ask('two'), await ask('three')], ['R-1008', 'R-1009'])
  store.objects.set('R-1020/000001.json', '{}')
  w.parts.outside = store.settings
  const program = await w.start(), said = await w.call(program, 'leila-haddad', 'POST', '/v1/apps', { name: 'fees', team: 'checkout', type: 'api', purpose: 'Works out fees', tier: 'low', data: 'internal' })
  assert.equal(said.body.record, 'R-1021', 'Pave looks at the copy before it answers the first ask')
})
