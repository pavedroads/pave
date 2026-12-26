import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { StandIn as Contract } from '@pavedroads/specs/stand-in'
import { platform } from './help.ts'

const file = `name: payouts
owner: settlement
purpose: Pays our merchants each night
tier: standard

components:
  api:
    type: api        # our people start it here
    uses: [db]

# where the money is remembered
resources:
  db:
    type: database
`

test('refunds starts', async t => {
  const { it, pave, folder } = await platform(t)
  it.starter = () => [['app.yaml', 'name: meals\n']]
  await pave('login')
  const ran = await pave('app create meals --type api --purpose "Lunch for all" --tier standard --data internal --wait')
  assert.equal(ran.exit, 0, ran.err)
  assert.equal(ran.out, `00:00 accepted, run record R-1042
      waiting for: the check of pave-approval, usually 10 minutes
00:43 the name is yours
      waiting for: the repository, usually 10 minutes
01:52 repository ready: https://github.com/pavedroads/product-api-meals
01:55 first files are in it, and the first build begins. Copied to ./product-api-meals
      waiting for: the first build, usually 10 minutes
07:46 v1.0.0 runs in development
Running in development after 7 min 46 s
http://meals.development.${it.address}

Next: cd product-api-meals && pave app check
Its page: pave app open meals. When customers may have it: pave release promote meals`)
  assert.equal(readFileSync(join(folder, 'product-api-meals', 'app.yaml'), 'utf8'), 'name: meals\n', 'the copy has the first files: it is made after them')
  assert.equal(existsSync(join(folder, 'meals')), false)
  assert.deepEqual(it.asked.find(a => a.path === '/v1/apps')!.body, { name: 'meals', type: 'api', team: 'checkout', purpose: 'Lunch for all', tier: 'standard', data: 'internal' })
})

test('Pave or its door starts anew while somebody waits: the command goes on asking, and says so once', async t => {
  const { it, pave } = await platform(t)
  it.starter = () => [['app.yaml', 'name: meals\n']]
  await pave('login')
  let looks = 0
  it.says['GET /v1/records/R-1042'] = () => (++looks >= 2 && looks <= 5 ? { status: 503, body: '' } : undefined)
  const typed = 'app create meals --type api --purpose "Lunch for all" --tier standard --data internal --wait', ran = await pave(typed, { more: { PAVE_LOOK_EVERY: '0.05' } })
  assert.equal(ran.exit, 0, ran.err)
  assert.match(ran.out, /^Running in development/m)
  assert.equal(ran.out.match(/Pave does not answer just now\. R-1042 goes on without us, and I go on asking/g)?.length, 1)
})

test('Pave stays silent: the command ends after a while, and says that the ask goes on', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.says['GET /v1/records/R-1042'] = () => ({ status: 503, body: '' })
  const ran = await pave('app create meals --type api --purpose "Lunch for all" --tier standard --data internal --wait', { more: { PAVE_LOOK_EVERY: '0.01' } })
  assert.deepEqual([ran.exit, ran.err], [9, 'Pave does not answer. R-1042 goes on by itself, so do not ask again.\nCome back to it later: pave why R-1042'])
})

test('A script does not wait, and hears how to look again', async t => {
  const { pave } = await platform(t)
  await pave('login')
  const ran = await pave('app create meals --type api --purpose "Lunch for all" --tier standard --data internal')
  assert.equal(ran.exit, 10)
  assert.match(ran.out, /^Accepted\. Run record R-1042\n/)
  assert.match(ran.out, /Look again: pave app status meals --wait$/)
})

