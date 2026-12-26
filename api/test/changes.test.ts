import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { StandInGitHub, standInKeyService } from '../../test/github.ts'
import { APPROVAL, bring, type Change } from '../changes.ts'
import { GitHub, Silent, keyService } from '../github.ts'
import { End, type Job, type Turn } from '../steps.ts'

async function scene(t: TestContext) {
  const world = await new StandInGitHub().listen(), app = world.addApp(6385407, 'pavedroads-pave', { contents: 'write', pull_requests: 'write', checks: 'read' }), keys = await standInKeyService(app)
  t.after(() => Promise.all([world.close(), keys.close()]))
  world.addRepo('company-org', { 'repositories.yaml': 'platform-cli: platform\n' })
  world.rule = { check: APPROVAL.check, app: APPROVAL.app }
  const github = new GitHub({ app: app.number, sign: keyService(keys.url, 'pave', async () => 'let-me-sign'), url: world.url }), repo = world.repo('company-org')
  const said: any[] = [], job = (record: string) => ({ record, say: (...one: any[]) => { said.push(one) } }) as unknown as Job
  const line = (name: string): Change => ({
    repository: 'company-org', title: `${name} belongs to checkout`, text: ['Asked by Leila Haddad.'],
    files: async main => ({ 'repositories.yaml': `${(await main('repositories.yaml'))!.replace(new RegExp(`^product-api-${name}: .*\\n`, 'm'), '')}product-api-${name}: checkout\n` }),
  })
  const approve = () => { for (const pull of repo.pulls) if (pull.state === 'open') world.check('company-org', world.headOf(repo, pull), APPROVAL.check, 'success', APPROVAL.app) }
  return { world, github, repo, job, line, approve, said }
}

