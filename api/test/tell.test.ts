import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import { cellOf, cellText, readApp } from '../cell.ts'
import { APPROVAL } from '../changes.ts'
import { teamCost } from '../costs.ts'
import type { Program } from '../program.ts'
import { orgOf } from '../rights.ts'
import { people } from '../tell.ts'
import { ORG, VERSIONS, appFile } from './company.ts'
import { world, type World } from './world.ts'

/** A merged pull request, and what our check on GitHub said about it. */
function merged(w: World, app: string, files: Record<string, string>, title: string, said: string, by = 'a-real-account'): void {
  const repository = `product-api-${app}`, { sha } = w.github.commit(repository, files, title, { branch: 'more', by }), pull = w.github.open(repository, { title, head: 'more' })
  w.github.check(repository, sha, APPROVAL.check, 'neutral', APPROVAL.app, { output: { title: said, summary: '' } })
  pull.state = 'closed'
  w.github.commit(repository, files, `${title} (#${pull.number})`, { by })
}
/** v1.0.0 runs in production, and v1.1.0 with a third copy is ready in staging. A real person plays one of the approvers. `said`: what our check said about the change. `more`: what else is new in v1.1.0. */
async function scene(t: TestContext, app: string, team: string, plays: string, said = '', more: (w: World) => void = () => {}) {
  const w = await world(t), repository = `product-api-${app}`, old = appFile(app, team), org = (file: string) => w.github.file('company-org', file)!
  const live = cellText(cellOf({ app: readApp(old), environment: 'production', version: 'v1.0.0', image: `sha256:${'1'.repeat(64)}`, record: 'R-900', versions: parse(VERSIONS)['v1.3.0'] }))
  w.github.commit('company-org', { 'repositories.yaml': org('repositories.yaml').replace(new RegExp(`^${repository}: .*\\n`, 'm'), '') + `${repository}: ${team}\n`, [`teams/${team}.yaml`]: org(`teams/${team}.yaml`).replace(`${plays}: approver`, `${plays}: {role: approver, playedBy: a-real-account}`) })
  w.github.addRepo(repository, { 'app.yaml': old }).releases.push({ id: 1, tag_name: 'v1.0.0', name: 'v1.0.0', body: `Commit: ${w.github.main(repository).sha}`, draft: false, prerelease: false, target_commitish: 'main', published_at: '2026-12-21T10:00:00Z' })
  w.github.commit('platform-deployments', { [`apps/${app}/production.yaml`]: live })
  w.deploy(); w.kube.healthy(app, 'production', 60)
  merged(w, app, { 'app.yaml': old.replace('    settings:', '    environments: {production: {copies: 3}}\n    settings:') }, 'A third copy', said)
  more(w)
  const program = await w.start(), next = w.build(app, 'v1.1.0'), row = async (record: string) => (await program.pave.records.row(record))!, pulls = () => w.github.repo('platform-deployments').pulls
  await w.until('v1.1.0 is in staging', async () => (await program.pave.records.sql`select 1 from records where ask = 'image' and state = 'done'`)[0], () => { w.approve(title => /production/.test(title)); w.deploy(); w.porthos() })
  w.kube.healthy(app, 'staging', 31)
  return {
    w, program, next,
    /** What stands under the pull request with this title. */
    said: (title: string): string[] => { const { number } = pulls().find(pull => pull.title === title)!; return w.github.repo('platform-deployments').issues.find(issue => issue.number === number)!.comments.map(comment => comment.body) },
    told: async (record: string) => (await program.pave.records.entries(record)).filter(entry => entry.what === 'told' || entry.what === 'not-told'),
    page: () => w.github.repo(repository).releases.find(one => one.tag_name === 'v1.1.0')!,
    ask: async (who: string) => { const { status, body } = await w.call(program, who, 'POST', '/v1/releases', { app }); assert.equal(status, 202, JSON.stringify(body)); await w.until('the request', () => pulls().at(-1)!.title === `Release ${app} v1.1.0 to production`); return body.record as string },
    answer: (record: string, answer: 'yes' | 'no', by: string, more = {}) => { if (answer === 'yes') w.approve(); return w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record, answer, by, ...more }) },
    under: async () => { await w.until('Git names v1.1.0', () => parse(w.github.file('platform-deployments', `apps/${app}/production.yaml`)!).version === 'v1.1.0'); w.deploy() },
    ends: (record: string, state = 'done') => w.until(`${record} is ${state}`, async () => (await row(record)).state === state, () => w.approve()),
  }
}
type Scene = Awaited<ReturnType<typeof scene>>
/** Leila asks, Sofia agrees, and v1.1.0 of refunds has every call. */
async function goesLive({ w, ask, answer, under, ends }: Scene): Promise<string> {
  const record = await ask('leila-haddad')
  await answer(record, 'yes', 'sofia-marques', { note: 'rehearsal' }); await under()
  w.kube.healthy('refunds', 'production')
  await ends(record)
  return record
}
const LINK = (record: string) => `http://portal.pavedroads.localhost:7080/records/${record}`

