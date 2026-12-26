import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { broken } from '../records.ts'
import { wakeAgents } from '../wakes.ts'
import { AGENTS, card } from './our-agents.ts'
import { world } from './world.ts'

async function scene(t: TestContext) {
  const w = await world(t)
  w.github.addRepo('platform-agents', AGENTS)
  const program = await w.start(), { records } = program.pave
  const button = (who: string, agent: string, what: 'pause' | 'resume', body: object = {}, key = randomUUID()) => w.call(program, who, 'POST', `/v1/agents/${agent}/${what}`, body, { key })
  const agents = async (): Promise<any[]> => (await w.call(program, 'ben-whitfield', 'GET', '/v1/agents')).body.agents
  return { w, program, records, button, agents, paused: async (name = 'upkeep') => (await agents()).find(one => one.name === name).paused as string | undefined }
}

test('Which agents we have, who answers for each, and why its levels do not count yet', async t => {
  const { agents } = await scene(t), [one, ...more] = await agents()
  assert.equal(more.length, 0)
  assert.deepEqual([one.name, one.team, one.lead, one.level, one.levels], ['upkeep', 'platform', 'Tom Fischer', 3, { 'update-dependencies': { checkout: 3, settlement: 2 } }])
  assert.deepEqual([one.counts, one.why, one.paused], [false, 'Tried with a stand-in. No model has worked here yet.', undefined])
})

test('Tom pauses upkeep: one person, at once, and Tom stands in the record with the reason', async t => {
  const { button, paused, records } = await scene(t), said = await button('tom-fischer', 'upkeep', 'pause', { reason: 'it opens the same pull request again and again' })
  assert.equal(said.status, 202, JSON.stringify(said.body))
  assert.equal(await paused(), said.body.record)
  const row = (await records.row(said.body.record))!, entries = await records.entries(said.body.record)
  assert.deepEqual([row.person, row.reason, entries[0]!.data.agent, entries[0]!.data.lead], ['tom-fischer', 'it opens the same pull request again and again', 'upkeep', 'tom-fischer'])
  assert.equal(broken(entries), undefined)
})

test('Something looks wrong at night: Daniel pauses all of them, also while GitHub is silent, and nothing else stops', async t => {
  const { w, button, paused, records, program } = await scene(t)
  assert.equal(await paused(), undefined)
  w.github.mood = 'off'
  const said = await button('daniel-okafor', 'all', 'pause', { reason: 'INC-231' })
  assert.equal(said.status, 202, JSON.stringify(said.body))
  assert.equal(await paused(), said.body.record, 'also the list still answers')
  assert.deepEqual([...await records.sql`select record from records`].length, 1, 'no app, no release and no Dependabot was touched')
  const plan = await w.call(program, 'daniel-okafor', 'POST', '/v1/agents/all/pause?plan=yes', { reason: 'INC-231' })
  assert.deepEqual(plan.body.would, ['no agent takes another step', 'apps, releases and Dependabot go on'])
})

test('Everybody of ours may stop, a guest and a stranger may not, and a reason is a must', async t => {
  const { button, paused } = await scene(t)
  for (const who of ['an-auditor', 'nobody-we-know']) assert.equal((await button(who, 'upkeep', 'pause', { reason: 'INC-231' })).status, 403)
  assert.equal((await button('ben-whitfield', 'upkeep', 'pause', {})).status, 400)
  assert.match((await button('ben-whitfield', 'upkep', 'pause', { reason: 'INC-231' })).body.message, /no agent called upkep\. There is upkeep/)
  assert.equal(await paused(), undefined)
  assert.equal((await button('ben-whitfield', 'upkeep', 'pause', { reason: 'INC-231' })).status, 202, 'Ben decides nothing else, and may stop an agent')
  assert.match((await paused())!, /^R-/)
})

test('Starting again takes two: the first one waits, the same person twice is still one, and the second one lets it go on', async t => {
  const { w, program, button, paused, records } = await scene(t)
  await button('ben-whitfield', 'upkeep', 'pause', { reason: 'INC-231' })
  const first = await button('leila-haddad', 'upkeep', 'resume', { reason: 'Its limit is lower now' })
  assert.deepEqual([first.status, first.body.waitsFor], [202, 'a second person'], JSON.stringify(first.body))
  const waits = async (who: string) => (await w.call(program, who, 'GET', '/v1/waiting')).body.waits, [todo] = await waits('mateo-ruiz')
  assert.deepEqual([todo.record, todo.what], [first.body.record, 'Leila Haddad asks that upkeep goes on, which Ben Whitfield stopped: INC-231. Agree with: pave agent resume upkeep'])
  assert.deepEqual(await waits('leila-haddad'), [], 'nobody is asked to agree to their own wish')
  const twice = await button('leila-haddad', 'upkeep', 'resume')
  assert.deepEqual([twice.body.record, twice.body.waitsFor], [first.body.record, 'a second person'])
  assert.match((await paused())!, /^R-/)
  const second = await button('mateo-ruiz', 'upkeep', 'resume')
  assert.deepEqual([second.status, second.body.record], [202, first.body.record], JSON.stringify(second.body))
  assert.equal(await paused(), undefined)
  const read = (await records.read(first.body.record))!
  assert.deepEqual([read.state, read.asked.person, read.agreed.map((one: any) => one.person)], ['done', 'leila-haddad', ['mateo-ruiz']])
  assert.match(read.entries.find((entry: any) => entry.what === 'agent-goes-on').data.says, /^upkeep goes on\. Leila Haddad and Mateo Ruiz said so/)
  assert.equal((await button('leila-haddad', 'upkeep', 'resume')).status, 409, 'it is not paused')
})

