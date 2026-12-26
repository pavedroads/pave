import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { lookAtTroubles } from '../clock.ts'
import { appFile } from './company.ts'
import { world, type World } from './world.ts'

/** Porthos names an image by the place where it lies at GitHub: under the name of its repository. */
const BOT = 'pavedroads-porthos[bot]', short = (image: string) => `product-api-refunds@${image.slice(7, 19)}`, day = (days: number) => new Date(Date.now() + days * 24 * 3600_000).toISOString().slice(0, 10)
/** The end of an issue, as Porthos writes it. Whatever stands above it is for people. */
const issue = (w: World, title: string, labels: string[], said: object, by = BOT) => w.github.issue('security-scanning-results', { title, labels, by, body: `For people. \`\`\`json\n{"not": "this one"}\n\`\`\`\n\n<!-- for programs -->\n\`\`\`json\n${JSON.stringify(said)}\n\`\`\`\n\nPorthos writes this text anew at every look.` })
const flaw = (image: string, more: object = {}) => ({ key: 'CVE-2026-1111 xz', kind: 'flaw', what: null, id: 'CVE-2026-1111', package: 'xz', serious: true, attacked: false, fix: '5.8.2', since: '2026-12-01', lastDay: '2026-12-15', holds: [image], images: { [short(image)]: { version: '5.8.1', in: 'app', holds: true, exception: null }, 'payouts@000000000000': { version: '5.8.1', in: 'app', holds: false, exception: null } }, exceptions: {}, ...more })
/** What Pave asked of Porthos about one image. The daily round asks about all. */
const looks = (w: World) => w.github.repo('security-scanning').events.filter(one => one.payload.app)
const answered = (w: World, image: string, answer: string, why: string | null = null) => issue(w, 'What Porthos said last', ['answers'], { [short(image)]: { image, answer, why, looked: new Date(Date.now() + 1000).toISOString(), until: null, ready: null } })

async function scene(t: TestContext) {
  const w = await world(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() })
  const program = await w.start(), { image } = w.build('refunds'), entries = async () => (await program.pave.records.entries((await program.pave.records.sql<{ record: string }[]>`select record from records where ask = 'image'`)[0]!.record)).map(one => one.what)
  await w.until('Porthos was asked', () => looks(w).length, () => { w.approve(); w.deploy() })
  w.kube.healthy('refunds', 'staging', 31)
  return { w, program, image, entries, end: () => w.until('it ends', async () => (await entries()).at(-1) === 'done') }
}

test('Porthos says no: the record says so at once, the team reads the rule and the fix, and others only that something is open', async t => {
  const { w, program, image, entries, end } = await scene(t)
  issue(w, 'What Porthos said last', ['answers'], { [short(image)]: { image, answer: 'ready', looked: new Date(Date.now() + 1000).toISOString() } }, 'somebody-else')
  issue(w, 'CVE-2026-1111 in xz, in refunds and payouts', ['finding', 'holds'], flaw(image)); answered(w, image, 'holds')
  await end()
  assert.deepEqual((await entries()).slice(-2), ['holds', 'done'])
  const no = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  assert.deepEqual([no.status, no.body.message, no.body.rule, no.body.fix], [422, 'SEC-04: CVE-2026-1111 in xz, a serious flaw. Porthos holds v1.0.0 up.', 'SEC-04', 'Take xz 5.8.2, then merge'])
  const read = async (who: string) => (await w.call(program, who, 'GET', '/v1/apps/refunds/security')).body
  const { porthos, findings, rules } = await read('leila-haddad')
  assert.deepEqual([porthos.ready, porthos.version, findings.list.map((one: any) => [one.rule, one.lastDay, one.owner]), rules.list.find((one: any) => one.rule === 'SEC-04')?.answer], [false, 'v1.0.0', [['SEC-04', '2026-12-15', 'Checkout']], 'open'])
  assert.doesNotMatch(JSON.stringify(await read('ravi-shah')), /CVE|xz/)
})