test('Somebody types the name of the repository where an app is wanted: every command means the app', async t => {
  const { it, pave, folder } = await platform(t)
  await pave('login')
  const both = async (typed: string, more = {}) => {
    const said = []
    for (const name of ['refunds', 'product-api-refunds']) {
      it.asked = []
      const { exit, out, err } = await pave(typed.replace('APP', name), more)
      said.push({ exit, out, err, asked: it.asked.map(({ method, path, body }) => ({ method, path, body })) })
    }
    assert.deepEqual(said[1], said[0], typed)
    assert.ok(said[0]!.asked.length > 0, `${typed} asks Pave: ${said[0]!.err}`)
    assert.ok(!JSON.stringify(said[1]!.asked).includes('product-api-'), typed)
  }
  for (const typed of ['app status APP', 'app logs APP', 'app logs APP/api', 'app open APP --env staging', 'app pause APP/sender --env staging --reason INC-209', 'app start APP/sender --env staging --reason INC-209', 'app move APP --team settlement --reason "They work on it" --plan', 'app retire APP --reason "Nobody calls it" --plan', 'why APP/db', 'release list APP', 'release status APP', 'release promote APP', 'release rollback APP --reason INC-209', 'secret list APP', 'secret set APP/CARD_PROCESSOR_KEY --env staging --plan', 'partner request new-bank --app APP --reason "A second bank" --sends amount --plan', 'exception request SEC-04 --app APP --reason "The new library breaks our file" --protects "Nobody can call the job" --until 2099-01-20 --plan', 'access request APP --reason INC-209']) await both(typed, { input: 'a made-up value\n' })
  // The name of a new app goes to Pave as it was typed. Pave says why it does not fit, and which one does.
  it.asked = []
  await pave('app create product-api-meals --type api --purpose x --tier low --data internal')
  assert.equal(it.asked[0]!.body.name, 'product-api-meals')
  assert.equal(existsSync(join(folder, 'refunds')), false)
})

test('A taken name', async t => {
  const { pave } = await platform(t)
  await pave('login')
  const ran = await pave('app create payments --type api --purpose x --tier low --data internal')
  assert.equal(ran.exit, 3)
  assert.match(ran.err, /^payments belongs to Checkout\. A name is never given twice\./)
})

