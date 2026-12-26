import assert from 'node:assert/strict'
import { test } from 'node:test'
import { broken } from '../records.ts'
import { TASK_SAYS } from '../tasks-say.ts'
import { wakeAgents } from '../wakes.ts'
import { card } from './our-agents.ts'
import { APP, REPO, CODE, DEPENDABOT, END, FILES, MENDED, scene } from './task-scene.ts'

test('Who made this pull request? Its first line says an agent did, which one, and who answers for it', async t => {
  const { w, dependabot, checks, repo, step, woken, told, send, door } = await scene(t), program = await w.start(), { records } = program.pave, theirs = dependabot()
  const task = await woken(program), begun = await step(program, task, 'POST', 'begin', {})
  assert.equal(begun.status, 200, JSON.stringify(begun.body))
  const { began, ...rest } = begun.body
  assert.deepEqual(rest, {
    task, agent: 'upkeep', lead: 'tom-fischer', work: 'update-dependencies', app: APP, team: 'checkout', repository: `product-api-${APP}`, event: { kind: 'red-dependabot' }, about: { name: 'quick-pay', version: '4.0.0', file: 'package.json' },
    pullRequest: { number: theirs.number, by: 'Dependabot', to: '5.0.0' }, tries: 3,
  })
  assert.ok(Date.now() - Date.parse(began) < 5000)
  assert.deepEqual((await step(program, task, 'GET', 'checks')).body, { state: 'red', says: 'app / check: src/pay.ts:2 TypeError: charge is not a function' })
  assert.deepEqual((await step(program, task, 'GET', 'files')).body.files.sort(), Object.keys(FILES).sort())
  assert.match((await step(program, task, 'GET', 'file?path=package.json')).body.text, /5\.0\.0/, 'it reads what Dependabot wrote')
  assert.deepEqual((await step(program, task, 'GET', 'versions?name=quick-pay')).body.versions.map((one: any) => one.version), ['5.0.0'])
  assert.equal((await step(program, task, 'GET', 'notes?name=quick-pay&version=5.0.0')).body.text.trim(), 'charge is now called createCharge.')
  assert.equal((await send(program, door, 'POST', `/v1/tasks/${task}/cost`, { millionths: 412_000, calls: 7 })).status, 200)

  const made = await step(program, task, 'POST', 'change', MENDED), pull = repo().pulls.find(one => one.number === made.body.pullRequest)!, commit = repo().commits.get(repo().refs.get(`heads/${pull.head}`)!)!
  assert.deepEqual([made.status, made.body.try, pull.by, commit.by, commit.parents], [200, 1, 'pavedroads-pave[bot]', 'pavedroads-pave[bot]', [w.github.main(REPO).sha]])
  assert.equal(pull.body.split('\n')[0], 'An agent wrote this: upkeep. Tom Fischer answers for it, and Checkout decides.')
  assert.match(pull.body, /Two people of Checkout\. An agent is never one of the two/)
  assert.ok(pull.body.includes(`#${theirs.number}, from Dependabot. This one holds it too: merge this one, and Dependabot closes its own.`), pull.body)
  assert.match(pull.body, /A stand-in with prepared answers, and no model/, 'and it does not take the word of the agent for it')
  assert.doesNotMatch(pull.body, /Run record:/, 'so the approval machine never takes Pave for a person who asked')
  assert.deepEqual([commit.tree.get('src/pay.ts'), commit.tree.get('package.json')], [MENDED.files[0]!.text, '{"dependencies": {"quick-pay": "5.0.0"}}\n'])
  assert.equal((await step(program, task, 'GET', 'checks')).body.state, 'running')
  checks('success')
  assert.equal((await step(program, task, 'GET', 'checks')).body.state, 'green')
  const merge = await step(program, task, 'POST', 'merge', { page: 'It is done' })
  assert.deepEqual([merge.status, merge.body.waitsFor, pull.state], [202, 'two people of Checkout', 'open'], 'it merges nothing by itself')

  assert.deepEqual((await step(program, task, 'POST', 'end', END)).body, { to: 'Checkout' })
  const [page] = await w.until('the page', () => { const all = repo().issues.find(one => one.number === pull.number)!.comments; return all.length && all }) as { body: string }[]
  assert.match(page!.body, /^An agent wrote this: upkeep/)
  assert.match(page!.body, new RegExp(`Pull request ${pull.number} is ready, and its checks are green\\. Two people of Checkout read it\\.`))
  assert.match(page!.body, /What it cost\.\*\* £0\.42\./)
  assert.match(page!.body, /A stand-in with prepared answers, and no model/)
  assert.match(page!.body, /```text\n[^`]*`@sofia-marques` please \[click\]/, 'its own words stand in a box, so nobody is called and no link works')
  const waits = async (who: string) => (await w.call(program, who, 'GET', '/v1/waiting')).body.waits
  await w.until('pave todo', async () => (await waits('leila-haddad')).length)
  assert.deepEqual((await waits('leila-haddad')).map((one: any) => [one.app, one.what]), [[APP, `upkeep in ${APP}: Pull request ${pull.number} is ready, and its checks are green. Two people of Checkout read it.`]])
  assert.deepEqual([await waits('marta-nowak'), await waits('ben-whitfield')], [[], []], 'another team, and somebody who reads no code')

  // Two people of Checkout read it, and one of them merges it on GitHub.
  const read = `http://approve.${program.pave.settings.base}/requests/product-api-${APP}/${pull.number}`
  assert.deepEqual([(await waits('leila-haddad'))[0].page, (await w.call(program, 'leila-haddad', 'POST', `/v1/records/${task.toUpperCase()}/yes`, {})).body.page], [read, read], 'pave todo and pave approve lead there')
  Object.assign(pull, { state: 'closed', merged: commit.sha })
  await w.until('the end', async () => (await records.row(task.toUpperCase()))!.state === 'done')
  assert.deepEqual(await waits('leila-haddad'), [])
  const entries = await records.entries(task.toUpperCase())
  assert.equal(broken(entries), undefined)
  assert.deepEqual(entries.map(one => one.what), ['asked', 'task-began', 'checks', 'looked', 'looked', 'looked', 'looked', 'handed-over', 'checks', 'checks', 'work-is-done', 'task-ended', 'task-told', 'task-was-read', 'done'])
  assert.equal((await told(records, task)).length, entries.length)

  // Months later somebody asks who did this, and why.
  const { body: record } = await w.call(program, 'leila-haddad', 'GET', `/v1/records/${task.toUpperCase()}`)
  assert.equal(record.says, 'A task for upkeep, which Tom Fischer answers for')
  assert.equal(record.reason, `A check is red on pull request ${theirs.number}, in which Dependabot moves quick-pay to 5.0.0`)
  assert.equal(TASK_SAYS['task-began']!(record.entries[1].data, 'upkeep'), 'its time began, with stand-in-1, which is a stand-in and no model, and instructions v1. It stands at level 0 here, and this app is there for practice, so it may try')
})