test('A program on the laptop of Leila cannot start an agent again: it takes the second factor, after the ask', async t => {
  const { w, program, button, paused } = await scene(t), stopped = await button('ben-whitfield', 'upkeep', 'pause', { reason: 'INC-231' })
  for (const who of ['leila-haddad', 'daniel-okafor']) {
    const said = await w.call(program, who, 'POST', '/v1/agents/upkeep/resume', {}, { minutesAgo: 1 })
    assert.deepEqual([said.status, said.body.again], [401, true], JSON.stringify(said.body))
  }
  assert.equal(await paused(), stopped.body.record)
  assert.equal((await w.call(program, 'leila-haddad', 'POST', '/v1/agents/upkeep/pause', { reason: 'INC-232' }, { minutesAgo: 60 })).status, 202, 'to stop one is always easy')
})

test('Two who both do not use it are not enough: one of the two is from a team that uses it, or from Security', async t => {
  const { button, paused } = await scene(t)
  await button('ben-whitfield', 'upkeep', 'pause', { reason: 'INC-231' })
  await button('mateo-ruiz', 'upkeep', 'resume')
  const both = await button('tom-fischer', 'upkeep', 'resume')
  assert.equal(both.body.waitsFor, 'somebody from a team that uses upkeep, or from Security')
  assert.match((await paused())!, /^R-/)
  await button('daniel-okafor', 'upkeep', 'resume')
  assert.equal(await paused(), undefined)
})

test('Somebody stops it once more: the open wish to start it again no longer counts', async t => {
  const { w, button, paused, records } = await scene(t)
  await button('ben-whitfield', 'upkeep', 'pause', { reason: 'INC-231' })
  const wish = await button('leila-haddad', 'upkeep', 'resume'), again = await button('chloe-dubois', 'upkeep', 'pause', { reason: 'INC-232' })
  const late = await button('sofia-marques', 'upkeep', 'resume')
  assert.notEqual(late.body.record, wish.body.record)
  assert.equal(late.body.waitsFor, 'a second person')
  assert.match((await paused())!, /^R-/)
  await w.until('the old wish ends', async () => (await records.row(wish.body.record))!.state === 'refused')
  assert.match(String((await records.entries(wish.body.record)).at(-1)!.data.text), /stopped once more, by Chloe Dubois: INC-232/)
  assert.ok(again.body.record)
})

test('One agent and all of them are two switches: letting all go on starts none that was stopped by itself', async t => {
  const { w, button, paused, records } = await scene(t), alone = await button('ben-whitfield', 'upkeep', 'pause', { reason: 'Too many pull requests' }), every = await button('daniel-okafor', 'all', 'pause', { reason: 'INC-231' })
  const said = async (agent: string) => {
    await button('daniel-okafor', agent, 'resume')
    const { body: { record } } = await button('leila-haddad', agent, 'resume')
    await w.until('it goes on', async () => (await records.row(record))!.state === 'done')
    return (await records.entries(record)).find(one => one.what === 'agent-goes-on')!.data.says
  }
  // The other stop still counts, and the record says so.
  assert.equal(await said('upkeep'), `upkeep goes on as soon as every agent may: Daniel Okafor stopped all of them (${every.body.record}). Daniel Okafor and Leila Haddad said so`)
  assert.equal(await paused(), every.body.record)
  const once = await button('ben-whitfield', 'upkeep', 'pause', { reason: 'Too many pull requests' })
  assert.notEqual(once.body.record, alone.body.record)
  assert.equal(await said('all'), `every agent goes on, but not upkeep, which Ben Whitfield stopped by itself (${once.body.record}). Daniel Okafor and Leila Haddad said so`)
  assert.equal(await paused(), once.body.record)
})