test('payouts gets a job', async t => {
  const { pave, folder, write } = await platform(t)
  write('app.yaml', file)                     // not made from our starter code, so only the block comes in
  const ran = await pave('app add payout-file --type job --schedule "30 2 * * 1-5"')
  assert.equal(ran.exit, 0, ran.err)
  assert.match(ran.out, /02:30, Monday to Friday, London time\. Next run: /)
  const now = readFileSync(join(folder, 'app.yaml'), 'utf8')
  assert.match(now, /    uses: \[db\]\n  payout-file:\n    type: job\n    schedule: "30 2 \* \* 1-5"\n\n# where the money is remembered\nresources:/, 'one block came in, and no other letter changed')
  assert.equal(now.replace(/  payout-file:\n    type: job\n    schedule: "30 2 \* \* 1-5"\n/, ''), file)
})

test('Each new component brings its starter code, and what is there stays as it is', async t => {
  const { pave, folder, write } = await platform(t)
  write('app.yaml', `${file}  payout-asked: {type: topic}\n`)
  write('src/platform/README.md', 'our starter code')
  write('tables/0001-payouts.sql', 'create table payouts (id text);\n')
  write('tables/test-data.sql', '-- For your laptop only. Invent every name.\ninsert into payouts (id) values (1);\n')
  const text = (path: string) => readFileSync(join(folder, path), 'utf8'), before = text('app.yaml')

  const plan = await pave('app add payout-file --type job --schedule "30 2 * * 1-5" --plan')
  assert.match(plan.out, /This would come into app\.yaml:\n\+ {3}payout-file:\n\+ {5}type: job\n\+ {5}schedule: "30 2 \* \* 1-5"\n\+ {5}uses: \[db\]/)
  assert.match(plan.out, /And these files: .*src\/payout-file\.ts.*\nAbout £1 a month more, once it runs in production\.\nNothing was changed\.$/)
  assert.deepEqual([text('app.yaml'), existsSync(join(folder, 'src/payout-file.ts'))], [before, false])

  const job = await pave('app add payout-file --type job --schedule "30 2 * * 1-5"')
  assert.equal(job.exit, 0, job.err)
  assert.match(text('app.yaml'), /  payout-file:\n    type: job\n    schedule: "30 2 \* \* 1-5"\n    uses: \[db\]\n    objectives: \{within: 10 minutes\}\n/)
  assert.match(text('src/payout-file.ts'), /The component `payout-file`: a job/)
  assert.match(text('tests/payout-file.test.ts'), /from|import\('\.\.\/src\/payout-file\.ts'\)/)
  assert.match(text('tables/0002-days.sql'), /^create table days/)
  assert.equal(text('tables/0001-payouts.sql'), 'create table payouts (id text);\n')
  assert.match(text('tables/test-data.sql'), /^-- For your laptop only\. Invent every name\.\ninsert into payouts \(id\) values \(1\);\ninsert into days [^\n]+\n$/)

  const worker = await pave('app add mailer --type worker')
  assert.equal(worker.exit, 0, worker.err)
  assert.match(text('app.yaml'), /  mailer:\n    type: worker\n    uses: \[db, payout-asked\]\n/)
  assert.match(text('src/mailer.ts'), /work\('payout-asked', take\)/)
  assert.match(text('tables/0003-work.sql'), /^create table work/)
  assert.doesNotMatch(text('app.yaml'), /asked: \{type: topic, /)

  // A second job works on the same table, so the table is not made twice. Each one has its own lines in it.
  const second = await pave('app add tidy --type job --schedule "by hand"')
  assert.equal(second.exit, 0, second.err)
  assert.equal(readdirSync(join(folder, 'tables')).length, 4)
  assert.deepEqual(text('tables/test-data.sql').match(/insert into days \(component, day\) values \('[\w-]+'/g), ["insert into days (component, day) values ('payout-file'", "insert into days (component, day) values ('tidy'"])
})

test('No type called background-worker', async t => {
  const { pave, folder, write } = await platform(t)
  write('app.yaml', file)
  const ran = await pave('app add mail --type background-worker')
  assert.deepEqual([ran.exit, ran.err], [3, 'background-worker is not a type.\nDoes a message start it? Use worker. The clock? Use job.\nAnother program? Use api. A person in a browser? Use web.'])
  assert.equal(readFileSync(join(folder, 'app.yaml'), 'utf8'), file)
})

test('The type custom is not built yet, and the command says so before it writes or asks anything', async t => {
  const { it, pave, folder, write } = await platform(t)
  write('app.yaml', file)
  for (const typed of ['app add scan --type custom', 'app create letters --type custom']) {
    const ran = await pave(typed)
    assert.deepEqual([ran.exit, ran.err], [3, 'The type custom, with a Dockerfile of your own, is not built yet.\nUntil then take api, web, worker or job.'], typed)
  }
  assert.deepEqual([it.asked.length, readFileSync(join(folder, 'app.yaml'), 'utf8')], [0, file])
})

test('fees is still called', async t => {
  const { pave } = await platform(t)
  await pave('login')
  const ran = await pave('app retire fees')
  assert.equal(ran.exit, 6)
  assert.match(ran.err, /^Not yet: payouts still calls it\.\nRemove that line, then ask again\./)
})

test('The state of an app on one screen', async t => {
  const { pave } = await platform(t)
  await pave('login')
  const ran = await pave('app status refunds')
  assert.equal(ran.exit, 0)
  assert.equal(ran.out, `production    v1.2.0 healthy
staging       v1.2.0 healthy
development   v1.2.0 healthy
error budget  82% left
cost          £38 a month, £6 shared
last change   Owen, yesterday`)
})

test('Two builds with one number: the state of the app names the commit of each', async t => {
  const { it, pave } = await platform(t)
  it.says['GET /v1/apps/refunds'] = () => ({ status: 200, body: { name: 'refunds', team: 'checkout', runs: { places: [{ environment: 'staging', version: 'v1.1.0', commit: '0a120e7', healthy: true }, { environment: 'development', version: 'v1.1.0', commit: '3c39c94', says: 'v1.1.0 starts' }] } } })
  await pave('login')
  assert.equal((await pave('app status refunds')).out, 'staging      v1.1.0 (0a120e7) healthy\ndevelopment  v1.1.0 (3c39c94) starts')
})

test('The state of an app says when its database was last copied whole, and that it never was', async t => {
  const { it, pave } = await platform(t), says = (copied: object) => { it.says['GET /v1/apps/refunds'] = () => ({ status: 200, body: { name: 'refunds', team: 'checkout', runs: { places: [{ environment: 'production', version: 'v1.0.0', healthy: true }] }, parts: [{ name: 'api', type: 'api' }, { name: 'db', type: 'database', copied }] } }) }
  await pave('login')
  says({ at: new Date().toISOString() })
  assert.match((await pave('app status refunds')).out, /^copies of db +last whole one \d\d:\d\d today$/m)
  says({ waitsFor: 'its first whole copy' })
  assert.match((await pave('app status refunds')).out, /^copies of db +waits for its first whole copy$/m)
})

test('Accepted is not ready', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.says['GET /v1/apps/refunds'] = () => ({ status: 200, body: { name: 'refunds', team: 'checkout', open: [{ record: 'R-1042', waitsFor: 'the database', since: new Date(Date.now() - 80_000).toISOString(), usually: '3 minutes' }] } })
  const ran = await pave('app status refunds')
  assert.deepEqual([ran.exit, ran.out], [10, `Accepted 1 min 20 s ago, not ready.
Waiting for: the database
Usually takes: 3 minutes
Or wait here: pave app status refunds --wait`])
  // A release waits for many things, one after the other. It was accepted before the first of them.
  it.says['GET /v1/apps/refunds'] = () => ({ status: 200, body: { name: 'refunds', team: 'checkout', open: [{ record: 'R-1077', ask: 'release', waitsFor: 'v1.1.0 gets every call', asked: new Date(Date.now() - 2_110_000).toISOString(), since: new Date(Date.now() - 28_000).toISOString() }] } })
  assert.deepEqual((await pave('app status refunds')).out.split('\n').slice(0, 2), ['Accepted 35 min 10 s ago, not ready.', 'Waiting for: v1.1.0 gets every call'])
  it.says['GET /v1/records/R-1077'] = () => ({ status: 200, body: { record: 'R-1077', ask: 'release', app: 'refunds', state: 'open', waitsFor: 'v1.1.0 gets every call', asked: { person: 'Leila Haddad', at: new Date().toISOString() }, entries: [] } })
  assert.equal((await pave('why R-1077')).out.split('\n')[0], 'Release R-1077, refunds: v1.1.0 gets every call')
})

test('A run record shows a real account as it is, and an invented person by name', async t => {
  const { it, pave } = await platform(t), at = new Date().toISOString()
  await pave('login')
  it.says['GET /v1/records/R-1173'] = () => ({ status: 200, body: { record: 'R-1173', ask: 'release', app: 'refunds', state: 'done', asked: { person: 'a-real-account', number: '12345678', at }, agreed: [{ person: 'sofia-marques', at, note: 'rehearsal' }], entries: [] } })
  const { out } = await pave('why R-1173')
  assert.match(out, /^Asked +a-real-account, today /m)
  assert.match(out, /^Agreed +Sofia Marques, today .+, rehearsal$/m)
})

test('A run record shows in full what a card only hints at, because strangers read the card', async t => {
  const { it, pave } = await platform(t), at = new Date().toISOString(), details = ['teams: a-real-account was in checkout without a line', 'organization: blog is one thing, and should be another']
  await pave('login')
  it.says['GET /v1/records/R-1313'] = () => ({ status: 200, body: { record: 'R-1313', ask: 'card', team: 'security', state: 'done', reason: 'people.yml saw 2 things that only Security may read', asked: { person: 'pave', at }, entries: [{ n: 1, at, who: 'pave', what: 'asked', data: { file: 'people.yml', details } }, { n: 2, at, who: 'pave', what: 'done', data: {} }] } })
  const lines = (await pave('why R-1313')).out.split('\n')
  assert.deepEqual(lines.slice(lines.indexOf(details[0]!), lines.indexOf(details[0]!) + 3), [...details, ''])
  assert.ok(lines.findIndex(line => line.startsWith('Asked ')) < lines.indexOf(details[0]!), 'below who asked')
})

test('A place says what happens there, in the words of the release', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const places = [{ environment: 'staging', version: 'v1.0.0', says: 'v1.0.0 starts' }, { environment: 'development', version: 'v1.0.0', says: 'OpenRiti says nothing about this app' }, { environment: 'production', waitsFor: 'the first release' }]
  it.says['GET /v1/apps/refunds'] = () => ({ status: 200, body: { name: 'refunds', team: 'checkout', runs: { places } } })
  assert.equal((await pave('app status refunds')).out, `production   waits for the first release
staging      v1.0.0 starts
development  v1.0.0: OpenRiti says nothing about this app`)
})

test('Whoever waits for an app waits for its version, not for a partner or for the end of a look inside', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const since = '2026-12-25T04:13:46Z', partner = { record: 'P-103', ask: 'partner', waitsFor: 'a yes from Security', since }, look = { record: 'R-1065', ask: 'access', waitsFor: 'the end of the look at 05:15', since }
  let builds = true
  it.says['GET /v1/apps/refunds'] = () => ({ status: 200, body: { name: 'refunds', team: 'checkout', open: [look, partner, ...(builds ? [{ record: 'R-1042', ask: 'image', waitsFor: 'staging', since: new Date(Date.now() - 80_000).toISOString() }] : [])] } })
  it.says['GET /v1/records/R-1042'] = () => { builds = false; return { status: 200, body: { record: 'R-1042', ask: 'image', state: 'done', asked: { person: 'Marta Nowak', at: since }, entries: [] } } }
  const beside = ['Also open: R-1065 waits for the end of the look at 05:15. The app does not wait for it.', 'Also open: P-103 waits for a yes from Security. The app does not wait for it.'], now = await pave('app status refunds')
  assert.deepEqual([now.exit, now.out.split('\n')], [10, ['Accepted 1 min 20 s ago, not ready.', 'Waiting for: staging', 'Or wait here: pave app status refunds --wait', ...beside]])
  const ran = await pave('app status refunds --wait')
  assert.deepEqual([ran.exit, ran.out.split('\n').filter(Boolean)], [0, beside], 'nobody waits for the partner')
  assert.equal((await pave('app status refunds')).exit, 0, 'a healthy app is ready while somebody looks inside')
})

