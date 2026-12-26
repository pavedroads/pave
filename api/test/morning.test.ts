// Alarms with their number, what is new in a version, and the morning list.
import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { cellOf, cellText, readApp } from '../cell.ts'
import { changesOf, names, whoDid } from '../changed.ts'
import { APPROVAL } from '../changes.ts'
import { morningBefore, yesFrom } from '../morning.ts'
import { appFile, world, type World } from './world.ts'

const OUTSIDE = 'pavedroads-pave-approval[bot]', PORTHOS = 'pavedroads-porthos[bot]', image = (letter: string) => `ghcr.io/pavedroads/refunds@sha256:${letter.repeat(64)}`
async function scene(t: TestContext) {
  const w = await world(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\nplatform-clusters: platform\n`, 'accounts.yaml': 'a-real-account: 12345678\nowen-price: 23456789\n' })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() }); w.github.addRepo('product-api-payments', {}); w.github.addRepo('product-api-payouts', {}); w.github.addRepo('platform-clusters', {}); if (!w.github.repos.has('security-scanning-results')) w.github.addRepo('security-scanning-results', {})
  const get = async (program: { port: number }, path: string, who = 'yuki-tanaka') => { const { status, body } = await w.call(program, who, 'GET', path); assert.equal(status, 200, JSON.stringify(body)); return body }
  const rings = (repository: string, what: string) => w.github.issue(repository, { title: `Alarm: ${what}`, labels: ['alarm'], by: OUTSIDE, body: `${what}.\n\nOn call: Chloe Dubois.\n\n<!-- pave-outside no-copy-ready production refunds -->` })
  return { w, get, rings }
}

test("An alarm's issue that was opened while Pave was off gets its number and its record once it is back, and never a second one", async t => {
  const { w, get, rings } = await scene(t), issue = rings('product-api-refunds', 'refunds-api: no copy is ready')
  rings('platform-clusters', 'No figures arrive from production: nobody answers there')
  w.github.issue('product-api-refunds', { title: 'Alarm: free money', labels: ['alarm'], by: 'a-stranger' })
  const first = await w.start(), numbered = () => /^Run record: (INC-\d+)$/m.exec(issue.body)?.[1]
  const number = await w.until('the issue has its number', numbered)
  assert.match(issue.body, /Run record: INC-\d+\n\n<!-- pave-outside no-copy-ready production refunds -->$/, 'the last line belongs to the program outside')
  const { alarms } = await get(first, '/v1/apps/refunds/objectives')
  assert.deepEqual(alarms.map((one: any) => [one.what, one.incident, one.over]), [['refunds-api: no copy is ready', number, undefined]], 'an issue of a stranger rings nowhere')
  assert.deepEqual([(await get(first, `/v1/records/${number}`)).app, (await get(first, `/v1/records/${number}`)).says], ['refunds', 'Alarm: refunds-api: no copy is ready'])
  await first.stop()
  const again = await w.start()
  issue.state = 'closed'; issue.closed = new Date().toISOString()
  await w.until('its record ends', async () => (await get(again, `/v1/records/${number}`)).state === 'done')
  assert.equal((await get(again, '/v1/apps/refunds/objectives')).alarms[0].over, issue.closed)
  assert.equal((await again.pave.records.sql`select 1 from records where ask = 'alarm'`).length, 2)
})

test("Marta's morning: what rings, what has a last day, which update waits and which merged by itself, and only that team sees it", async t => {
  const { w, get, rings } = await scene(t), program = await w.start(), alarm = rings('product-api-refunds', 'refunds-api: slower than promised')
  const finding = { kind: 'flaw', what: null, id: 'CVE-2026-1234', package: 'openssl', serious: true, attacked: false, fix: '3.5.2', lastDay: '2027-01-08', holds: [], images: { [`refunds@${'a'.repeat(12)}`]: { version: 'v1.0.0', holds: false, exception: null } } }
  for (const one of [finding, { ...finding, id: 'CVE-2026-9', package: 'glibc', fix: null, lastDay: null }]) w.github.issue('security-scanning-results', { title: 'A flaw', labels: ['finding'], by: PORTHOS, body: `A flaw\n\n<!-- for programs -->\n\`\`\`json\n${JSON.stringify(one)}\n\`\`\`` })      // the second has no fix yet, so no last day
  for (const [head, title] of [['one', 'Bump postgres from 3.4.10 to 3.4.11'], ['two', 'Bump jose from 6.3.0 to 6.3.1']] as const) { w.github.commit('product-api-refunds', { [head]: 'x' }, title, { branch: head, by: 'dependabot[bot]' }); w.github.open('product-api-refunds', { title, head, by: 'dependabot[bot]' }) }
  const merged = w.github.repo('product-api-refunds').pulls[1]!
  Object.assign(merged, { state: 'closed', merged: w.github.main('product-api-refunds').sha, updated: new Date().toISOString() })
  const { morning } = await get(program, '/v1/teams/checkout')
  assert.deepEqual(morning.list.map((one: any) => [one.kind, one.what, one.app]), [
    ['alarm', `${/INC-\d+/.exec(morning.list[0].what)![0]}: refunds-api: slower than promised`, 'refunds'], ['finding', 'CVE-2026-1234 in openssl, a serious flaw. Last day 8 January', 'refunds'],
    ['update', 'Bump postgres from 3.4.10 to 3.4.11', 'refunds'], ['merged', 'Bump jose from 6.3.0 to 6.3.1', 'refunds'],
  ])
  assert.deepEqual((await get(program, '/v1/teams/checkout', 'marta-nowak')).morning, { no: 'Only Checkout sees its morning list' })
  alarm.state = 'closed'; alarm.closed = new Date().toISOString(); merged.updated = '2026-12-01T09:00:00Z'
  assert.deepEqual((await get(program, '/v1/teams/checkout')).morning.list.map((one: any) => one.kind), ['finding', 'update'], 'what is over is gone from the list')
})