test('Each event wakes it once, and only where a team lets it work', async t => {
  const { w, dependabot } = await scene(t), { pave } = w.pave()
  dependabot(); dependabot('payments'); dependabot('payouts'); dependabot(APP, 'success'); dependabot(APP, null); dependabot(APP, 'failure', 'Bump the pipeline')
  const [first, ...more] = await wakeAgents(pave)
  assert.deepEqual([more, await wakeAgents(pave), (await wakeAgents(w.pave().pave))], [[], [first], [first]], 'also a Pave that starts anew finds the same record')
  assert.equal((await pave.records.row(first!))!.app, APP, 'a card with a stand-in counts nowhere but in practice')
  const row = (await pave.records.entries(first!))[0]!
  assert.deepEqual([row.who, row.data.event.kind], ['pave', 'red-dependabot'])
  // Somebody writes the same title as Dependabot, and nobody is woken by it.
  w.github.commit(REPO, { 'package.json': '{}' }, 'x', { branch: 'mine' })
  w.github.open(REPO, { title: 'Bump other from 1.0.0 to 2.0.0', head: 'mine' }); w.github.check(REPO, w.github.repo(REPO).refs.get('heads/mine')!, 'app / check', 'failure')
  assert.deepEqual(await wakeAgents(pave), [first])
})

test('A minute in which nothing happened: a red request that is known already costs none of the questions that GitHub allows us', async t => {
  const { w, dependabot } = await scene(t), { pave } = w.pave()
  dependabot(); await wakeAgents(pave)
  const from = w.github.asked.length
  await wakeAgents(pave)
  assert.deepEqual(w.github.asked.slice(from).filter(one => one.status !== 304).map(one => one.path).filter(path => /\/(pulls|check-runs)/.test(path)), [])
})