test('Each image has its own fix and last day: refunds never reads those of another app', async t => {
  const { w, program, image, end } = await scene(t), mine = { version: '5.8.1-r0', in: 'app', serious: true, attacked: false, fix: '5.8.1-r1', since: '2026-12-20', lastDay: '2027-01-03', holds: true, exception: null }
  // At the top stands the image whose day comes first, and here that is one of payouts. What refunds built before its repository got another name lies under the old one, and is still its own.
  issue(w, 'CVE-2026-1111 in xz, in refunds and payouts', ['finding', 'holds'], flaw(image, { fix: '5.4.1-0.2', lastDay: '2026-12-26', images: { [short(image)]: mine, 'refunds@111111111111': { ...mine, lastDay: '2026-12-30' }, 'payouts@000000000000': { ...mine, fix: '5.4.1-0.2', lastDay: '2026-12-26' } } }))
  issue(w, 'Porthos could not look for keys everywhere', ['finding'], { ...flaw(image), kind: 'blind', holds: [], images: { 'code/refunds': { ...mine, fix: null, lastDay: null } } })
  answered(w, image, 'holds')
  await end()
  const no = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  assert.deepEqual([no.status, no.body.fix, no.body.limit], [422, 'Take xz 5.8.1-r1, then merge', 'Its last day was 2027-01-03'])
  const { findings } = (await w.call(program, 'leila-haddad', 'GET', '/v1/apps/refunds/security')).body
  assert.deepEqual(findings.list.map((one: any) => [one.lastDay, one.fix]), [['2026-12-30', 'xz 5.8.1-r1']])
})

test('Porthos looked and could not sign: Pave asks once more after five minutes, and nobody has to stand in', async t => {
  const { w, image, entries, end } = await scene(t), real = Date.now
  answered(w, image, 'not-looked', 'not-signed')
  await new Promise(done => setTimeout(done, 400))
  assert.deepEqual([looks(w).length, (await entries()).at(-1)], [1, 'asked-porthos'])
  t.after(() => { Date.now = real })
  Date.now = () => real() + 6 * 60_000
  await w.until('it asked again', () => looks(w).length === 2)
  w.porthos()
  await end()
  assert.deepEqual([looks(w).length, (await entries()).slice(-2)], [2, ['ready', 'done']])
})

test('Porthos could not look: Pave does not wait for 30 minutes, and says who can stand in', async t => {
  const { w, program, image, entries, end } = await scene(t)
  answered(w, image, 'not-looked')
  await end()
  assert.deepEqual((await entries()).slice(-2), ['waits', 'done'])
  assert.equal((await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).status, 202, 'two people say yes, one of them from Security')
})

test('An exception to SEC-04 counts for one finding, and Porthos looks once more', async t => {
  const { w, program, image, end } = await scene(t), number = issue(w, 'CVE-2026-1111 in xz', ['finding', 'holds'], flaw(image)).number
  answered(w, image, 'holds')
  await end()
  const said = await w.call(program, 'leila-haddad', 'POST', '/v1/exceptions', { rule: 'SEC-04', app: 'refunds', reason: 'The new library breaks our file', protects: 'Nobody can call it', ends: day(20) })
  await w.until('the look', () => looks(w).length === 2, () => w.approve())
  assert.deepEqual(looks(w).at(-1)!.payload, { app: 'refunds', image, exception: { record: said.body.record, finding: number } })
})

test('What the cell maker cannot do becomes one alarm for Platform, and never a second one', async t => {
  const w = await world(t), { pave } = w.pave(), alarms = async () => (await pave.records.sql<{ record: string }[]>`select record from records where ask = 'alarm'`).length
  w.kube.maps.set('pave-cells', { metadata: { name: 'pave-cells' }, data: { troubles: JSON.stringify({ 'apps/refunds/production.yaml': 'no type is called web-3' }) } })
  await lookAtTroubles(pave)
  assert.equal(await alarms(), 0, 'it may be over in a moment')
  await lookAtTroubles(pave, 0)
  w.kube.maps.set('pave-cells', { metadata: { name: 'pave-cells' }, data: { troubles: JSON.stringify({ 'apps/refunds/production.yaml': 'no type is called web-3, seen again' }) } })
  await lookAtTroubles(pave, 0)
  assert.equal(await alarms(), 1)
  assert.match(JSON.stringify((await pave.records.sql`select input from steps where name = 'alarm'`)[0]), /can't finish apps\/refunds\/production.yaml/)

  // All is fine again: the issue is closed, and the record ends.
  w.github.addRepo('platform-clusters', {})
  const { number } = w.github.issue('platform-clusters', { title: 'The cell maker', labels: ['alarm'] })
  await pave.records.sql`update steps set state = 'done', result = ${pave.records.sql.json({ issue: number })} where name = 'alarm'`
  await lookAtTroubles(pave, 0)
  assert.equal(w.github.repo('platform-clusters').issues[0]!.state, 'open', 'it is still there')
  w.kube.maps.set('pave-cells', { metadata: { name: 'pave-cells' }, data: { troubles: '{}' } })
  await lookAtTroubles(pave, 0)
  assert.deepEqual([w.github.repo('platform-clusters').issues[0]!.state, (await pave.records.sql`select state from records where ask = 'alarm'`)[0]!.state], ['closed', 'done'])
})
