// Kills the real program in the middle of a task, right after each change at GitHub. The program of the task asks again with the same key, as `platform-agents/run/pave.ts` does.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { afterEachChange, what } from './killing.ts'
import { DEPENDABOT, END, MENDED, scene } from './task-scene.ts'

test('Killed after each change of a task: one commit, one pull request, one page, and no line twice', async t => {
  const { w, dependabot, checks, step, place, send, repo } = await scene(t), { records } = w.pave().pave, theirs = dependabot(), life = await w.lives(), killed = afterEachChange(w, life)
  const patient = async (method: string, path: string, body?: object, key?: string): Promise<any> => w.until(path, async () => { const said = await (path === 'tasks' ? send(life, place, 'GET', '/v1/tasks') : step(life, task, method, path, body, key)).catch(() => undefined); return said && said.status !== 503 ? said : undefined }, () => {}, 40)
  let task = ''
  task = (await w.until('a task', async () => (await patient('GET', 'tasks')).body.tasks[0], () => {}, 40)).task
  await patient('POST', 'begin', {}, 'life-1-ask-1')
  const made = await patient('POST', 'change', MENDED, 'life-1-ask-2')
  assert.deepEqual([made.status, made.body.try], [200, 1], JSON.stringify(made.body))
  checks('success')
  assert.equal((await patient('GET', 'checks')).body.state, 'green')
  assert.equal((await patient('POST', 'merge', { page: 'done' }, 'life-1-ask-3')).status, 202)
  assert.equal((await patient('POST', 'end', END, 'life-1-ask-4')).status, 200)
  const record = task.toUpperCase(), mine = repo().pulls.filter(one => one.by !== DEPENDABOT), page = () => repo().issues.find(one => one.number === mine[0]!.number)!.comments
  await w.until('a person can read it', async () => (await what(records, record)).includes('task-told'), () => {}, 40)
  assert.deepEqual([mine.length, page().length, repo().issues.find(one => one.number === theirs.number)!.comments.length], [1, 1, 0])
  assert.deepEqual(repo().commits.get(repo().refs.get(`heads/${mine[0]!.head}`)!)!.parents, [w.github.main('product-api-practice-letters').sha])
  assert.deepEqual(await what(records, record), ['asked', 'task-began', 'handed-over', 'checks', 'work-is-done', 'task-ended', 'task-told'])
  assert.equal((await records.sql`select record from records`).length, 1)
  assert.ok(life.kills >= 5, `killed ${life.kills} times: ${killed.join(', ')}`)
})