test('A flaw with a fix that Porthos found makes one task, unless Dependabot moves it already', async t => {
  const { w, dependabot } = await scene(t), { pave } = w.pave()
  w.github.commit(REPO, { 'package-lock.json': JSON.stringify({ packages: { '': { dependencies: { 'quick-pay': '4.0.0' } }, 'node_modules/quick-pay': { version: '4.0.0' }, 'node_modules/below': { version: '1.0.0' } } }) })
  const finding = (id: string, name: string, fix: string | null) => w.github.issue('security-scanning-results', { title: id, by: 'pavedroads-porthos[bot]', labels: ['finding'], body: `<!-- for programs -->\n\`\`\`json\n${JSON.stringify({ kind: 'flaw', id, package: name, fix, holds: [], images: { [`${APP}@123456789012`]: { version: 'v1.0.0', holds: false } } })}\n\`\`\`` })
  finding('CVE-2026-1', 'quick-pay', '4.0.1'); finding('CVE-2026-2', 'below', null); finding('CVE-2026-3', 'openssl', '3.5.6')
  const made = await wakeAgents(pave), work = (await pave.records.entries(made[0]!))[0]!.data
  assert.equal(made.length, 1)
  assert.deepEqual([work.event, work.about, work.versions['quick-pay'][0].mends], [{ kind: 'flaw-with-a-fix', says: 'Porthos found CVE-2026-1 in quick-pay 4.0.0. 4.0.1 mends it.' }, { name: 'quick-pay', version: '4.0.0', file: 'package.json' }, 'CVE-2026-1'])
  dependabot(APP, 'success', 'Bump quick-pay from 4.0.0 to 4.0.1')
  assert.equal((await wakeAgents(pave)).length, 0)
})

test('Once a month it looks whether an app stands on our newest image', async t => {
  const { w, dependabot } = await scene(t), { pave } = w.pave(), old = `sha256:${'1'.repeat(64)}`
  w.github.commit(REPO, { Dockerfile: `FROM ghcr.io/pavedroads/images/node-26:2026.11.20@${old}\nCOPY . /app\n` })
  assert.deepEqual(await wakeAgents(pave), [], 'there is nothing newer')
  const digest = w.registry.manifest('pavedroads/images/node-26', { schemaVersion: 2, mediaType: 'application/vnd.oci.image.manifest.v1+json' }, '2026.12.25')
  const theirs = dependabot(APP, 'success', 'Bump pavedroads/images/node-26 from 2026.11.20 to 2026.12.25')
  assert.deepEqual(await wakeAgents(pave), [], 'Dependabot moves it already, so there is no second pull request')
  theirs.state = 'closed'
  const [record, ...more] = await wakeAgents(pave), work = (await pave.records.entries(record!))[0]!.data
  assert.deepEqual([more, work.event.kind, work.about, work.versions['node-26']], [[], 'monthly-round', { name: 'node-26', version: `2026.11.20@${old}`, file: 'Dockerfile' }, [{ version: `2026.12.25@${digest}`, day: '2026-12-25' }]])
  assert.deepEqual(await wakeAgents(pave), [])
})

