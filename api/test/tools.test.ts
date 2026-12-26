// The versions of our own tools: who asks, what Pave compares by itself, and what comes out after the yes.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Program } from '../program.ts'
import { mayAsk } from '../news.ts'
import { compareVersions, wordsOf } from '../tools.ts'
import { usersOf, withBuild, withImages, withTypes } from '../tool-users.ts'
import { sum, tool } from './tool-build.ts'
import { world, type World } from './world.ts'

const asks = async (w: World, program: Program) => (await w.call(program, 'pave-approval', 'GET', '/v1/approval/asks')).body as any[]
/** pave-approval: one approver of Platform agreed, to the commit on their page. */
const says = async (w: World, program: Program, record: string, answer: 'yes' | 'no', more: object = { note: 'no second person' }) => w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record, answer, by: ['tom-fischer'], commit: (await asks(w, program)).find(one => one.record === record)?.commit, ...more })
const words = async (program: Program, record: string) => (await program.pave.records.entries(record)).map(entry => entry.what)
const state = async (program: Program, record: string) => { const row = (await program.pave.records.row(record))!, last = (await program.pave.records.entries(record)).at(-1)!; return [row.state, last.data.text] }

async function begun(t: TestContext, name = 'platform-workflows', makes = {}) {
  const w = await world(t), it = tool(w, name, makes), program = await w.start()
  const ask = async (who = 'mateo-ruiz') => w.call(program, who, 'POST', '/v1/releases', { app: name, reason: 'Everybody waits for it' })
  /** Asks, and turns the world until somebody can say yes, or until it ends. */
  const toTheYes = async () => {
    const said = await ask()
    assert.equal(said.status, 202, JSON.stringify(said.body))
    const { record } = said.body
    // The step asks first, and writes down a moment later that it waits.
    const waits = async () => (await asks(w, program)).length > 0 && /^a yes from /.test((await program.pave.steps.waitsFor(record))?.for ?? '')
    await w.until('it waits for a yes, or it ended', async () => await waits() || (await program.pave.records.row(record))!.state !== 'open', () => { it.turn(); w.porthos() })
    return { said, record: record as string }
  }
  const ends = (record: string) => w.until('it ends', async () => (await program.pave.records.row(record))!.state !== 'open', () => { it.turn(); w.porthos() })
  return { w, it, program, ask, toTheYes, ends }
}