test('A job is tried in staging, and the way back from a pause names the place', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  for (const what of ['start', 'pause', 'resume']) it.says[`POST /v1/apps/payouts/${what}`] = () => ({ status: 200, body: {} })
  await pave('app start payouts/payout-file --env staging')
  assert.deepEqual(it.asked.at(-1)!.body, { component: 'payout-file', environment: 'staging' })
  await pave('app start payouts/payout-file')
  assert.deepEqual(it.asked.at(-1)!.body, { component: 'payout-file' }, 'production, as before')
  it.says['POST /v1/apps/payouts/pause'] = () => ({ status: 202, body: { record: 'R-1101', page: 'http://x', waitsFor: 'the cluster', usually: '1 minute' } })
  it.says['GET /v1/records/R-1101'] = () => ({ status: 200, body: { record: 'R-1101', ask: 'pause', state: 'done', asked: { person: 'Marta Nowak', at: new Date().toISOString() }, entries: [] } })
  assert.match((await pave('app pause payouts/payout-file --env staging --reason "A trial" --wait')).out, /payouts\/payout-file in staging is stopped, and keeps all it has\. Go on with: pave app resume payouts\/payout-file --env staging$/)
})

test('A sentence that has ended gets no comma behind it', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const asked = { person: 'Marta Nowak', at: new Date().toISOString() }, record = { record: 'R-1042', ask: 'create', app: 'refunds', asked, entries: [] as object[], usually: '10 minutes' }
  const waits = ['pave-approval, which says: Marta asked for it. No yes is needed.', 'the first build']
  it.says['GET /v1/apps/refunds'] = () => ({ status: 200, body: { name: 'refunds', team: 'checkout', open: waits.length ? [{ record: 'R-1042', waitsFor: waits[0], since: asked.at }] : [] } })
  it.says['GET /v1/records/R-1042'] = () => { const waitsFor = waits.shift(); return { status: 200, body: { ...record, ...(waitsFor ? { state: 'open', waitsFor } : { state: 'done' }) } } }
  const ran = await pave('app status refunds --wait')
  assert.deepEqual([ran.exit, ran.out.split('\n').map(line => line.trim()).filter(Boolean)], [0, ['waiting for: pave-approval, which says: Marta asked for it. No yes is needed. Usually 10 minutes.', 'waiting for: the first build, usually 10 minutes']])
})