/** A finding as Porthos writes it down. `images`: each place that has it, with its own last day. */
const finds = (w: World, key: string, kind: string, images: Record<string, string | null | object>, more: object = {}) => w.github.issue('security-scanning-results', { title: key, labels: ['finding'], by: PORTHOS, body: `For people.\n\n<!-- for programs -->\n\`\`\`json\n${JSON.stringify({
  key, kind, what: null, id: null, package: null, serious: false, attacked: false, fix: null, lastDay: null, holds: [], exceptions: {}, ...more,
  images: Object.fromEntries(Object.entries(images).map(([name, one], i) => [name.startsWith('code/') ? name : `${name}@${String(i).repeat(12)}`, { version: '3.5.1', holds: false, exception: null, ...(typeof one === 'object' && one ? one : { fix: one && '3.5.2', lastDay: one }) }])),
})}\n\`\`\`\n` })

test("Tom's and Amara's morning: what is open in our own images and programs, one line for all that others made, and what only Security can answer. Nobody else sees it", async t => {
  const { w, get } = await scene(t), program = await w.start(), flaw = (id: string) => ({ id, package: 'openssl', serious: true }), list = async (team: string, who: string) => (await get(program, `/v1/teams/${team}`, who)).morning
  // The day of refunds comes first, and it is nothing to Platform.
  const late = finds(w, 'CVE-2026-1 openssl', 'flaw', { refunds: '2027-01-02', 'images/node-26': '2027-01-12', 'images/java-25': '2027-01-08' }, { ...flaw('CVE-2026-1'), lastDay: '2027-01-02' }), used = finds(w, 'CVE-2026-2 openssl', 'flaw', { people: { fix: '3.5.2', lastDay: null, attacked: true, holds: true } }, { ...flaw('CVE-2026-2'), attacked: true })
  // The program that asks for each yes belongs to Security. Platform reads only that `portal` has it too.
  const both = finds(w, 'CVE-2026-5 openssl', 'flaw', { 'pave-approval': '2027-01-05', portal: '2027-01-15' }, { ...flaw('CVE-2026-5'), lastDay: '2027-01-05' })
  finds(w, 'CVE-2026-3 openssl', 'flaw', { payments: '2027-01-02' }, flaw('CVE-2026-3')); finds(w, 'CVE-2026-4 openssl', 'flaw', { 'images/node-26': null }, flaw('CVE-2026-4'))      // of one app, and without a fix yet
  for (const [image, attacked] of [['quay.io/keycloak/keycloak', false], ['quay.io/cilium/cilium', true], ['docker.io/library/registry', false]] as const) finds(w, `others ${image}`, 'others', { [`${image}:1.2.3`]: {} }, { what: image, serious: true, attacked, team: 'platform' })
  finds(w, 'blind others', 'blind', { 'ghcr.io/somebody/else:7': {}, 'ghcr.io/somebody/more:7': {} }, { team: 'platform' })
  const proof = finds(w, 'proof refunds', 'proof', { refunds: { holds: true } }), key = finds(w, 'key code/platform-clusters github-token 1a2b', 'key', {}, { what: 'github-token', at: 'old/notes.md:7 in commit 1a2b3c' }), app = finds(w, 'key code/product-api-refunds aws-key 3c4d', 'key', {}, { what: 'aws-key' })
  finds(w, 'CVE-2026-6 openssl', 'flaw', { portal: '2027-01-03', 'pave-approval': '2027-01-03' }, flaw('CVE-2026-6')).by = 'a-stranger'      // only Porthos can say what it found
  const base = finds(w, 'blocked base node-26', 'blocked', { 'images/node-26': { holds: true } }, { what: 'base' }), moved = finds(w, 'moved pave 111111111111', 'moved', { pave: {} }, { what: 'sha256:22' }), blind = finds(w, 'blind code', 'blind', { 'code/platform-clusters': {}, 'code/ledger': {} })

  const link = ({ number }: { number: number }) => `https://github.com/pavedroads/security-scanning-results/issues/${number}`, lines = async (team: string, who: string) => (await list(team, who)).list.map((one: any) => [one.app, one.what, one.link])
  assert.deepEqual(await lines('platform', 'tom-fischer'), [
    [undefined, 'people: CVE-2026-2 in openssl, and attackers use it. Nothing new goes live with it', link(used)],
    [undefined, '3 images that others made need a newer version, and attackers use a flaw in 1 of them. 2 could not be looked at', 'https://github.com/pavedroads/security-scanning-results/issues?q=is%3Aopen+label%3Aplatform'],
    [undefined, 'images/java-25 and images/node-26: CVE-2026-1 in openssl, a serious flaw. Last day 8 January', link(late)],
    [undefined, 'portal: CVE-2026-5 in openssl, a serious flaw. Last day 15 January', link(both)],
  ])
  const [first, ...answers] = await lines('security', 'amara-nwosu')
  assert.deepEqual(first, [undefined, 'pave-approval: CVE-2026-5 in openssl, a serious flaw. Last day 5 January', link(both)])
  assert.deepEqual(new Set(answers), new Set([
    ['refunds', 'nobody can prove where the image comes from', link(proof)], [undefined, 'images/node-26: Security blocked it', link(base)], [undefined, 'pave: its name leads to another image now', link(moved)],
    [undefined, 'platform-clusters: a key or a password lies in the code: github-token', link(key)], ['refunds', 'a key or a password lies in the code: aws-key', link(app)], [undefined, 'Porthos could not look for keys everywhere: platform-clusters and ledger', link(blind)],
  ]))
  assert.deepEqual([await list('platform', 'leila-haddad'), await list('security', 'tom-fischer')], [{ no: 'Only Platform sees its morning list' }, { no: 'Only Security sees its morning list' }])
  assert.deepEqual((await lines('checkout', 'yuki-tanaka')).map(([app]: string[]) => app), ['payments', 'refunds'], 'a team with apps reads what it read before')
})

