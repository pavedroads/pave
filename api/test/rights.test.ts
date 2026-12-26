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