test('one pull request, merged only with the check of pave-approval on exactly this commit', async t => {
  const { world, github, repo, job, line, approve } = await scene(t), turn = () => bring(github, job('R-1001'), line('refunds'))
  assert.equal('wait' in await turn(), true)
  world.check('company-org', world.headOf(repo, repo.pulls[0]!), APPROVAL.check, 'success')                 // a workflow of somebody calls itself `approval`
  assert.equal('wait' in await turn(), true, 'only the App pave-approval counts')
  assert.equal(repo.pulls.length, 1)
  assert.match(repo.pulls[0]!.body, /Asked by Leila Haddad\.\n\nRun record: R-1001$/)
  approve()
  world.commit('company-org', { 'README.md': 'something else' }, 'One more', { branch: 'pave/R-1001' })
  approve()
  assert.match((await turn() as any).for, /again/, 'somebody added a commit: Pave merges only what Pave wrote')
  assert.equal(world.file('company-org', 'repositories.yaml'), 'platform-cli: platform\n')
  await turn(); approve()
  const done = await turn() as { done: any }
  assert.equal(done.done.commit, world.main('company-org').sha)
  assert.equal(repo.refs.has('heads/pave/R-1001'), false, 'the branch is gone')
  assert.deepEqual((await turn() as any).done, done.done, 'asked again it is the same')
  assert.match(world.main('company-org').message, /^refunds belongs to checkout \(#2\)/)
})

test('two asks change the same file: the second one is made again on top of the first', async t => {
  const { world, github, repo, job, line, approve } = await scene(t), one = () => bring(github, job('R-1001'), line('refunds')), two = () => bring(github, job('R-1002'), line('fees'))
  await one(); await two(); approve()
  assert.equal('done' in await one(), true)
  assert.match((await two() as any).for, /moved on/)
  await two(); approve()
  assert.equal('done' in await two(), true)
  assert.equal(world.file('company-org', 'repositories.yaml'), 'platform-cli: platform\nproduct-api-refunds: checkout\nproduct-api-fees: checkout\n')
  assert.deepEqual(repo.pulls.map(p => [p.title, p.merged !== null]), [['refunds belongs to checkout', true], ['fees belongs to checkout (too old)', false], ['fees belongs to checkout', true]])
})

test('A check on our own change is red: written anew when main moved, three times at most, and then somebody has to look', async t => {
  const { world, github, repo, job, line, approve } = await scene(t), turn = () => bring(github, job('R-1001'), line('refunds')) as Promise<any>
  world.rule = { ...world.rule!, also: ['tool / check'] }
  const red = () => { const pull = repo.pulls.at(-1)!; assert.equal(pull.state, 'open'); world.check('company-org', world.headOf(repo, pull), 'tool / check', 'failure') }
  await turn(); red(); approve()
  assert.equal((await turn()).for, 'Platform, because the check "tool / check" on pull request 1 in company-org is red', 'main did not move, so the same would come out again')
  assert.equal(repo.pulls.length, 1)
  for (const n of [1, 2, 3]) {
    world.commit('company-org', { 'README.md': `something else, ${n}` })
    assert.match((await turn()).for, /moved on/)
    await turn(); red(); approve()
  }
  world.commit('company-org', { 'README.md': 'and once more' })
  assert.deepEqual((await turn()).keep.red, 'tool / check')
  assert.deepEqual(repo.pulls.map(pull => `${pull.title}, ${pull.state}`), [...Array(3).fill('refunds belongs to checkout (a check was red), closed'), 'refunds belongs to checkout, open'])
  // Somebody mended the check and ran it again: it goes on by itself, also when another check is red that GitHub does not need.
  world.check('company-org', world.headOf(repo, repo.pulls.at(-1)!), 'say', 'failure')
  world.check('company-org', world.headOf(repo, repo.pulls.at(-1)!), 'tool / check', 'success')
  repo.checks.splice(repo.checks.findLastIndex(check => check.name === 'tool / check' && check.conclusion === 'failure'), 1)
  assert.equal('done' in await turn(), true)
})

// Seen on 25 December 2026: one 503 made the check of a release to staging red. Nobody started it again, and the status named no reason.
test('GitHub did not answer the check itself: the same change comes again, three times at most, and the status says that nothing is wrong with it', async t => {
  const { world, github, repo, job, line, approve, said } = await scene(t), turn = () => bring(github, job('R-1001'), line('refunds')) as Promise<any>, name = 'repository / check'
  world.rule = { ...world.rule!, also: [name] }
  const end = { title: '', message: 'Process completed with exit code 2.' }, silent = { title: 'Could not be checked', message: 'our kinds of file: We could not read pavedroads/product-api-practice-letters: GitHub answered 503. It is not you. Try again in a minute. This is not your mistake. Start the run again.' }
  const says = (conclusion: string, ...annotations: { title: string; message: string }[]) => world.check('company-org', world.headOf(repo, repo.pulls.at(-1)!), name, conclusion, undefined, { annotations })
  const once = 'GitHub, which did not answer the check "repository / check". Nothing is wrong with the change. Pave asks once more in a minute'
  await turn(); says('failure', end, silent)
  assert.deepEqual(await turn(), { wait: 60, for: once })
  assert.deepEqual(said, [['pave', 'waits', { for: once }]], 'it stands in the record')
  await turn(); says('success'); approve()
  assert.equal('done' in await turn(), true)
  assert.deepEqual(repo.pulls.map(pull => [pull.title, pull.merged !== null]), [['refunds belongs to checkout (GitHub did not answer the check)', false], ['refunds belongs to checkout', true]])

  const other = () => bring(github, job('R-1002'), line('fees')) as Promise<any>
  for (const _ of [1, 2, 3]) { await other(); says('failure', silent, end); assert.equal((await other()).for, once) }
  await other(); says('failure', silent, end)
  const last = await other()
  assert.equal(last.for, `Platform, because GitHub did not answer the check "repository / check" on pull request ${repo.pulls.at(-1)!.number} in company-org, 4 times in a row. Nothing is wrong with the change`)
  assert.equal(last.keep.red, name, 'so Platform gets an alarm')
})

// Seen on 25 December 2026: GitHub writes no check at all when the shared file that `ci.yml` calls is not there. The change would have waited for ever.
test('No check can start there: the change waits in peace, and comes again as soon as main has moved', async t => {
  const { world, github, repo, job, line, approve, said } = await scene(t), turn = () => bring(github, job('R-1001'), line('refunds')) as Promise<any>
  const breaks = () => world.run('company-org', { head: world.headOf(repo, repo.pulls.at(-1)!), event: 'pull_request', conclusion: 'startup_failure' })
  await turn(); breaks()
  for (const _ of [1, 2]) assert.deepEqual(await turn(), { wait: 60, for: 'Platform, because no check can start in company-org right now. Nothing is wrong with the change. Pave asks again by itself once that is mended', keep: { number: 1, sha: world.headOf(repo, repo.pulls[0]!) } }, 'and no `red`, so nobody is called')
  assert.deepEqual([repo.pulls.length, said], [1, []])
  world.commit('company-org', { '.github/workflows/ci.yml': 'mended' })
  assert.match((await turn()).for, /moved on/)
  await turn(); approve()
  assert.equal('done' in await turn(), true)
  assert.deepEqual(repo.pulls.map(pull => [pull.title, pull.merged !== null]), [['refunds belongs to checkout (no check could start)', false], ['refunds belongs to checkout', true]])
})

test('A check found something and could not read the rest: the status says what is wrong, on one line', async t => {
  const { world, github, repo, job, line } = await scene(t), turn = () => bring(github, job('R-1001'), line('refunds')) as Promise<any>
  await turn()
  world.check('company-org', world.headOf(repo, repo.pulls[0]!), 'repository / check', 'failure', undefined, { annotations: [{ title: 'Private', message: 'repositories.yaml:3: this line\n\u001b[31mnames a machine of ours. https://github.com/pavedroads/platform-workflows/blob/main/docs/check.md#private' }, { title: 'Could not be checked', message: 'links: GitHub answered 503' }] })
  assert.equal((await turn()).for, 'Platform, because the check "repository / check" on pull request 1 in company-org is red: repositories.yaml:3: this line [31mnames a machine of ours')
  assert.equal(repo.pulls.length, 1)
})

test('main has it already: nothing is opened. Somebody closed it: the ask ends', async t => {
  const { world, github, repo, job, line } = await scene(t)
  world.commit('company-org', { 'repositories.yaml': 'platform-cli: platform\nproduct-api-refunds: checkout\n' })
  assert.equal((await bring(github, job('R-1001'), line('refunds')) as any).done.nothing, true)
  assert.equal(repo.pulls.length, 0)
  await bring(github, job('R-1002'), line('fees'))
  repo.pulls[0]!.state = 'closed'
  await assert.rejects(bring(github, job('R-1002'), line('fees')), (error: any) => error instanceof End && error.state === 'refused')
})

test('GitHub does the work and the answer gets lost, at each call: there is one pull request and one commit', async t => {
  const calls: [string, RegExp][] = [['POST', /git\/trees$/], ['POST', /git\/commits$/], ['POST', /git\/refs$/], ['POST', /pulls$/], ['PUT', /merge$/], ['DELETE', /git\/refs/], ['POST', /access_tokens$/]]
  for (const [method, path] of calls) {
    const { world, github, repo, job, line, approve } = await scene(t)
    world.loses = { method, path }
    let lost = 0, turn: Turn | undefined
    for (let i = 0; i < 12 && !(turn && 'done' in turn); i++) {
      try { turn = await bring(github, job('R-1001'), line('refunds')) } catch (error) { assert.ok(error instanceof Silent, String(error)); lost++ }
      approve()
    }
    assert.equal(lost, 1, `${method} ${path}`)
    assert.ok(turn && 'done' in turn)
    assert.equal(repo.pulls.length, 1, `${method} ${path}`)
    assert.equal(world.file('company-org', 'repositories.yaml'), 'platform-cli: platform\nproduct-api-refunds: checkout\n')
    assert.deepEqual([...repo.refs.keys()], ['heads/main'])
    assert.equal(world.main('company-org').parents.length, 1)
  }
})