test('v1.1.0 comes back at night: Chloe takes refunds back at 03:12, and whoever wrote it, read it and put it live hears at once, with a link to the record and without the reason', async t => {
  const s = await scene(t, 'refunds', 'checkout', 'sofia-marques', 'Rehearsal: Leila wrote it, Owen read it.'), { w, program } = s, live = await goesLive(s)
  const [first] = s.said('Release refunds v1.1.0 to production')
  assert.match(first!, /^\*\*refunds v1\.1\.0 is live\*\*\n\n- What: every call goes to it, since \d\d:\d\d\n- Why: Leila Haddad asked for it, and Sofia Marques said yes \(rehearsal\)\. Written by a-real-account, read by Owen Price \(rehearsal\)\n- Runs now: v1\.1\.0 in production\n- To do: nothing\. If something is wrong, each of you can go back alone: `pave release rollback refunds`\n\n/)
  assert.ok(first!.includes(`[${live}](${LINK(live)})`), first)
  assert.match(s.page().body, new RegExp(`^Every customer has it since \\d+ \\w+ \\d{4}, \\d\\d:\\d\\d\\. Who asked and who agreed: ${LINK(live)}$`, 'm'))

  const { body: { record } } = await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/refunds/rollback', { reason: 'INC-209' })
  // GitHub works slowly on this night: Git does not name the old version yet, and everybody has heard already.
  w.kube.state('refunds', 'production', state => ({ step: 'returned', share: 100, next: state.healthy[1], held: true, asked: w.kube.order('refunds', 'production').id }))
  await w.until('they hear it', async () => (await s.told(record))[0])
  assert.equal(parse(w.github.file('platform-deployments', 'apps/refunds/production.yaml')!).version, 'v1.1.0', 'Git comes after them')
  const comments = s.said('Release refunds v1.1.0 to production')
  assert.equal(comments.length, 2)
  assert.match(comments[1]!, /^\*\*refunds went back to v1\.0\.0\*\*\n\n- What: Chloe Dubois took it back at \d\d:\d\d\. Every call goes to v1\.0\.0 again\n- Why: the reason stands in the run record, not here\n- Runs now: v1\.0\.0 in production\n- To do: look at what v1\.1\.0 changed/)
  assert.match(comments[1]!, new RegExp(`For Checkout: Leila Haddad, @a-real-account, Owen Price, Sofia Marques \\(played by a-real-account\\) and Chloe Dubois\\. All of it stands in the run record \\[${record}\\]`))
  await s.ends(record)
  assert.match(s.page().body, new RegExp(`^Every customer has v1\\.0\\.0 again\\. Why, and what to do: ${LINK(record)}\nWent back: \\d\\d:\\d\\d, ${record}$`, 'm'), 'the build reads the second line, and writes it into the next notes')
  assert.equal(s.page().prerelease, true)
  const [told] = await s.told(record), [request, page] = told!.data.where, { number } = w.github.repo('platform-deployments').pulls.find(pull => pull.title === 'Release refunds v1.1.0 to production')!
  assert.deepEqual([told!.data.says, request, told!.data.who], ['Checkout was told', `https://github.com/pavedroads/platform-deployments/pull/${number}`, ['leila-haddad', 'a-real-account', 'owen-price', 'sofia-marques', 'chloe-dubois']])
  assert.equal(page, 'https://github.com/pavedroads/product-api-refunds/releases/tag/v1.1.0')
  assert.doesNotMatch(JSON.stringify([...w.github.repos.values()].map(repo => [repo.issues, repo.releases, repo.pulls])), /INC-209/, 'strangers can read all of this')
})