test('Mateo asks for the next version of platform-workflows: signed, compared, agreed to, and exactly that draft comes out', async t => {
  const { w, it, program, toTheYes, ends } = await begun(t), commit = w.github.main('platform-workflows').sha
  const plan = await w.call(program, 'mateo-ruiz', 'POST', '/v1/releases?plan=yes', { app: 'platform-workflows' })
  assert.deepEqual(plan.body.would, [`platform-workflows v1.0.1 comes out, from commit ${commit.slice(0, 7)}`, 'Give Maven the patience that its store asks for (#11; written by mateo-ruiz)', 'needs a yes from Tom'])
  assert.equal(it.repo.events.length, 0, 'a plan changes nothing')

  const { said, record } = await toTheYes()
  assert.deepEqual([said.body.version, said.body.asked, said.body.page], ['v1.0.1', ['Tom'], `http://approve.pavedroads.localhost:7080/requests/${record}`])
  assert.match(it.draft().body, new RegExp(`\nCommit: ${commit}\nRun record: ${record}$`), 'the draft is held')
  assert.deepEqual(it.repo.events, [{ type: 'release', payload: { version: 'v1.0.1', commit, record }, by: 'pavedroads-pave[bot]' }])
  const [page] = await asks(w, program), digest = sum(it.draft().assets![0]!.data)
  assert.deepEqual(page, {
    record, kind: 'version', app: 'platform-workflows', team: 'platform', person: 'mateo-ruiz', text: 'Mateo Ruiz asks to bring out platform-workflows v1.0.1', version: 'v1.0.1', since: 'v1.0.0', commit, images: [], files: [{ name: 'platform-workflows.tgz', digest }],
    changes: ['Give Maven the patience that its store asks for (#11; written by mateo-ruiz)'],
    uses: ['Apps and tools may build with v1.0.1 once Security adds it to build-versions.yaml in security-guardrails. Pave opens that pull request', 'Apps that take v1.0.1 keep their types. Pave opens a pull request in platform-archetypes with that line', 'Everybody who names a version of platform-workflows gets a pull request from Dependabot'],
  })
  assert.equal(it.draft().draft, true, 'nothing comes out before the yes')
  const todo = (await w.call(program, 'tom-fischer', 'GET', '/v1/waiting')).body.waits
  assert.deepEqual(todo.map((one: any) => [one.record, one.what]), [[record, 'Mateo Ruiz asks to bring out platform-workflows v1.0.1']])

  // Something moves after the question: Owen merges a change, and a thief points the draft to a branch.
  it.merge('One more')
  it.draft('v1.0.1').target_commitish = 'main'
  await says(w, program, record, 'yes')
  await ends(record)
  const out = it.draft()
  assert.deepEqual([out.draft, out.prerelease, out.make_latest, out.target_commitish, it.repo.refs.get('tags/v1.0.1')], [false, false, 'true', commit, commit])
  assert.match(out.body, new RegExp(`\nCommit: ${commit}\nAgreed: Tom Fischer, no second person\nRun record: ${record}$`), 'its page says who agreed')
  assert.deepEqual(await words(program, record), ['asked', 'signed', 'compared', 'agreed', 'published', 'told-users', 'done'])
  const { entries, reason } = (await w.call(program, 'tom-fischer', 'GET', `/v1/records/${record}`)).body
  assert.deepEqual([entries[0].data.changes, reason, entries.find((one: any) => one.what === 'compared').data.files], [page.changes, 'Everybody waits for it', [{ name: 'platform-workflows.tgz', digest }]])
  assert.equal(it.draft('v1.0.2').draft, true, 'the change that came later waits in the next draft')

  // Whoever builds with it hears of it: Security gets a pull request with one word more in each line.
  await w.until('the pull request in security-guardrails', () => w.github.repo('security-guardrails').pulls[0])
  const [pull] = w.github.repo('security-guardrails').pulls
  assert.equal(pull!.title, 'Let platform-workflows v1.0.1 count')
  assert.equal(w.github.file('security-guardrails', 'build-versions.yaml', pull!.head), 'app: [v1.3.0, v1.0.1]\ntool: [v1.3.0, v1.0.1]\nrepository: [v1.3.0, v1.0.1]\n')
  assert.equal(w.github.file('security-guardrails', 'build-versions.yaml'), 'app: [v1.3.0]\ntool: [v1.3.0]\nrepository: [v1.3.0]\n', 'nothing counts before their yes')
  // An app that takes it finds its types.
  const types = await w.until('the pull request in platform-archetypes', () => w.github.repo('platform-archetypes').pulls[0]), had = w.github.file('platform-archetypes', 'versions.yaml')!
  assert.deepEqual([types.title, w.github.file('platform-archetypes', 'versions.yaml', types.head)], ['Give apps their types with platform-workflows v1.0.1', withTypes(had, 'v1.0.1')])
})