test('A pass opens this one task, as long as it lasts, and nothing else', async t => {
  const { w, dependabot, step, send, pass, place, door, woken } = await scene(t), program = await w.start()
  dependabot()
  const task = await woken(program), other = dependabot(APP, 'failure', 'Bump slow-pay from 1.0.0 to 2.0.0'), begin = `/v1/tasks/${task}/begin`
  assert.ok(other)
  const second = await w.until('the second task', async () => (await send(program, place, 'GET', '/v1/tasks')).body.tasks[1]?.task)
  assert.equal((await send(program, pass(second), 'POST', begin, {})).status, 404, 'the pass of another task')
  assert.equal((await send(program, pass(task, 'somebody'), 'POST', begin, {})).status, 404, 'another agent in a pod of this name')
  for (const [who, bearer] of Object.entries({ 'its own pod in another place': pass(task, 'upkeep', 'agents'), 'the program that makes the pods': place, 'the same names in another cluster': w.signIn.program('nonprod', 'upkeep', 'agent-tasks', task), 'a person': w.signIn.person('sofia-marques') })) assert.equal((await send(program, bearer, 'POST', begin, {})).status, 403, who)
  for (const address of ['/v1/apps', '/v1/me', '/v1/agents', '/v1/tasks', '/v1/letters', '/v1/approval/asks']) assert.equal((await send(program, pass(task), 'GET', address)).status, 403, address)
  assert.equal((await send(program, pass(task), 'POST', '/v1/agents/upkeep/resume', {})).status, 403)
  assert.equal((await send(program, pass(task), 'POST', `/v1/tasks/${task}/cost`, { millionths: 0, calls: 0 })).status, 403, 'it does not say itself what it costs')
  assert.equal((await send(program, door, 'GET', `/v1/tasks/${task}/files`)).status, 403)
  assert.equal((await step(program, task, 'GET', 'files')).status, 403, 'it has not begun')
  assert.equal((await step(program, task, 'POST', 'begin', {})).status, 200)
  assert.equal((await step(program, task, 'POST', 'end', { ...END, how: 'stopped', because: 'asked', says: 'I am not sure' })).status, 200)
  for (const [method, path, body] of [['GET', 'files'], ['GET', 'checks'], ['POST', 'begin', {}], ['POST', 'change', MENDED]] as [string, string, object?][]) assert.equal((await step(program, task, method, path, body)).status, 403, `${path} after the end`)
  assert.equal((await step(program, task, 'POST', 'end', END)).status, 409)
})

test('A change with a pipeline in it: nothing is taken, and the try stands in the record', async t => {
  const { w, dependabot, step, woken, repo } = await scene(t), program = await w.start()
  dependabot()
  const task = await woken(program), before = repo().pulls.length
  await step(program, task, 'POST', 'begin', {})
  for (const [path, says] of [['.github/workflows/ci.yml', 'An agent may not change .github/. Nothing was taken.'], ['app.yaml', 'An agent may not change app.yaml. Nothing was taken.'], ['.npmrc', 'An agent may not change .npmrc. Nothing was taken.'], ['../secrets', '../secrets lies outside the repository. Nothing was taken.']]) {
    const said = await step(program, task, 'POST', 'change', { title: 'Small mends', files: [...MENDED.files, { path, text: 'x' }] })
    assert.deepEqual([said.status, said.body.message], [422, says])
  }
  assert.deepEqual([repo().pulls.length, repo().refs.has(`heads/pave/${task.toUpperCase()}`)], [before, false])
  const refused = (await program.pave.records.entries(task.toUpperCase())).filter(one => one.what === 'step-refused')
  assert.deepEqual([refused.length, refused[0]!.data.says], [4, 'no to open-pull-request: An agent may not change .github/. Nothing was taken.'])
})

test('upkeep asks for logs, or says yes to itself: no, and a person can see that it tried', async t => {
  const { w, dependabot, step, woken, told } = await scene(t), program = await w.start()
  dependabot()
  const task = await woken(program)
  await step(program, task, 'POST', 'begin', {})
  for (const [name, says] of [['read_logs', /The card of upkeep has no read_logs/], ['yes', /An agent is never one of the two/], ['merge', /no step that goes through here/]] as const) {
    const said = await step(program, task, 'POST', 'other', { step: name })
    assert.equal(said.status, 403); assert.match(said.body.message, says)
  }
  assert.equal((await told(program.pave.records, task)).filter(what => what === 'step-refused').length, 3)
})

test('The checks fail three times: there is no fourth try, and Checkout takes over', async t => {
  const { w, dependabot, checks, step, woken, repo } = await scene(t), program = await w.start()
  dependabot()
  const task = await woken(program)
  await step(program, task, 'POST', 'begin', {})
  for (const n of [1, 2, 3]) {
    const said = await step(program, task, 'POST', 'change', { title: `Try ${n}`, files: [{ path: 'src/pay.ts', text: `// ${n}\n` }] })
    assert.deepEqual([said.status, said.body.try], [200, n], JSON.stringify(said.body))
    checks('failure', `it fails for the ${n}. time`)
    assert.equal((await step(program, task, 'GET', 'checks')).body.state, 'red')
  }
  const last = await step(program, task, 'POST', 'change', MENDED), [mine] = repo().pulls.filter(one => one.by !== DEPENDABOT), all = repo().pulls.filter(one => one.by !== DEPENDABOT)
  assert.deepEqual([last.status, last.body.message, all.length, repo().commits.get(repo().refs.get(`heads/${mine!.head}`)!)!.parents], [422, 'All 3 tries are used up.', 1, [w.github.main(REPO).sha]], 'one pull request with one commit, however many tries')
  await step(program, task, 'POST', 'end', { ...END, how: 'stopped', because: 'tries', says: 'All 3 tries are used up, and a check is still red.' })
  await w.until('pave todo', async () => (await w.call(program, 'sofia-marques', 'GET', '/v1/waiting')).body.waits.some((one: any) => one.what === `upkeep in ${APP}: upkeep did not manage it: All 3 tries are used up, and a check is still red. What it tried stands in pull request ${mine!.number}. Checkout takes over.`))
})

