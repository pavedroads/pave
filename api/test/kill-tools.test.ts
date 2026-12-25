// Kills the real program while a version of a tool is signed, compared, agreed to and brought out.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { afterEachChange, ask, what } from './killing.ts'
import { tool } from './tool-build.ts'
import { world } from './world.ts'

test('Killed after each change: one build, one tag, one version, one pull request for each place that uses it', async t => {
  const w = await world(t), it = tool(w, 'platform-workflows'), commit = w.github.main('platform-workflows').sha, life = await w.lives(), { records } = w.pave().pave, killed = afterEachChange(w, life)
  it.slow = 2                                                                                    // so Pave is back, and looks twice, before it can see that the build runs
  const { body: { record } } = await ask(w, life, 'mateo-ruiz', '/v1/releases', { app: 'platform-workflows' }), entries = () => records.entries(record)
  await w.until('it is compared', async () => (await entries()).some(entry => entry.what === 'compared'), () => it.turn(), 40)
  const waits = async () => (await records.sql`select 1 from steps where record = ${record} and name = 'looked-at' and state = 'done'`).length > 0
  await w.until('it waits for the yes', waits, undefined, 25)
  assert.equal(it.draft().draft, true, 'nothing comes out before the yes, however often it is killed')
  await ask(w, life, 'pave-approval', '/v1/approval/answers', { record, answer: 'yes', by: ['tom-fischer'], note: 'no second person', commit })
  await w.until('it ends', async () => (await records.row(record))!.state === 'done', () => it.turn(), 40)
  await w.until('Security and the golden paths get their pull requests', () => w.github.repo('security-guardrails').pulls.length > 0 && w.github.repo('platform-golden-paths').pulls.length > 0, undefined, 25)

  assert.deepEqual(await what(records, record), ['asked', 'signed', 'compared', 'agreed', 'published', 'told-users', 'done'])
  assert.deepEqual([it.builds, it.repo.events.length], [1, 1], 'one build')
  assert.deepEqual([...it.repo.refs].filter(([ref]) => ref.startsWith('tags/')).map(([ref, at]) => [ref, at === commit]), [['tags/v1.0.0', false], ['tags/v1.0.1', true]])
  assert.deepEqual(it.repo.releases.map(one => [one.tag_name, one.draft]), [['v1.0.1', false], ['v1.0.0', false]])
  assert.equal(it.draft().body.match(/^Agreed: Tom Fischer, no second person$/gm)!.length, 1)
  assert.deepEqual(['security-guardrails', 'platform-golden-paths'].map(name => w.github.repo(name).pulls.map(pull => [pull.title, pull.state])), [[['Let platform-workflows v1.0.1 count', 'open']], [['Give apps their types with platform-workflows v1.0.1', 'open']]])
  assert.equal((await records.sql`select 1 from records where ask = 'take-version'`).length, 2)
  assert.ok(killed.length >= 7, `killed ${killed.length} times: ${killed.join(', ')}`)
})