test('A version of a tool that misses one signature is refused', async t => {
  const { w, it, program, toTheYes } = await begun(t, 'platform-clusters', { images: ['letterbox', 'outward'], files: ['platform-clusters.tgz'] })
  const refused = async (what: string, wrong: typeof it.wrong, why: RegExp) => {
    it.wrong = wrong
    const { record } = await toTheYes(), [end, text] = await state(program, record)
    assert.equal(end, 'refused', what); assert.match(String(text), why, what)
    assert.deepEqual([it.draft().draft, /Run record/.test(it.draft().body), it.repo.refs.has('tags/v1.0.1')], [true, false, false], `${what}: the draft is free again, and nothing came out`)
    assert.deepEqual(await asks(w, program), [], `${what}: nobody is asked for a yes`)
    it.draft().body = it.draft().body.replace(/^Image: .*\n/gm, ''); it.draft().assets = []
  }
  await refused('a file without a signature', { noFile: 'platform-clusters.tgz' }, /^platform-clusters\.tgz misses a signature that counts\. There is no build record/)
  await refused('an image without its parts list', { noParts: 'outward' }, /^outward misses a signature that counts\. There is no parts list/)
  await refused('signed by a shared build that never was on main', { signer: 'https://github.com/pavedroads/platform-workflows/.github/workflows/tool.yml@refs/heads/mine' }, /^letterbox misses a signature that counts/)
  await refused('signed by the build for apps', { signer: 'https://github.com/pavedroads/platform-workflows/.github/workflows/app.yml@refs/tags/v1.3.0' }, /^letterbox misses a signature that counts/)
  await refused('built from another commit', { commit: 'a'.repeat(40) }, /^letterbox was built from another commit than v1\.0\.1$/)
  await refused('another file under the same name', { leaves: draft => { draft.assets![0]!.data = Buffer.from('something else') } }, /^platform-clusters\.tgz misses a signature that counts/)
  await refused('a file that tool.yaml does not name', { leaves: draft => { draft.assets!.push({ id: 1, name: 'more.sh', data: Buffer.from('x') }) } }, /^The draft v1\.0\.1 has other files than tool\.yaml: more\.sh, platform-clusters\.tgz, not platform-clusters\.tgz$/)
  await refused('an image that nobody put at the draft', { leaves: draft => { draft.body = draft.body.replace(/^Image: .*outward.*\n/m, '') } }, /^The draft v1\.0\.1 has other images than tool\.yaml: letterbox, not letterbox, outward$/)
  await refused('the build says something else than what stands there', { says: request => ({ ...request, images: request.images.map((one: any) => ({ ...one, digest: sum('else') })) }) }, /^What stands at the draft v1\.0\.1 is not what the build signed$/)
})

test('One more merge: Elin merges before the build starts, so nothing is built and nobody is asked', async t => {
  const { w, it, program, ask, ends, toTheYes } = await begun(t), said = await ask(), { record } = said.body
  await w.until('Pave starts the build', () => it.repo.events.length > 0)
  it.merge('Say early that nothing may stand beside the call of our check (#10; written by elin-berg)')
  await ends(record)
  assert.deepEqual(await state(program, record), ['refused', 'Something was merged before the build began. Ask again, then it is in the list'])
  assert.equal(it.repo.refs.has('tags/v1.0.1'), false)
  // The old draft is free again, the way it was. Pave asks with the one that holds Elin's change.
  it.repo.releases = it.repo.releases.filter(one => !one.draft || one.body.includes('elin-berg'))
  const again = await toTheYes(), [page] = await asks(w, program)
  assert.deepEqual([page.record, page.commit, page.changes[0]], [again.record, w.github.main('platform-workflows').sha, 'Say early that nothing may stand beside the call of our check (#10; written by elin-berg)'])
})

test('One file breaks: no version comes out, and the record says why', async t => {
  const { w, it, program, toTheYes, ask } = await begun(t)
  it.wrong = { breaks: 'Test it, and build it' }
  const { record } = await toTheYes()
  assert.deepEqual(await state(program, record), ['failed', 'The build of v1.0.1 broke in tool / check, at "Test it, and build it". No version comes out'])
  assert.deepEqual([it.draft().draft, /Run record/.test(it.draft().body), it.builds], [true, false, 1])
  it.wrong = {}
  assert.equal((await ask()).status, 202, 'the same draft can be asked for again')
  await w.until('it waits for a yes', async () => (await asks(w, program)).length === 1, () => it.turn())
})