test("Whose yes a request waits for: each on its own, never one long name", () => {
  assert.deepEqual(yesFrom('a yes from Security and from Sofia or Yuki'), ['Security', 'Sofia or Yuki'])
  assert.deepEqual(yesFrom('a yes from Sofia'), ['Sofia'])
})

test('On a Monday the list goes back to Friday morning', () => {
  assert.equal(new Date(morningBefore(Date.parse('2027-01-11T10:00:00Z'))).toISOString(), '2027-01-08T09:00:00.000Z')
  assert.equal(new Date(morningBefore(Date.parse('2027-01-11T08:00:00Z'))).toISOString(), '2027-01-07T09:00:00.000Z', 'before nine it is still the list of Friday')
  assert.equal(new Date(morningBefore(Date.parse('2027-06-09T12:00:00Z'))).toISOString(), '2027-06-08T08:00:00.000Z', 'nine in London, in summer too')
})

test('What is new in the next version, who wrote it and who read it, and no door for a yes after the yes', async t => {
  const { w, get } = await scene(t), old = w.github.main('product-api-refunds').sha, file = appFile()
  const pull = (() => { w.github.commit('product-api-refunds', { a: '1' }, 'x', { branch: 'more' }); return w.github.open('product-api-refunds', { title: 'Send money back in two parts', head: 'more' }) })()
  // The yes is given on the approval page, so GitHub's own list of reviews stays empty.
  w.github.check('product-api-refunds', w.github.repo('product-api-refunds').refs.get('heads/more') ?? w.github.repo('product-api-refunds').refs.get('more')!, 'approval', 'neutral', APPROVAL.app, { output: { title: 'Rehearsal: Leila wrote it. Owen read the rest, Yuki read the line that opens api to partner/card-processor (reply).', summary: '' } })
  w.github.commit('product-api-refunds', { a: '1' }, `Send money back in two parts (#${pull.number})\n\nMore about it`)
  const cell = cellOf({ app: readApp(file), environment: 'production', version: 'v1.0.0', image: image('a'), record: 'R-1', versions: { api: '3.1.0' } }), body = (letter: string, commit: string) => `The change (#1; Rehearsal: Leila wrote it. Owen read the rest, Yuki read the line that opens api to partner/card-processor (reply).)\n\nImage: ${image(letter)}\nCommit: ${commit}\n`
  w.github.commit('platform-deployments', { 'apps/refunds/production.yaml': cellText(cell) }); w.kube.wish(cell); w.kube.healthy('refunds', 'production')
  const release = (id: number, version: string, letter: string, commit: string, draft: boolean) => ({ id, tag_name: version, name: version, body: `${body(letter, commit)}${draft ? '' : 'Run record: R-1\n'}`, draft, prerelease: false, target_commitish: 'main', published_at: draft ? null : '2026-12-20T10:00:00Z' })
  w.github.repo('product-api-refunds').releases.push(release(2, 'v1.1.0', 'b', w.github.main('product-api-refunds').sha, true) as any, release(1, 'v1.0.0', 'a', old, false) as any)
  const program = await w.start(), { next, versions } = await get(program, '/v1/apps/refunds/releases')
  assert.deepEqual(next.changes, [{ what: 'Send money back in two parts', wrote: 'Leila Haddad (rehearsal)', read: 'Owen Price (rehearsal), Yuki Tanaka (rehearsal)', change: `https://github.com/pavedroads/product-api-refunds/pull/${pull.number}` }])
  assert.deepEqual([versions[0].version, versions[0].word, versions[0].what, versions[0].read], ['v1.0.0', 'Latest', 'The change', undefined], 'the title alone: who read it has a place of its own')

  const { sql } = program.pave.records, waits = 'a yes from Sofia Marques or Yuki Tanaka'
  // Who wrote it comes from the changes. The accounts in the run record count only when nobody knows a change.
  await program.pave.records.begin({ ask: 'release', app: 'refunds', team: 'checkout', person: 'leila-haddad', what: { version: 'v1.0.0', wrote: ['pave', 'org-admin'] }, caller: 'leila-haddad', key: 'first', steps: [] } as any)
  assert.equal((await get(program, '/v1/apps/refunds/releases')).versions[0].wrote, 'a-real-account')
  await sql`update records set state = 'done', ended_at = now()`
  const { record } = await program.pave.records.begin({ ask: 'release', app: 'refunds', team: 'checkout', person: 'leila-haddad', what: { version: 'v1.1.0', image: image('b'), commit: w.github.main('product-api-refunds').sha }, caller: 'leila-haddad', key: 'k', steps: [{ name: 'production', input: { waits } }] })
  await sql`update steps set not_before = now() + interval '1 hour', result = ${sql.json({ for: waits })} where record = ${record}`
  const during = async () => (await get(program, '/v1/apps/refunds/releases')).next
  assert.deepEqual([(await during()).says, (await during()).yes], [`Waits for ${waits}`, program.pave.yesPage(record)])
  await program.pave.records.say(record, 'sofia-marques', 'agreed', {})
  assert.deepEqual([(await during()).yes, (await get(program, `/v1/records/${record}`)).yes], [undefined, undefined])
  await sql`update steps set name = 'calls', result = ${sql.json({ for: 'v1.1.0 gets 10 of 100 calls' })} where record = ${record}`
  assert.equal((await during()).says, 'v1.1.0 gets 10 of 100 calls')
})