test('One person is enough: Chloe calls a mistake serious, and upkeep is at 0 in every team although its card still says 3', async t => {
  const { w, program, button, agents, records } = await scene(t), no = await button('mateo-ruiz', 'upkeep', 'pause', { reason: 'It merged a change that no test had run', serious: true })
  assert.deepEqual([no.status, no.body.message, no.body.hint], [403, 'Only a team that uses upkeep, or Security, can call this serious.', 'Leave --serious out, and it stops at once all the same.'])
  assert.deepEqual([(await agents())[0].level, (await agents())[0].paused], [3, undefined], 'nothing was stopped by it')
  const said = await button('chloe-dubois', 'upkeep', 'pause', { reason: 'payouts went back because of it', serious: true }), [one] = await agents()
  assert.deepEqual([one.level, one.levels, one.paused], [0, { 'update-dependencies': { checkout: 0, settlement: 0 } }, said.body.record])
  assert.equal((await records.entries(said.body.record))[0]!.data.serious, true)
  // Tom Fischer answers for it, so that team hears of it, until it goes on.
  const alarms = () => records.sql<{ state: string; team: string; lines: string[] }[]>`select r.state, r.team, s.input->'lines' as lines from records r join steps s using (record) where r.ask = 'alarm' and s.name = 'alarm' and s.input->>'text' = 'upkeep made a serious mistake'`
  await w.until('the team hears it', async () => (await alarms()).length)
  assert.deepEqual((await alarms()).map(one => [one.state, one.team, one.lines[0]]), [['open', 'platform', 'Tom Fischer answers for upkeep']])
  await button('chloe-dubois', 'upkeep', 'resume')
  await button('daniel-okafor', 'upkeep', 'resume')
  assert.deepEqual([(await agents())[0].level, (await agents())[0].paused], [0, undefined], 'it goes on, and climbs again step by step')
  await w.until('that is over', async () => (await alarms()).every(one => one.state === 'done'))

  // Its card says 0 for one team only, so Pave holds on. When it says 0 for all of them, the card alone counts again, and one team may ask for 1.
  const says = async (levels: string) => { w.github.commit('platform-agents', { 'upkeep/agent.yaml': card('upkeep', { levels: `{update-dependencies: ${levels}}` }) }); await wakeAgents(program.pave); return (await agents())[0].levels['update-dependencies'] }
  assert.deepEqual(await says('{checkout: 0, settlement: 2}'), { checkout: 0, settlement: 0 })
  assert.deepEqual(await says('{checkout: 0, settlement: 0}'), { checkout: 0, settlement: 0 })
  assert.deepEqual(await says('{checkout: 1, settlement: 0}'), { checkout: 1, settlement: 0 })
})

test('Why it stands still is read by every team that uses it, and by no other', async t => {
  const { w, program, button } = await scene(t), read = async (who: string, record: string) => { const { status, body } = await w.call(program, who, 'GET', `/v1/records/${record}`); return status === 200 ? body.reason : body.message }
  w.github.commit('platform-agents', { 'upkeep/agent.yaml': card('upkeep', { levels: '{update-dependencies: {checkout: 2}}' }) })
  const own = (await button('sofia-marques', 'upkeep', 'pause', { reason: 'Too many pull requests' })).body.record, every = (await button('daniel-okafor', 'all', 'pause', { reason: 'INC-231' })).body.record
  assert.deepEqual([await read('leila-haddad', own), await read('leila-haddad', every)], ['Too many pull requests', 'INC-231'], 'Checkout uses it')
  for (const record of [own, every]) assert.equal(await read('ravi-shah', record), `${record} is for Platform, for Security, and for whoever stands in it.`, 'Settlement does not')
  // Another kind of record of Platform stays theirs.
  const { record } = await program.pave.records.begin({ ask: 'alarm', team: 'platform', person: 'pave', what: { text: 'x', agent: 'upkeep' }, caller: 'pave', key: 'an-alarm-of-platform', steps: [] })
  assert.match(await read('leila-haddad', record), /is for Platform/)
})

test('Two stop it at the same moment, and both reasons count', async t => {
  const { button, records } = await scene(t), who = ['ben-whitfield', 'chloe-dubois', 'mateo-ruiz', 'leila-haddad']
  const all = await Promise.all(who.map((name, i) => button(name, 'upkeep', 'pause', { reason: `INC-${231 + i}` })))
  assert.deepEqual(all.map(one => one.status), [202, 202, 202, 202])
  const [{ mark }] = await records.sql<{ mark: string }[]>`select mark from seen where source = 'agents'` as any, had = JSON.parse(mark).now.upkeep
  assert.deepEqual([had, ...had.more].map((one: any) => one.by).sort(), [...who].sort())
  assert.equal(new Set(all.map(one => one.body.record)).size, 4)
})

test('The same ask sent twice stops it once, and the same words an hour later stop it again', async t => {
  const { button, paused, records } = await scene(t), key = randomUUID(), body = { reason: 'INC-231' }
  const [one, two] = [await button('ben-whitfield', 'upkeep', 'pause', body, key), await button('ben-whitfield', 'upkeep', 'pause', body, key)]
  assert.equal(one.body.record, two.body.record)
  await button('leila-haddad', 'upkeep', 'resume'); await button('daniel-okafor', 'upkeep', 'resume')
  assert.equal(await paused(), undefined)
  const three = await button('ben-whitfield', 'upkeep', 'pause', body)
  assert.equal(await paused(), three.body.record)
  assert.deepEqual([...await records.sql`select record from records where ask = 'agent-pause'`].length, 2)
})