test('How far is it? A tool has no calls and no staging: it waits for a person, and says why the last try ended. Who asked takes it back', async t => {
  const { w, it, program, ask, toTheYes, ends } = await begun(t), get = async () => (await w.call(program, 'mateo-ruiz', 'GET', '/v1/apps/platform-workflows/releases')).body, next = async () => { const { next: one } = await get(); return [one.version, one.says, one.record, one.yes] }
  const back = async (who: string, record: string) => (await w.call(program, who, 'POST', `/v1/records/${record}/take-back`, {})).status
  assert.deepEqual((await get()).versions.map((one: any) => [one.version, one.word, one.what, one.share]), [['v1.0.0', 'Latest', 'The first version.', 100]])
  assert.deepEqual(await next(), ['v1.0.1', 'Nobody has asked for it yet', undefined, undefined])

  it.wrong = { breaks: 'Test it, and build it' }
  const broke = await toTheYes()
  assert.deepEqual(await next(), ['v1.0.1', `The build of v1.0.1 broke in tool / check, at "Test it, and build it". No version comes out (${broke.record})`, undefined, undefined])
  it.wrong = {}
  const { record } = await toTheYes()
  assert.deepEqual(await next(), ['v1.0.1', 'Waits for a yes from Tom', record, program.pave.yesPage(record)])

  assert.deepEqual([await back('tom-fischer', record), await back('mateo-ruiz', record)], [403, 202])
  await ends(record)
  assert.deepEqual([(await program.pave.records.row(record))!.state, it.draft().draft, /Run record/.test(it.draft().body), await asks(w, program)], ['taken-back', true, false, []], 'the draft is free again, and nobody is asked')
  assert.equal((await next())[1], `Mateo Ruiz took it back (${record})`)

  // Also while it is being signed. What that build leaves behind belongs to nobody.
  const early = (await ask()).body.record, before = it.repo.events.length
  await w.until('Pave starts the build', () => it.repo.events.length > before)
  assert.equal(await back('mateo-ruiz', early), 202)
  await ends(early)
  assert.deepEqual([(await program.pave.records.row(early))!.state, it.draft().draft], ['taken-back', true])
  it.merge('One more')
  assert.equal((await next())[1], 'Nobody has asked for it yet', 'what was tried with an older commit says nothing about this one')

  // A bad version stays, too: whoever installed it names the one before.
  const { status, body: no } = await w.call(program, 'mateo-ruiz', 'POST', '/v1/apps/platform-workflows/rollback', { reason: 'INC-231' })
  assert.deepEqual([status, no.message, no.fix], [422, 'What came out of platform-workflows stays, and Pave runs none of it.', 'name the version before again where you use it. A newer version mends it'])
})

test('Something changes at the draft between the question and the yes: nothing comes out, and Security hears of a tag that moved', async t => {
  const { w, it, program, toTheYes, ends } = await begun(t), one = await toTheYes(), good = it.draft().assets![0]!.data
  it.draft().assets![0]!.data = Buffer.from('put there by a thief')
  await says(w, program, one.record, 'yes')
  await ends(one.record)
  assert.match(String((await state(program, one.record))[1]), /^platform-workflows\.tgz misses a signature that counts/)
  assert.deepEqual([it.draft().draft, it.repo.refs.has('tags/v1.0.1')], [true, false])

  it.draft().assets![0]!.data = good
  const two = await toTheYes()
  it.repo.refs.set('tags/v1.0.1', w.github.commit('platform-workflows', { x: 'y' }, 'Mine', { branch: 'mine' }).sha)
  await says(w, program, two.record, 'yes')
  await ends(two.record)
  assert.deepEqual([await state(program, two.record), it.draft().draft], [['failed', 'The tag v1.0.1 stands on another commit. Security has to look'], true])
  assert.equal((await program.pave.records.sql`select 1 from records where ask = 'alarm' and team = 'security'`).length, 1)
})

test('Between the question and the yes main loses the commit, or Security takes our shared build off its list: nothing comes out', async t => {
  const { w, it, program, toTheYes, ends } = await begun(t), refs = it.repo.refs, main = refs.get('heads/main')!, list = w.github.file('security-guardrails', 'build-versions.yaml')!
  const agreed = async (between: () => void) => { const { record } = await toTheYes(); between(); await says(w, program, record, 'yes'); await ends(record); return state(program, record) }
  assert.deepEqual(await agreed(() => refs.set('heads/main', refs.get('tags/v1.0.0')!)), ['refused', 'The commit of v1.0.1 is not on main'])
  refs.set('heads/main', main)
  assert.deepEqual(await agreed(() => w.github.commit('security-guardrails', { 'build-versions.yaml': list.replace('tool: [v1.3.0]', 'tool: [v0.9.0]') }, 'It signed more than it should')), ['refused', 'v1.0.1 was built with v1.3.0 of our shared build, and that one does not count'])
  assert.deepEqual([it.draft().draft, refs.has('tags/v1.0.1')], [true, false])
})