test('Sofia asks and also says yes: the team reads who else has looked, and the run record names them', async t => {
  const s = await scene(t, 'refunds', 'checkout', 'yuki-tanaka', 'Rehearsal: Leila wrote it. Owen read the rest, Daniel read the line that opens api to partner/card-processor (reply).'), record = await s.ask('sofia-marques')
  assert.deepEqual((await s.program.pave.records.read(record))!.read, [{ person: 'owen-price', note: 'rehearsal' }, { person: 'daniel-okafor', note: 'rehearsal' }], 'whoever decides can read it there')
  await s.answer(record, 'yes', 'sofia-marques', { note: 'rehearsal' }); await s.under()
  s.w.kube.healthy('refunds', 'production')
  await s.ends(record)
  const [text] = s.said('Release refunds v1.1.0 to production')
  assert.match(text!, /\n- Why: Sofia Marques asked for it and said yes \(rehearsal\)\. Written by a-real-account, read by Owen Price \(rehearsal\) and Daniel Okafor \(rehearsal\)\n/)
  assert.match(text!, /\nFor Checkout: Sofia Marques, @a-real-account, Owen Price and Daniel Okafor\. /)
})

test('Two of us each read what the other wrote, and Owen read both: a record never names one person as writer and as reader', async t => {
  const s = await scene(t, 'refunds', 'checkout', 'yuki-tanaka', 'a-real-account wrote it, a-second-account read it, Owen read the line that opens api to partner/card-processor (reply).', w => {
    w.github.commit('company-org', { 'accounts.yaml': `${w.github.file('company-org', 'accounts.yaml')}a-second-account: 22345678\n` })
    merged(w, 'refunds', { 'notes.md': 'More about it' }, 'Say more', 'a-second-account wrote it, a-real-account read it, Owen read the line that opens api to partner/card-processor (reply).', 'a-second-account')
  }), { wrote, read } = (await s.program.pave.records.read(await s.ask('leila-haddad')))!
  assert.deepEqual([wrote, read], [[{ person: 'a-real-account' }, { person: 'a-second-account' }], [{ person: 'owen-price' }]])
})

test('GitHub does not say who read a change: nobody is named as its reader, and the release goes on all the same', async t => {
  const { w, program, ask } = await scene(t, 'refunds', 'checkout', 'sofia-marques', 'Rehearsal: Leila wrote it, Owen read it.')
  w.github.refuses = { method: 'GET', path: /^\/repos\/pavedroads\/product-api-refunds\/commits\/\w+\/check-runs/ }
  const { wrote, read } = (await program.pave.records.read(await ask('leila-haddad')))!
  assert.deepEqual([wrote, read], [[{ person: 'a-real-account' }], []])
})

test('v1.1.0 does worse and goes back by itself: the team reads what was measured, before Git is put right', async t => {
  const s = await scene(t, 'refunds', 'checkout', 'sofia-marques'), { w } = s, record = await s.ask('leila-haddad')
  await s.answer(record, 'yes', 'sofia-marques'); await s.under()
  w.kube.state('refunds', 'production', { step: 'back', share: 0, held: true }, 'every call goes back to v1.0.0, because api failed 6 of 150 calls (v1.1.0)')
  await w.until('they hear it', async () => (await s.told(record))[0])
  const { body: { next, versions } } = await w.call(s.program, 'leila-haddad', 'GET', '/v1/apps/refunds/releases')
  assert.deepEqual([next.says, versions.map((one: any) => `${one.version} ${one.share}`)], ['v1.1.0 went back, because api failed 6 of 150 calls. Git gets v1.0.0 again now', ['v1.1.0 0', 'v1.0.0 100']], '`pave release status` says why, and not only what Git waits for')
  assert.match(s.said('Release refunds v1.1.0 to production')[0]!, /^\*\*refunds went back to v1\.0\.0, by itself\*\*\n\n- What: every call goes to v1\.0\.0 again, since \d\d:\d\d\. v1\.1\.0 gets none\n- Why: api failed 6 of 150 calls\n/)
  await s.ends(record, 'gone-back')
  const after = (await w.call(s.program, 'leila-haddad', 'GET', '/v1/apps/refunds/releases')).body
  assert.deepEqual([after.next, after.versions[0].back.by, after.versions[0].back.record], [undefined, 'Pave', record], 'and afterwards the command names this record')
  assert.equal((await s.told(record)).length, 1, 'once')
  assert.equal(s.said('Release refunds v1.1.0 to production').length, 1)
})