test('In the folder of an app its name can be left out', async t => {
  const { it, pave, write } = await platform(t)
  write('app.yaml', file)
  await pave('login')
  assert.equal((await pave('app logs')).out, '09:41  api  called payments: blocked\nnames and accounts are hidden')
  assert.equal(it.asked.at(-1)!.path, '/v1/apps/payouts/logs')
  // The same words as `pave app run` on a laptop, and the trace, because it finds the same call in the other apps.
  it.says['GET /v1/apps/ledger/logs'] = () => ({ status: 200, body: { lines: [{ at: '2026-12-24T09:41:00', component: 'daily-check', text: '{"time":"2026-12-24T09:41:00Z","level":"info","component":"daily-check","event":"the book adds up","entries":4,"trace":"15f9","span":"a1"}' }, { at: '2026-12-24T09:42:00', component: 'daily-check', text: '{"level":"error","event":"the bank is silent"}' }] } })
  assert.equal((await pave('app logs ledger/daily-check')).out, '09:41  daily-check  the book adds up, entries 4, trace 15f9\n09:42  daily-check  error: the bank is silent\nnames and accounts are hidden')
  assert.equal(it.asked.at(-1)!.path, '/v1/apps/ledger/logs?component=daily-check')
})

test('An app opens where Pave says: the command makes up no address, and names both pages when there are two', async t => {
  const { it, pave, folder } = await platform(t), at = (name: string) => `http://${name}.${it.address}`, opened = () => readFileSync(join(folder, '.opened'), 'utf8').trim().split('\n').at(-1)
  await pave('login')
  it.says['GET /v1/apps/payouts'] = () => ({ status: 200, body: { name: 'payouts', team: 'settlement', addresses: { production: [at('desk-payouts.staff.production')], staging: [at('desk-payouts.staff.staging'), at('payouts.staging')], development: [] } } })
  const one = await pave('app open payouts --env production'), two = await pave('app open payouts --env staging')
  assert.deepEqual([one.exit, one.out, two.exit, two.out], [0, at('desk-payouts.staff.production'), 0, `${at('desk-payouts.staff.staging')}\n${at('payouts.staging')}`])
  assert.equal(opened(), at('desk-payouts.staff.staging'), 'the first one opens')
  assert.deepEqual(JSON.parse((await pave('app open payouts --env staging --json')).out), { address: at('desk-payouts.staff.staging'), addresses: [at('desk-payouts.staff.staging'), at('payouts.staging')] })

  const none = await pave('app open payouts --env development')
  assert.deepEqual([none.exit, none.err], [3, 'payouts has no page of its own in development: its app.yaml opens nothing to people.\nSee how it is: pave app status payouts. Its page in the portal: pave app open payouts'])
  it.says['GET /v1/apps/payouts'] = () => ({ status: 200, body: { name: 'payouts', team: 'settlement', addresses: { development: [at('payouts.development')] } } })
  const early = await pave('app open payouts --env production')
  assert.deepEqual([early.exit, early.err], [3, 'payouts does not run in production yet.\nSee how far it is: pave app status payouts'])
  assert.equal(opened(), at('desk-payouts.staff.staging'), 'and nothing else opened')
})

test('An older Pave does not know where an app opens: its page in the portal opens, and the command says why', async t => {
  const { it, pave } = await platform(t), page = `http://portal.${it.address}/apps/refunds`, why = "This Pave can't say yet where refunds opens in production. Here is its page in the portal."
  await pave('login')
  const ran = await pave('app open refunds --env production')
  assert.deepEqual([ran.exit, ran.out], [0, `${why}\n${page}`])
  assert.deepEqual(JSON.parse((await pave('app open refunds --env production --json')).out), { message: why, address: page })
})

test('The contract tells the command where payouts opens, and that refunds has no page in production', async t => {
  const { it, pave } = await platform(t)
  it.contract = new Contract(); it.person = 'chloe-dubois'
  await pave('login')
  assert.equal((await pave('app open payouts --env production')).out, 'http://desk-payouts.staff.production.pavedroads.localhost:7080')
  assert.match((await pave('app open refunds --env production')).err, /^refunds has no page of its own in production/)
})