test('A file is exchanged in the second in which the version comes out: Security hears of it, and nobody is told to use it', async t => {
  const { w, it, program, toTheYes, ends } = await begun(t), { record } = await toTheYes(), draft = it.draft()
  let out = false
  Object.defineProperty(draft, 'draft', { get: () => !out, set: (is: boolean) => { if (!is) { out = true; draft.assets![0]!.data = Buffer.from('put there by a thief') } }, enumerable: true })
  await says(w, program, record, 'yes')
  await ends(record)
  assert.deepEqual([await state(program, record), draft.draft], [['failed', 'v1.0.1 came out with other files than were agreed to. Nobody may use it. Security has to look'], false])
  assert.equal((await program.pave.records.sql`select 1 from records where ask = 'alarm' and team = 'security'`).length, 1)
  assert.deepEqual([(await words(program, record)).includes('told-users'), w.github.repo('security-guardrails').pulls.length], [false, 0])
})

test('A no, a yes in rehearsal and a yes for another commit bring nothing out', async t => {
  const { w, it, program, toTheYes, ends } = await begun(t)
  for (const [answer, more, why] of [['no', { reason: 'Not on the day before the audit' }, 'Tom Fischer said no'], ['yes', { note: 'rehearsal' }, 'A yes in rehearsal counts for the apps of invented teams only'], ['yes', { commit: 'b'.repeat(40) }, 'The yes was for another commit']] as const) {
    const { record } = await toTheYes()
    await says(w, program, record, answer, more)
    await ends(record)
    assert.deepEqual([await state(program, record), it.draft().draft, /Run record/.test(it.draft().body)], [['refused', why], true, false])
  }
  assert.equal(it.repo.refs.has('tags/v1.0.1'), false)
})

test('Who may ask, and when: the first version is made by hand, one at a time, only with a change, and only by the team', async t => {
  const w = await world(t), it = tool(w, 'platform-workflows'), program = await w.start(), ask = (app: string, who = 'mateo-ruiz') => w.call(program, who, 'POST', '/v1/releases', { app })
  w.github.repo('platform-archetypes').releases.unshift({ id: 5, tag_name: 'v1.0.0', name: 'v1.0.0', body: `Commit: ${w.github.main('platform-archetypes').sha}`, draft: true, prerelease: false, target_commitish: 'main', published_at: null })
  const first = await ask('platform-archetypes')
  assert.deepEqual([first.status, first.body.message], [422, 'platform-archetypes has no version yet. A person makes the first one by hand.'], JSON.stringify(first.body))
  assert.equal((await ask('platform-workflows', 'leila-haddad')).status, 403)
  const one = await ask('platform-workflows'), two = await ask('platform-workflows', 'tom-fischer')
  assert.deepEqual([one.status, two.status, two.body.message], [202, 409, `${one.body.record} is on its way already. The next version waits for it.`])

  // A person brings the same version out by hand while the ask is open. It is taken as it is.
  await w.until('it waits for a yes', async () => (await asks(w, program)).length === 1, () => it.turn())
  const commit = w.github.main('platform-workflows').sha
  Object.assign(it.draft(), { draft: false }); it.repo.refs.set('tags/v1.0.1', commit)
  await says(w, program, one.body.record, 'yes')
  await w.until('it ends', async () => (await program.pave.records.row(one.body.record))!.state === 'done')
  assert.equal(it.repo.releases.filter(page => page.tag_name === 'v1.0.1').length, 1)
  const none = await ask('platform-workflows')
  assert.deepEqual([none.status, none.body.message], [422, 'Nothing is new in platform-workflows since v1.0.1.'])
})