test('Who wrote and who read a change, in the words of the approval page', async t => {
  const { w } = await scene(t), program = await w.start(), org = await program.pave.org()
  for (const [title, wrote, read] of [
    ['Leila wrote it. Owen read the rest, Yuki read the line that opens api to partner/card-processor (reply).', 'Leila Haddad', 'Owen Price, Yuki Tanaka'],
    ['Rehearsal: Leila and Owen wrote it, Yuki read it.', 'Leila Haddad (rehearsal), Owen Price (rehearsal)', 'Yuki Tanaka (rehearsal)'],
    ['a-real-account wrote it, owen-price read it.', 'a-real-account', 'owen-price'], ['a-real-account wrote it, a-real-account said yes. No second person.', 'a-real-account', ''],
    ['Pave asked for it. No yes is needed.', 'Pave', ''], ['Somebody from outside wrote it. Yuki or Owen can say yes.', '', ''], ['', '', ''],
  ] as const) { const said = whoDid(org, title); assert.deepEqual([said.wrote.join(', '), said.read.join(', ')], [wrote, read], title) }
})

test('A first version: the starter code comes from no person, and the last change is the release, also while it is closed', async t => {
  const { w, get } = await scene(t), image = (letter: string) => `ghcr.io/pavedroads/refunds@sha256:${letter.repeat(64)}`
  w.github.commit('product-api-refunds', { b: '1' }, 'Start refunds\n\nRun record: R-1', { by: 'pavedroads-pave[bot]' }); const to = w.github.commit('product-api-refunds', { c: '1' }, 'Give a customer their money back')
  const cell = cellOf({ app: readApp(appFile()), environment: 'production', version: 'v1.0.0', image: image('a'), record: 'R-1', versions: { api: '3.1.0' } })
  w.github.commit('platform-deployments', { 'apps/refunds/production.yaml': cellText(cell) }); w.kube.wish(cell); w.kube.healthy('refunds', 'production')
  w.github.repo('product-api-refunds').releases.push({ id: 1, tag_name: 'v1.0.0', name: 'v1.0.0', body: `Give a customer their money back\n\nImage: ${image('a')}\nCommit: ${typeof to === 'string' ? to : w.github.main('product-api-refunds').sha}\nRun record: R-2\n`, draft: false, prerelease: false, target_commitish: 'main', published_at: '2026-12-20T10:00:00Z' } as any)
  const program = await w.start(), { records } = program.pave
  const begin = async (ask: string, what: object, person: string) => (await records.begin({ ask, app: 'refunds', team: 'checkout', person, what, caller: person, key: ask, steps: [{ name: 'x', input: {} }] } as any)).record
  const made = await begin('create', {}, 'leila-haddad')
  await records.sql`update records set state = 'done', ended_at = now() - interval '2 hours' where record = ${made}`; await records.sql`update steps set not_before = now() + interval '1 hour'`
  assert.equal((await get(program, '/v1/apps/refunds')).lastChange.record, made)
  const asked = await begin('release', { version: 'v1.0.0', image: image('a'), wrote: ['a-real-account'] }, 'leila-haddad')
  await records.sql`update steps set not_before = now() + interval '1 hour'`
  assert.equal((await get(program, '/v1/apps/refunds')).lastChange.record, made, 'asked for, and not there yet')
  await records.say(asked, 'pave', 'published', { version: 'v1.0.0' })
  const { lastChange } = await get(program, '/v1/apps/refunds')
  assert.deepEqual([lastChange.version, lastChange.record, lastChange.asked], ['v1.0.0', asked, 'Leila Haddad'])
  const news = await changesOf(program.pave, await program.pave.org(), 'refunds', undefined, w.github.main('product-api-refunds').sha)
  assert.deepEqual(news.slice(0, 2).map(one => [one.what, one.wrote]), [['Give a customer their money back', 'a-real-account'], ['The starter code', undefined]])
  assert.equal(names(news, 'wrote'), 'a-real-account', 'and neither Pave nor the App that made the repository')
})