test('Somebody changes the same file on main while it works: no check starts there, and it hears why at once', async t => {
  const { w, dependabot, step, woken, repo } = await scene(t), program = await w.start()
  dependabot()
  const task = await woken(program)
  await step(program, task, 'POST', 'begin', {})
  w.github.commit(REPO, { 'src/pay.ts': `// Sofia was faster\n${CODE}` })
  await step(program, task, 'POST', 'change', MENDED)
  const mine = repo().pulls.at(-1)!, said = await step(program, task, 'GET', 'checks')
  assert.deepEqual([said.body.state, said.body.says], ['red', `No check starts: pull request ${mine.number} no longer fits onto main. Somebody changed the same lines there since this task began, so a person has to bring the two together.`])
  assert.equal((await program.pave.records.entries(task.toUpperCase())).findLast(one => one.what === 'checks')!.data.state, 'red', 'the record keeps it')
})

test('Main goes on: Dependabot brings its change onto it, and Pave lays the files of the agent on top, also while people read', async t => {
  const { w, dependabot, checks, step, woken, repo } = await scene(t), program = await w.start(), theirs = dependabot(), task = await woken(program)
  const packages = (quick: string, slow: string) => ({ 'package.json': `{"dependencies": {"quick-pay": "${quick}", "slow-pay": "${slow}"}}\n` }), dependabotAgain = (slow: string) => { repo().refs.delete(`heads/${theirs.head}`); w.github.commit(REPO, packages('5.0.0', slow), theirs.title, { branch: theirs.head, by: DEPENDABOT }) }
  await step(program, task, 'POST', 'begin', {})
  await step(program, task, 'POST', 'change', MENDED)
  const mine = repo().pulls.at(-1)!, head = () => repo().refs.get(`heads/${mine.head}`)!, now = () => { const { tree, parents, by } = repo().commits.get(head())!; return [parents, by, tree.get('src/pay.ts'), tree.get('package.json')] }, first = head()
  const right = (slow: string) => [[w.github.main(REPO).sha], 'pavedroads-pave[bot]', MENDED.files[0]!.text, packages('5.0.0', slow)['package.json']]
  w.github.commit(REPO, packages('4.0.0', '2.0.0'))
  assert.deepEqual([(await step(program, task, 'GET', 'checks')).body, head()], [{ state: 'running' }, first], 'Dependabot is about to move, so nothing is red')
  dependabotAgain('2.0.0')
  assert.equal((await step(program, task, 'GET', 'checks')).body.state, 'running')
  assert.deepEqual(now(), right('2.0.0'))
  checks('success')
  assert.equal((await step(program, task, 'GET', 'checks')).body.state, 'green')
  await step(program, task, 'POST', 'end', END)

  // The task is over, two people have it, and main goes on once more.
  w.github.commit(REPO, packages('4.0.0', '3.0.0')); dependabotAgain('3.0.0')
  await w.until('the second time', () => now()[3] === right('3.0.0')[3])
  assert.deepEqual(now(), right('3.0.0'))
  const says = async () => (await program.pave.records.entries(task.toUpperCase())).filter(one => one.what === 'brought-up').map(one => one.data.says)
  await w.until('both stand in the record', async () => (await says()).length === 2)
  assert.equal((await says())[0], `main went on, so Pave brought pull request ${mine.number} onto it, as Dependabot did with its own`)

  // Somebody of Checkout goes on in this branch. From then on it is theirs.
  const { sha } = w.github.commit(REPO, { 'README.md': 'Sofia mends it\n' }, 'By hand', { branch: mine.head, by: 'sofia-marques' })
  w.github.commit(REPO, packages('4.0.0', '4.0.0')); dependabotAgain('4.0.0')
  await new Promise(done => setTimeout(done, 1000))
  assert.equal(head(), sha)
})