test('Porthos looks at each image of a tool, and platform-clusters gets one pull request with the new digests', async t => {
  const { w, it, program, toTheYes, ends } = await begun(t, 'platform-clusters', { images: ['letterbox', 'outward', 'look', 'nobody-runs-it'] }), old = `sha256:${'1'.repeat(64)}`
  w.github.commit('platform-clusters', { 'programs/letterbox-nonprod.yaml': `image: store.pavedroads.internal/pavedroads/letterbox@${old}\nimage: store.pavedroads.internal/pavedroads/letterbox@${old}\n`, 'programs/outward.yaml': `# outward\nimage: ghcr.io/pavedroads/outward:0.0.3@${old} # ours\n`, 'programs/other.yaml': `image: quay.io/else/letterbox@${old}\n`, 'docs/outward.md': `ghcr.io/pavedroads/outward@${old}` })
  it.merge('Take less memory')
  const { record } = await toTheYes(), [page] = await asks(w, program), digest = (name: string) => page.images.find((one: any) => one.name === name).digest
  assert.deepEqual(w.github.repo('security-scanning').events.filter(event => event.payload.record).map(event => [event.payload.app, event.payload.image, event.payload.record]), page.images.map((one: any) => [one.name, one.digest, record]))
  assert.equal(page.uses[0], 'Our clusters run letterbox, outward. Pave opens a pull request in platform-clusters with the new digest')
  await says(w, program, record, 'yes')
  await ends(record)
  assert.deepEqual(await words(program, record), ['asked', 'signed', 'compared', 'asked-porthos', 'ready', 'agreed', 'published', 'told-users', 'done'])
  const pull = await w.until('the pull request', () => w.github.repo('platform-clusters').pulls[0]), at = (path: string) => w.github.file('platform-clusters', path, pull.head)
  assert.deepEqual([pull.title, w.github.changes(w.github.repo('platform-clusters'), pull).map(one => one.filename)], ['Take platform-clusters v1.0.1', ['programs/letterbox-nonprod.yaml', 'programs/outward.yaml']])
  assert.ok((await w.call(program, 'an-auditor', 'GET', '/v1/records?about=platform-clusters')).body.parts[0].records.includes(record), 'whoever audits us finds the versions of a tool by its name')
  assert.match(pull.body, /The approval machine names the image `look` too: `lookTool` in `approval\/settings\.json` of `security-guardrails`/)
  assert.equal(at('programs/letterbox-nonprod.yaml'), `image: store.pavedroads.internal/pavedroads/letterbox@${digest('letterbox')}\n`.repeat(2))
  assert.equal(at('programs/outward.yaml'), `# outward\nimage: ghcr.io/pavedroads/outward@${digest('outward')} # ours\n`)
})

test('Porthos holds an image of a tool up: nobody is asked for a yes', async t => {
  const { w, it, program, ask } = await begun(t, 'platform-agents', { images: ['agents'] }), { record } = (await ask()).body
  const event = await w.until('Pave asks Porthos', () => w.github.repo('security-scanning').events.find(one => one.payload.record), () => it.turn()), image = event.payload.image as string
  w.github.issue('security-scanning-results', { title: 'Answers', by: 'pavedroads-porthos[bot]', labels: ['answers'], body: `<!-- for programs -->\n\`\`\`json\n${JSON.stringify({ [`agents@${image.slice(7, 19)}`]: { image, answer: 'holds', why: null, looked: new Date().toISOString() } })}\n\`\`\`` })
  await w.until('it ends', async () => (await program.pave.records.row(record))!.state !== 'open')
  assert.deepEqual(await state(program, record), ['refused', 'Porthos holds the image agents up. Security can read why'])
})

