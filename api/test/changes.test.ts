import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { StandInGitHub, standInKeyService } from '../../test/github.ts'
import { APPROVAL, bring, type Change } from '../changes.ts'
import { GitHub, Silent, keyService } from '../github.ts'
import { End, type Job, type Turn } from '../steps.ts'

async function scene(t: TestContext) {
  const world = await new StandInGitHub().listen(), app = world.addApp(6385407, 'pavedroads-pave', { contents: 'write', pull_requests: 'write', checks: 'read' }), keys = await standInKeyService(app)
  t.after(() => Promise.all([world.close(), keys.close()]))
  world.addRepo('org', { 'repositories.yaml': 'pave: platform\n' })
  world.rule = { check: APPROVAL.check, app: APPROVAL.app }
  const github = new GitHub({ app: app.number, sign: keyService(keys.url, 'pave', async () => 'let-me-sign'), url: world.url }), repo = world.repo('org')
  const job = (record: string) => ({ record }) as Job
  const line = (name: string): Change => ({
    repository: 'org', title: `${name} belongs to checkout`, text: ['Asked by Leila Haddad.'],
    files: async main => ({ 'repositories.yaml': `${(await main('repositories.yaml'))!.replace(new RegExp(`^${name}: .*\\n`, 'm'), '')}${name}: checkout\n` }),
  })
  const approve = () => { for (const pull of repo.pulls) if (pull.state === 'open') world.check('org', world.headOf(repo, pull), APPROVAL.check, 'success', APPROVAL.app) }
  return { world, github, repo, job, line, approve }
}

test('one pull request, merged only with the check of pave-approval on exactly this commit', async t => {
  const { world, github, repo, job, line, approve } = await scene(t), turn = () => bring(github, job('R-1001'), line('refunds'))
  assert.equal('wait' in await turn(), true)
  world.check('org', world.headOf(repo, repo.pulls[0]!), APPROVAL.check, 'success')                 // a workflow of somebody calls itself `approval`
  assert.equal('wait' in await turn(), true, 'only the App pave-approval counts')
  assert.equal(repo.pulls.length, 1)
  assert.match(repo.pulls[0]!.body, /Asked by Leila Haddad\.\n\nRun record: R-1001$/)
  approve()
  world.commit('org', { 'README.md': 'something else' }, 'One more', { branch: 'pave/R-1001' })
  approve()
  assert.match((await turn() as any).for, /again/, 'somebody added a commit: Pave merges only what Pave wrote')
  assert.equal(world.file('org', 'repositories.yaml'), 'pave: platform\n')
  await turn(); approve()
  const done = await turn() as { done: any }
  assert.equal(done.done.commit, world.main('org').sha)
  assert.equal(repo.refs.has('heads/pave/R-1001'), false, 'the branch is gone')
  assert.deepEqual((await turn() as any).done, done.done, 'asked again it is the same')
  assert.match(world.main('org').message, /^refunds belongs to checkout \(#2\)/)
})

test('two asks change the same file: the second one is made again on top of the first', async t => {
  const { world, github, repo, job, line, approve } = await scene(t), one = () => bring(github, job('R-1001'), line('refunds')), two = () => bring(github, job('R-1002'), line('fees'))
  await one(); await two(); approve()
  assert.equal('done' in await one(), true)
  assert.match((await two() as any).for, /moved on/)
  await two(); approve()
  assert.equal('done' in await two(), true)
  assert.equal(world.file('org', 'repositories.yaml'), 'pave: platform\nrefunds: checkout\nfees: checkout\n')
  assert.deepEqual(repo.pulls.map(p => [p.title, p.merged !== null]), [['refunds belongs to checkout', true], ['fees belongs to checkout (too old)', false], ['fees belongs to checkout', true]])
})

test('A check on our own change is red: written anew when main moved, three times at most, and then somebody has to look', async t => {
  const { world, github, repo, job, line, approve } = await scene(t), turn = () => bring(github, job('R-1001'), line('refunds')) as Promise<any>
  world.rule = { ...world.rule!, also: ['tool / check'] }
  const red = () => { const pull = repo.pulls.at(-1)!; assert.equal(pull.state, 'open'); world.check('org', world.headOf(repo, pull), 'tool / check', 'failure') }
  await turn(); red(); approve()
  assert.equal((await turn()).for, 'Platform, because the check "tool / check" on pull request 1 in org is red', 'main did not move, so the same would come out again')
  assert.equal(repo.pulls.length, 1)
  for (const n of [1, 2, 3]) {
    world.commit('org', { 'README.md': `something else, ${n}` })
    assert.match((await turn()).for, /moved on/)
    await turn(); red(); approve()
  }
  world.commit('org', { 'README.md': 'and once more' })
  assert.deepEqual((await turn()).keep.red, 'tool / check')
  assert.deepEqual(repo.pulls.map(pull => `${pull.title}, ${pull.state}`), [...Array(3).fill('refunds belongs to checkout (a check was red), closed'), 'refunds belongs to checkout, open'])
  // Somebody mended the check and ran it again: it goes on by itself, also when another check is red that GitHub does not need.
  world.check('org', world.headOf(repo, repo.pulls.at(-1)!), 'say', 'failure')
  world.check('org', world.headOf(repo, repo.pulls.at(-1)!), 'tool / check', 'success')
  repo.checks.splice(repo.checks.findLastIndex(check => check.name === 'tool / check' && check.conclusion === 'failure'), 1)
  assert.equal('done' in await turn(), true)
})

test('main has it already: nothing is opened. Somebody closed it: the ask ends', async t => {
  const { world, github, repo, job, line } = await scene(t)
  world.commit('org', { 'repositories.yaml': 'pave: platform\nrefunds: checkout\n' })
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
    assert.equal(world.file('org', 'repositories.yaml'), 'pave: platform\nrefunds: checkout\n')
    assert.deepEqual([...repo.refs.keys()], ['heads/main'])
    assert.equal(world.main('org').parents.length, 1)
  }
})