test('Pave was away for 19 minutes while a release ended: the team, the page of the version and the list of versions say when that was, and not when Pave heard of it', async t => {
  const since = new Date(Date.now() - 19 * 60_000).toISOString(), clock = new Date(since).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }), title = 'Release refunds v1.1.0 to production'
  const release = async () => { const s = await scene(t, 'refunds', 'checkout', 'sofia-marques'), record = await s.ask('leila-haddad'); await s.answer(record, 'yes', 'sofia-marques'); await s.under(); return { s, record } }
  const good = await release()
  good.s.w.kube.state('refunds', 'production', (_, wish) => ({ main: wish, next: null, step: 'latest', open: true, ill: '', since }))
  await good.s.ends(good.record)
  assert.match(good.s.said(title)[0]!, new RegExp(`- What: every call goes to it, since ${clock}\n`))
  assert.match(good.s.page().body, new RegExp(`\nEvery customer has it since .+, ${clock}\\. `))

  const bad = await release()
  bad.s.w.kube.state('refunds', 'production', { step: 'back', share: 0, held: true, since }, 'every call goes back to v1.0.0, because api failed 6 of 150 calls (v1.1.0)')
  await bad.s.ends(bad.record, 'gone-back')
  assert.match(bad.s.said(title)[0]!, new RegExp(`- What: every call goes to v1\\.0\\.0 again, since ${clock}\\. v1\\.1\\.0 gets none\n`))
  assert.match(bad.s.page().body, new RegExp(`\nWent back: ${clock}, ${bad.record}`))
  const { body: { versions } } = await bad.s.w.call(bad.s.program, 'leila-haddad', 'GET', '/v1/apps/refunds/releases'), { body: { lastChange } } = await bad.s.w.call(bad.s.program, 'leila-haddad', 'GET', '/v1/apps/refunds')
  assert.deepEqual([versions[0].back.at, lastChange.back.at], [since, since])
})

test('A release over the budget: a release of payouts takes Settlement £3 over it. It goes live, and Marta hears it', async t => {
  const s = await scene(t, 'payouts', 'settlement', 'marta-nowak'), { w, program } = s, file = 'teams/settlement.yaml', had = w.github.file('company-org', file)!
  const record = await s.ask('ravi-shah')
  await s.answer(record, 'yes', 'chloe-dubois'); await s.under()
  const { total } = await teamCost(program.pave, await program.pave.org(true), 'settlement')
  w.github.commit('company-org', { [file]: had.replace('budget: £400', `budget: £${total - 3}`) })
  w.kube.healthy('payouts', 'production')
  await s.ends(record)
  const [text] = s.said('Release payouts v1.1.0 to production')
  assert.match(text!, new RegExp(`- Money: Settlement is £3 over its budget of £${total - 3} a month\\. Marta Nowak leads the team`))
  assert.match(text!, /For Settlement: Ravi Shah, @a-real-account, Chloe Dubois and Marta Nowak \(played by a-real-account\)\./)
  assert.deepEqual([(await s.told(record))[0]!.data.over, (await s.told(record))[0]!.data.lead], [3, 'marta-nowak'])
})

test('Sofia says no: the request says so, and the typed reason stays in the record', async t => {
  const s = await scene(t, 'refunds', 'checkout', 'yuki-tanaka'), record = await s.ask('leila-haddad')
  await s.answer(record, 'no', 'sofia-marques', { reason: 'Not on a Friday' })
  await s.ends(record, 'refused')
  const [text] = s.said('Release refunds v1.1.0 to production')
  assert.match(text!, /^\*\*Release refunds v1\.1\.0 to production: refused\*\*\n\n- What: Sofia Marques said no\. Nothing changed\n- Why: the reason stands in the run record, not here\n- Runs now: v1\.0\.0 in production\n/)
  assert.doesNotMatch(text!, /Friday/)
  assert.doesNotMatch(s.page().body, /portal/, 'a draft becomes the notes of a version, so nothing of this stands in it')
  assert.equal((await s.told(record)).length, 1)
})