test('A version is asked for only by the build that Pave began, and only when somebody asked', async t => {
  const run = { path: '.github/workflows/ci.yml', head_branch: 'main', event: 'repository_dispatch', actor: { login: 'pavedroads-pave[bot]' }, repository: { id: 1 }, head_repository: { id: 1 }, referenced_workflows: [{ path: 'pavedroads/platform-workflows/.github/workflows/tool.yml@refs/tags/v1.3.0' }] }, accepted = { tool: ['v1.3.0'] }
  assert.deepEqual(mayAsk(run, 'platform-workflows', accepted), { ask: 'version', build: 'v1.3.0' })
  for (const [what, other] of Object.entries({ 'a person starts it': { actor: { login: 'a-real-account' } }, 'a merge': { event: 'push' }, 'by hand': { event: 'workflow_dispatch' }, 'a branch': { head_branch: 'mine' }, 'a build that does not count': { referenced_workflows: [{ path: 'pavedroads/platform-workflows/.github/workflows/tool.yml@refs/tags/v0.9.0' }] } })) assert.equal(mayAsk({ ...run, ...other }, 'platform-workflows', accepted), undefined, what)
  assert.equal(mayAsk(run, 'refunds', accepted), undefined, 'an app is no tool')

  const w = await world(t), it = tool(w, 'platform-workflows'), program = await w.start()
  it.repo.events.push({ type: 'release', payload: { version: 'v1.0.1', commit: w.github.main('platform-workflows').sha }, by: 'pavedroads-pave[bot]' })
  it.turn()
  await w.until('Pave read the run', async () => (await program.pave.records.sql`select 1 from seen where source = 'runs:platform-workflows'`).length > 0)
  assert.deepEqual([(await program.pave.records.sql`select 1 from records`).length, it.draft().draft], [0, true])
})

test('The words of a draft, the newer of two versions, and the files that name one', () => {
  assert.deepEqual(wordsOf('What is new since v1.0.0.\n\n## You have to change something\n\n- Ask with one word (#4; written by elin-berg)\n  > Write it in small letters\n\n## Is it ours?\n\n- not this\n\nImage: x\nCommit: y'), ['Ask with one word (#4; written by elin-berg)', 'Write it in small letters'])
  assert.deepEqual([compareVersions('v1.10.0', 'v1.9.9') > 0, compareVersions('v1.0.1', 'v1.0.1'), compareVersions('v1.0.9', 'v2.0.0') < 0], [true, 0, true])
  assert.equal(withBuild('# words stay\napp: [v1.0.0]\ntool: []\nrepository: [v1.0.1]\n', 'v1.0.1'), '# words stay\napp: [v1.0.0, v1.0.1]\ntool: [v1.0.1]\nrepository: [v1.0.1]\n')
  assert.equal(withTypes('# words stay\nv1.0.0: {api: 3.0.0}\nv1.0.1: {api: 3.1.0}\n', 'v1.0.2'), '# words stay\nv1.0.0: {api: 3.0.0}\nv1.0.1: {api: 3.1.0}\nv1.0.2: {api: 3.1.0}\n')
  assert.equal(withTypes('v1.0.1: {api: 3.1.0}\nv1.0.2: {api: 4.0.0}\n', 'v1.0.1'), 'v1.0.1: {api: 3.1.0}\nv1.0.2: {api: 4.0.0}\n', 'a line that is there stays as it is')
  assert.equal(withImages('ghcr.io/pavedroads/pave-more:1@sha256:' + '1'.repeat(64), [{ name: 'pave', digest: 'x' }], 'v1.0.1'), 'ghcr.io/pavedroads/pave-more:1@sha256:' + '1'.repeat(64), 'another name that begins the same')
})

test('A chart wants the address and the digest in two lines: the portal is found there too, and the version is the word before its digest', async t => {
  const portal = (tag: string) => `backstage:\n  image:\n    # Only the digest counts.\n    repository: store.pavedroads.internal/pavedroads/portal\n    tag: ${tag}\n  podSecurityContext: {}\n`, old = `6e553f6@sha256:${'1'.repeat(64)}`, fresh = `sha256:${'2'.repeat(64)}`
  assert.equal(withImages(portal(old), [{ name: 'portal', digest: fresh }], 'v1.0.1'), portal(`v1.0.1@${fresh}`))
  assert.equal(withImages(portal(old), [{ name: 'port', digest: fresh }], 'v1.0.1'), portal(old), 'another name that begins the same')

  const w = await world(t), program = await w.start()
  w.github.addRepo('platform-clusters', { 'programs/portal.yaml': portal(old), 'programs/pave.yaml': `image: store.pavedroads.internal/pavedroads/pave@sha256:${'1'.repeat(64)}\n` })
  assert.deepEqual((await usersOf(program.pave, 'platform-cli', 'v1.0.1', [{ name: 'pave', digest: fresh }, { name: 'portal', digest: fresh }])).map(use => use.says), ['Our clusters run pave, portal. Pave opens a pull request in platform-clusters with the new digest'])
})
