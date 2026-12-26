// For the tests that kill the real program: when it is killed, how somebody asks again, and how the end has to look.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { broken, type Records } from '../records.ts'
import type { Life, World } from './world.ts'

const refunds = { name: 'refunds', team: 'checkout', type: 'api', language: 'node', purpose: 'Gives a customer their money back', tier: 'critical', data: 'confidential' }
const turn = (w: World) => () => { w.approve(); w.people(); w.deploy(); w.porthos() }
/** Kills the program right after each change, once for each: the work is done, and Pave never hears of it. `only`: at these changes. */
export function afterEachChange(w: World, life: Life, only = /./): string[] {
  const seen = new Set<string>(), killed: string[] = []
  w.github.changed = w.kube.changed = (method, path, body) => {
    const key = `${method} ${path} ${body}`.replace(/\b[0-9a-f]{40}\b/g, 'a commit')                 // a commit made again has another time, so another number
    if (seen.has(key) || !only.test(`${method} ${path}`) || /^\/repos\/[^/]+\/[^/]+\/deployments/.test(path)) return false     // what GitHub shows loses each answer in where.test.ts, without 30 more starts here
    seen.add(key); killed.push(`${method} ${path}`); life.kill()
    return true
  }
  return killed
}
/** Asks until there is an answer, always with the same key, as the command does. On a slow machine the program is killed many times before it even listens, so whoever asks has patience. */
export async function ask(w: World, life: Life, who: string, path: string, body: object): Promise<any> {
  for (const key = randomUUID(), end = Date.now() + 60_000; ;) {
    const said = await w.call(life, who, 'POST', path, body, { key }).catch(error => { if (Date.now() > end) throw error })
    if (said && said.status !== 503) return said
    await new Promise(done => setTimeout(done, 40))
  }
}
export const titles = (w: World, repository: string) => w.github.repo(repository).pulls.map(pull => `${pull.title}${pull.merged ? '' : ', not merged'}`)

export type Begun = { record: string; image: string }
/** Starts refunds and brings its first version to staging, whatever happens to the program meanwhile. */
export async function begins(w: World, life: Life): Promise<Begun> {
  const said = await ask(w, life, 'leila-haddad', '/v1/apps', refunds)
  assert.match(said.body.record, /^R-\d+$/, JSON.stringify(said.body))
  await w.until('the first files', () => w.github.repos.has('product-api-refunds') && w.github.file('product-api-refunds', 'app.yaml'), turn(w), 25)
  return { record: said.body.record, image: w.build('refunds', 'v1.0.0', { by: 'pavedroads-pave[bot]' }).image }
}
export const ended = (w: World, records: Records, kinds: string[], many: number) => w.until(`${kinds} end`, async () => { const rows = await records.sql`select state from records where ask in ${records.sql(kinds)}`; return rows.length >= many && rows.every(row => row.state !== 'open') }, turn(w), 40)
export const what = async (records: Records, record: string) => { const entries = await records.entries(record); assert.equal(broken(entries), undefined); return entries.map(entry => entry.what) }
/** Everything is there once: no second line, request, commit, page or word in the record. */
export async function once(w: World, records: Records, { record, image }: Begun): Promise<void> {
  assert.deepEqual([titles(w, 'company-org'), titles(w, 'platform-deployments')], [['refunds belongs to checkout'], ['Release refunds v1.0.0 to development', 'Release refunds v1.0.0 to staging']])
  assert.equal(w.github.file('company-org', 'repositories.yaml')!.match(/^product-api-refunds:/gm)!.length, 1)
  assert.equal(w.github.repo('product-api-refunds').commits.get(w.github.main('product-api-refunds').parents[0]!)!.parents.length, 0, 'one commit of starter code')
  assert.deepEqual(await what(records, record), ['asked', 'name-is-yours', 'repository-ready', 'first-files', 'runs', 'done'])
  // A number that was cut off in the middle is not used again, so there may be gaps. There is never a second record.
  const all = await records.sql<{ record: string; ask: string }[]>`select record, ask from records order by asked_at`
  assert.deepEqual(all.map(row => row.ask), ['create', 'image'])
  assert.deepEqual(await what(records, all[1]!.record), ['asked', 'proofs-count', 'asked-for-development', 'healthy', 'asked-for-staging', 'healthy', 'asked-porthos', 'ready', 'done'])
  // The one thing that may go out twice is the wish to Porthos to look. It looks at the image, and says the same again.
  assert.ok(w.github.repo('security-scanning').events.filter(event => event.payload.image === image).length <= 2)
}