test('Dependabot closes its request before the agent has a place: nothing is to do, and nobody gets a page about it', async t => {
  const { w, dependabot, step, woken, repo, tasks, told } = await scene(t), program = await w.start(), theirs = dependabot(), task = await woken(program)
  theirs.state = 'closed'
  const said = await step(program, task, 'POST', 'begin', {})
  assert.deepEqual([said.status, said.body.message], [403, `Pull request ${theirs.number} is closed already, so nothing was to do.`])
  assert.deepEqual([(await program.pave.records.row(task.toUpperCase()))!.state, await tasks(program), repo().issues.find(one => one.number === theirs.number)!.comments], ['done', [], []])
  assert.deepEqual(await told(program.pave.records, task), ['asked', 'done'])
})

test('Somebody stops the agent while its task still waits for a place: no page says that it failed, and the same event wakes it again', async t => {
  const { w, dependabot, step, woken, repo, tasks, told } = await scene(t), program = await w.start(), { records } = program.pave, theirs = dependabot(), task = await woken(program), first = task.toUpperCase()
  await w.call(program, 'leila-haddad', 'POST', '/v1/agents/upkeep/pause', { reason: 'It goes over and over the same file' })
  await w.until('it ends', async () => (await records.row(first))!.state === 'done')
  assert.deepEqual([await told(records, task), await tasks(program), repo().issues.find(one => one.number === theirs.number)!.comments], [['asked', 'done'], [], []])
  assert.match(String((await records.entries(first)).at(-1)!.data.text), /^It never began: upkeep is paused by Leila Haddad: It goes over and over the same file\. Nothing was done/)
  assert.deepEqual(await wakeAgents(program.pave), [], 'not while it stands still')
  await w.call(program, 'leila-haddad', 'POST', '/v1/agents/upkeep/resume', {})
  await w.call(program, 'daniel-okafor', 'POST', '/v1/agents/upkeep/resume', {})
  const [second, ...more] = await wakeAgents(program.pave)
  assert.ok(second && second !== first && !more.length)
  assert.deepEqual(await wakeAgents(program.pave), [second], 'and once is enough')
  assert.equal((await step(program, second!.toLowerCase(), 'POST', 'begin', {})).status, 200)
})

test('Two pounds are gone: the next step gets no, and Pave ends the task when its program does not', async t => {
  const { w, dependabot, step, send, door, woken, tasks, repo } = await scene(t), program = await w.start(), theirs = dependabot(), task = await woken(program), cost = (millionths: number) => send(program, door, 'POST', `/v1/tasks/${task}/cost`, { millionths, calls: 1 })
  await step(program, task, 'POST', 'begin', {})
  await cost(1_999_999)
  assert.equal((await step(program, task, 'GET', 'files')).status, 200)
  await cost(2_000_000); await cost(5)
  const said = await step(program, task, 'GET', 'files')
  assert.deepEqual([said.status, said.body.message, said.body.limit], [403, 'The £2 of this task are used up.', '£2 a task'], 'a smaller sum that comes late changes nothing')
  await w.until('Pave ends it', async () => (await program.pave.records.entries(task.toUpperCase())).some(one => one.what === 'task-ended' && one.who === 'pave' && one.data.because === 'money'))
  assert.deepEqual(await tasks(program), [], 'its place is free')
  await w.until('the page', () => /did not manage it: The £2 of this task are used up\. Checkout takes over/.test(repo().issues.find(one => one.number === theirs.number)!.comments[0]?.body ?? ''))
})

test('Half an hour is over: no other step, whatever the program says about its time', async t => {
  const { w, dependabot, step, woken } = await scene(t), program = await w.start(), { sql } = program.pave.records
  dependabot()
  const task = await woken(program), record = task.toUpperCase()
  await step(program, task, 'POST', 'begin', {})
  const until = (await program.pave.records.entries(record)).find(one => one.what === 'task-began')!.data
  assert.equal(Date.parse(until.until) - Date.parse(until.began), 30 * 60_000)
  const real = Date.now
  t.after(() => { Date.now = real })
  Date.now = () => real() + 31 * 60_000
  // The pass is made and read with the same clock, so only the half hour is over.
  const said = await step(program, task, 'POST', 'change', MENDED)
  assert.deepEqual([said.status, said.body.message], [403, 'The 30 minutes of this task are over.'], JSON.stringify(said.body))
  await w.until('Pave ends it', async () => (await sql`select 1 from entries where record = ${record} and what = 'task-ended' and data->>'because' = 'time'`).length)
})