test('Chloe stops refunds and starts it again: both stand under the release that runs, and on the page of its version', async t => {
  const s = await scene(t, 'refunds', 'checkout', 'sofia-marques'), { w, program } = s
  await goesLive(s)
  const does = async (what: string, body: object) => {
    const { body: { record } } = await w.call(program, 'chloe-dubois', 'POST', `/v1/apps/refunds/${what}`, body)
    w.kube.state('refunds', 'production', { asked: w.kube.order('refunds', 'production').id, paused: what === 'pause' ? ['*'] : [] })
    await s.ends(record)
    return record
  }
  const stop = await does('pause', { reason: 'The bank asks us to wait' }), on = await does('resume', {}), [, stopped, goesOn] = s.said('Release refunds v1.1.0 to production')
  assert.match(stopped!, /^\*\*refunds is stopped in production\*\*\n\n- What: Chloe Dubois stopped it at \d\d:\d\d\. Its data stays\n- Why: the reason stands in the run record, not here\n- Runs now: nothing of refunds\n- To do: when the trouble is over: `pave app resume refunds`\./)
  assert.match(goesOn!, /^\*\*refunds goes on in production\*\*\n\n- What: Chloe Dubois started it at \d\d:\d\d\n- Why: Chloe Dubois asked for it\n- Runs now: v1\.1\.0 in production\n- To do: nothing\n/)
  assert.ok(s.page().body.includes(LINK(stop)) && s.page().body.includes(LINK(on)))
})

test('Pave is off at 03:12, and Chloe goes back with the emergency key: the team hears it as soon as Pave does', async t => {
  const s = await scene(t, 'refunds', 'checkout', 'sofia-marques'), { w, program } = s
  await goesLive(s)
  w.kube.state('refunds', 'production', state => ({ step: 'latest', main: state.healthy[1]!, next: null, held: true, key: new Date(Date.now()).toISOString() }), 'every call goes to v1.0.0 again (chloe-dubois)')
  const [{ record }] = await w.until('Pave hears of it', async () => { const rows = await program.pave.records.sql`select record from records where ask = 'rollback'`; return rows.length > 0 && rows })
  await s.ends(record)
  assert.match(s.said('Release refunds v1.1.0 to production')[1]!, /^\*\*refunds went back to v1\.0\.0\*\*\n\n- What: Chloe Dubois, with the emergency key, took it back at \d\d:\d\d\. Every call goes to v1\.0\.0 again\n/)
  assert.equal((await s.told(record)).length, 1)
})

test('GitHub does not let Pave comment: nobody claims that they were told, and going back goes on', async t => {
  const s = await scene(t, 'refunds', 'checkout', 'sofia-marques'), { w } = s, record = await s.ask('leila-haddad')
  await s.answer(record, 'yes', 'sofia-marques'); await s.under()
  w.github.refuses = { method: 'POST', path: /^\/repos\/pavedroads\/platform-deployments\/issues\/\d+\/comments$/ }
  w.github.repo('product-api-refunds').releases = []
  w.kube.state('refunds', 'production', { step: 'back', share: 0, held: true }, 'every call goes back to v1.0.0, because api failed 6 of 150 calls (v1.1.0)')
  await s.ends(record, 'gone-back')
  assert.equal(parse(w.github.file('platform-deployments', 'apps/refunds/production.yaml')!).version, 'v1.0.0')
  const [not, ...more] = await s.told(record)
  assert.deepEqual([not!.what, more.length], ['not-told', 0])
  assert.match(not!.data.says, /^Nobody was told: The pull request in platform-deployments: .*Resource not accessible by integration/)
})

test('An invented person never gets an at sign, a real one gets it once, and only with a place in the team', () => {
  const org = orgOf({ commit: '', files: new Map(Object.entries({ ...ORG, 'accounts.yaml': 'a-real-account: 12345678\nanother: 2345\n', 'teams/checkout.yaml': 'members: {sofia-marques: {role: approver, playedBy: a-real-account}, yuki-tanaka: {role: approver, playedBy: a-real-account}, leila-haddad: engineer}\n' })) })
  assert.equal(people(org, 'checkout', ['leila-haddad', 'sofia-marques', 'yuki-tanaka', 'a-real-account', 'another']), 'Leila Haddad, Sofia Marques (played by @a-real-account), Yuki Tanaka (played by a-real-account), a-real-account and another')
  assert.equal(people(org, 'settlement', ['a-real-account']), 'a-real-account')
})
