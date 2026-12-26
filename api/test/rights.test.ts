import assert from 'node:assert/strict'
import { test } from 'node:test'
import { StandInGitHub, standInKeyService } from '../../test/github.ts'
import { GitHub, Silent, keyService } from '../github.ts'
import { Ours } from '../ours.ts'
import { approversOf, called, list, orgOf, pounds, somebody, worksFor } from '../rights.ts'
import { GUEST_UNTIL, ORG } from './company.ts'

test('Somebody leaves a team, and what stands on a branch counts for nothing', async t => {
  const world = await new StandInGitHub().listen(), app = world.addApp(6385407, 'pavedroads-pave', { contents: 'write' }), keys = await standInKeyService(app)
  t.after(() => Promise.all([world.close(), keys.close()]))
  world.addRepo('company-org', ORG)
  const ours = new Ours(new GitHub({ app: app.number, sign: keyService(keys.url, 'pave', async () => 'let-me-sign'), url: world.url }), 0), org = async () => orgOf(await ours.main('company-org'))
  const leila = async () => somebody(await org(), 'leila-haddad')
  assert.equal(worksFor((await leila())!, 'checkout'), true)
  assert.equal(worksFor((await leila())!, 'settlement'), false)
  const team = ORG['teams/checkout.yaml']!
  world.commit('company-org', { 'teams/settlement.yaml': ORG['teams/settlement.yaml']!.replace('members: {', 'members: {leila-haddad: approver, ') }, 'I want more', { branch: 'leila' })
  assert.equal(worksFor((await leila())!, 'settlement'), false, 'a branch counts for nothing')
  world.commit('company-org', { 'teams/checkout.yaml': team.replace(', leila-haddad: engineer', '') })
  assert.equal(await leila(), undefined, 'the line is gone on main: every door is closed')
  world.mood = 'off'
  assert.equal(await leila(), undefined, 'GitHub is silent: what we read last still counts')
  await assert.rejects(ours.main('company-org', true), Silent)
})

test('Whoever asks right after a change gets what stands there now, also while an older question is still on its way', async t => {
  const world = await new StandInGitHub().listen(), app = world.addApp(6385407, 'pavedroads-pave', { contents: 'write' }), keys = await standInKeyService(app)
  t.after(() => Promise.all([world.close(), keys.close()]))
  world.addRepo('company-org', ORG)
  const file = 'teams/checkout.yaml', github = () => new GitHub({ app: app.number, sign: keyService(keys.url, 'pave', async () => 'let-me-sign'), url: world.url })
  for (const fresh of [0, 15_000]) {
    const ours = new Ours(github(), fresh), ask = ours['ask'].bind(ours), text = world.file('company-org', file)!, changed = `${text}# changed ${fresh}\n`
    let go = () => {}, asked = 0
    const held = new Promise<void>(open => { go = open }), says = async (newest?: boolean) => (await ours.main('company-org', newest)).files.get(file)
    // The first question has its answer, and is slow to bring it.
    ours['ask'] = async repository => { asked++; const tree = await ask(repository); if (asked === 1) await held; return tree }
    const first = says()
    while (!ours.kept.has('company-org')) await new Promise(next => setTimeout(next, 5))
    ours.kept.clear()
    world.commit('company-org', { [file]: changed })
    const after = [says(true), says(true), says()]
    go()
    assert.deepEqual([await first, ...await Promise.all(after)], [text, changed, changed, fresh ? text : changed], fresh ? 'a few seconds may pass, but not for whoever wants the newest' : 'nothing may be old')
    assert.equal(asked, 2, 'one more question is enough for everybody who waits')
  }
})

test('who may do what: roles, on call, a guest, and the owners while Platform is invented', () => {
  const org = orgOf({ commit: 'abc', files: new Map(Object.entries(ORG)) }, new Date('2026-12-29T10:00:00Z')), who = (name: string) => somebody(org, name)
  assert.equal(who('chloe-dubois')!.onCall, true)
  assert.equal(who('leila-haddad')!.onCall, false)
  assert.equal(worksFor(who('ben-whitfield')!, 'checkout'), false, 'product changes nothing')
  assert.deepEqual([who('an-auditor')!.guest, who('an-auditor')!.teams], [GUEST_UNTIL, []])
  assert.deepEqual([who('daniel-okafor')!.security, who('daniel-okafor')!.platform], [true, false])
  assert.deepEqual([who('a-real-account')!.security, who('a-real-account')!.platform], [true, true])
  assert.equal(who('somebody-else'), undefined)
  assert.deepEqual(approversOf(org, 'checkout'), ['sofia-marques', 'yuki-tanaka'])
  assert.equal(org.owned.get('old-app')!.retired, '2026-11-01')
  assert.deepEqual([pounds('£1,500 a month'), called('leila-haddad'), list(['Sofia', 'Yuki', 'Owen'])], [1500, 'Leila Haddad', 'Sofia, Yuki and Owen'])
})