test('Somebody stops all agents in the middle of its work: its next step gets no within a second, and it still hands over what is there', async t => {
  const { w, dependabot, step, woken, tasks } = await scene(t), program = await w.start(), { records } = program.pave
  dependabot()
  const task = await woken(program)
  await step(program, task, 'POST', 'begin', {})
  assert.equal((await step(program, task, 'GET', 'files')).status, 200)
  const stop = await w.call(program, 'daniel-okafor', 'POST', '/v1/agents/all/pause', { reason: 'INC-231' }), at = Date.now(), said = await step(program, task, 'GET', 'files')
  assert.deepEqual([stop.status, said.status, said.body.message], [202, 403, 'upkeep is paused by Daniel Okafor: INC-231.'])
  assert.ok(Date.now() - at < 1000)
  assert.equal((await records.row(stop.body.record))!.state, 'open', 'it stands still when no task is in the middle of a step')
  assert.equal((await step(program, task, 'POST', 'change', MENDED)).status, 403)
  assert.equal((await step(program, task, 'POST', 'end', { ...END, how: 'stopped', because: 'refused', says: said.body.message })).status, 200)
  await w.until('it stands still', async () => (await records.row(stop.body.record))!.state === 'done')
  dependabot(APP, 'failure', 'Bump slow-pay from 1.0.0 to 2.0.0')
  assert.deepEqual([await wakeAgents(program.pave), await tasks(program)], [[], []], 'and nobody wakes it')
})

test('The same ask sent twice is done once, also when the answer got lost', async t => {
  const { w, dependabot, step, woken, repo, told } = await scene(t), program = await w.start(), { records } = program.pave
  dependabot()
  const task = await woken(program), key = `${task}-abcd1234-2`
  await step(program, task, 'POST', 'begin', {}, `${task}-abcd1234-1`)
  w.github.loses = { method: 'POST', path: /\/pulls$/ }                                  // the pull request is open, and Pave never hears of it
  assert.equal((await step(program, task, 'POST', 'change', MENDED, key)).status, 503)
  const said = await step(program, task, 'POST', 'change', MENDED, key), again = await step(program, task, 'POST', 'change', MENDED, key)
  assert.deepEqual([said.status, said.body, again.body], [200, { pullRequest: repo().pulls.at(-1)!.number, try: 1 }, said.body])
  assert.equal(repo().pulls.filter(one => one.by !== DEPENDABOT).length, 1)
  assert.equal((await told(records, task)).filter(what => what === 'handed-over').length, 1)
  assert.equal((await step(program, task, 'POST', 'change', { ...MENDED, title: 'Another one' }, key)).status, 409)
  const twice = await step(program, task, 'POST', 'begin', {})
  assert.deepEqual(twice.body.before, [{ title: MENDED.title, files: ['src/pay.ts'], checks: 'unread', says: '' }], 'a program that starts anew hears what was handed over')
})

test('A person mends it in the same branch: their work is never written over', async t => {
  const { w, dependabot, step, woken, repo } = await scene(t), program = await w.start()
  dependabot()
  const task = await woken(program), branch = `pave/${task.toUpperCase()}`
  await step(program, task, 'POST', 'begin', {}); await step(program, task, 'POST', 'change', MENDED)
  const theirs = w.github.commit(REPO, { 'src/pay.ts': '// by hand\n' }, 'By hand', { branch }), said = await step(program, task, 'POST', 'change', { title: 'Once more', files: [{ path: 'src/pay.ts', text: '// again\n' }] })
  assert.deepEqual([said.status, repo().refs.get(`heads/${branch}`)], [403, theirs.sha], said.body.message)
})

test('What an agent has earned counts, and not what its card once said', async t => {
  const { w, dependabot } = await scene(t), { pave } = w.pave()
  dependabot('payments'); w.github.commit('platform-agents', { 'upkeep/agent.yaml': card('upkeep', { levels: '{update-dependencies: {checkout: 3}}', ends: '2026-12-01' }) })
  dependabot()
  assert.deepEqual(await wakeAgents(pave), [], 'its last day is over, so it is woken nowhere, not even in practice')
})
