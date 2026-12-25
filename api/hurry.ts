// What one person stopped in a hurry on the approval page, or two let go on again. The page did its own half already; this is the half that only Pave can do:
// a run record, the lines in Git, the switch for agents, and the way back. A rehearsal gets its record, and changes no line of ours.
import { decodeJwt } from 'jose'
import { ownName } from './apps.ts'
import { wrong } from './no.ts'
import type { Plan } from './records.ts'
import { somebody, type Somebody } from './rights.ts'
import type { Answer, Call } from './server.ts'

type Order = { aud: unknown; order: string; about: string; by: string; reason?: string; n: number; at: string; app?: string; image?: string; record?: string; people?: string[]; rehearsal?: true }
/** "That was not me", as somebody types it. pave-approval has called Security already. */
type NotMe = (call: Call, more: { told: true; rehearsal?: boolean }) => Promise<Answer>

/** Undefined: this paper is not for us, Pave only carries it. Who signed it was looked at with the call itself, and the call covers every letter of it. */
export async function hurry(call: Call, notMe: NotMe): Promise<Answer | undefined> {
  const { pave, org } = call, said = read(call.body.paper)
  if (said?.aud !== 'pave') return undefined
  const { order, about, by, image, rehearsal } = said, app = said.app && ownName(said.app), again = order?.endsWith(' again'), key = `${said.at} ${said.n} ${order}`, team = app && org.owned.get(app)?.team
  if (![order, about, by, said.at].every(one => typeof one === 'string' && one)) throw wrong('Say what, about whom and who')
  const person = (name: string): Somebody => somebody(org, name) ?? { name, teams: [], onCall: false, security: false, platform: false }
  // Who let it go on again is not who stopped it: the record names the two, and keeps the first reason as what it is.
  const people = again && said.people?.length ? said.people : [by], reason = again && said.reason ? `It was stopped because: ${said.reason}` : said.reason
  const write = async (ask: string, { steps = [], ...more }: { team?: string; what: object; steps?: Plan }): Promise<Answer> => {
    const { record } = await pave.records.begin({ ask, ...(app ? { app } : {}), team: 'security', person: people[0]!, ...(reason ? { reason } : {}), caller: 'pave-approval', key, steps: rehearsal ? [] : steps, ...more })
    const had = people.length > 1 ? await pave.records.entries(record) : []
    for (const name of people.slice(1)) if (!had.some(entry => entry.what === 'agreed' && entry.who === name)) await pave.records.say(record, name, 'agreed', {})
    void pave.steps.go(record)
    return { status: 202, body: { paper: key, record } }
  }

  if (order === 'not-me' && said.record) {
    const { body } = await notMe({ ...call, who: person(about), params: [said.record], plan: false }, { told: true, ...(rehearsal ? { rehearsal } : {}) })
    return { status: 202, body: { paper: key, ...body as object } }
  }
  if (order === 'not-me') return write('not-me', { what: { person: about } })
  if (order === 'block' || order === 'block again') {
    if (!/^sha256:[0-9a-f]{64}$/.test(about)) throw wrong('An image is sha256 and 64 letters after it')
    const gone = order === 'block again'
    return write(gone ? 'unblock' : 'block', { ...(team ? { team } : {}), what: { image: about }, steps: [{ name: 'block', input: { image: about, hurry: true, ...(gone ? { gone, people: people.length } : {}) } }] })
  }
  if (order === 'out') {
    // From every team, also where they play an invented person, and out of the list of accounts.
    const teams = [...org.teams.values()].filter(one => one.members[about] || Object.values(one.members).some(line => (line as { playedBy?: string }).playedBy === about)).map(one => one.name)
    const own = teams.find(one => org.teams.get(one)!.members[about]) ?? teams[0] ?? 'security', what = { team: own, person: about, leaves: true, teams }
    return write('person', { team: own, what, steps: [{ name: 'person', input: { ...what, waits: 'Security' } }] })
  }
  if (order === 'out again') {
    // Their lines went with the change of `record`. Without them nobody gets in, so they come back as they stood. When that change still waits, it is taken back instead, and nothing has to come back.
    const out = rehearsal || !said.record ? undefined : await pave.records.row(said.record), what = { person: about, back: true, ...(out ? { out: out.record } : {}) }
    if (!out) return write('person', { what })
    if (out.state === 'open' && !(await pave.records.entries(out.record)).some(entry => entry.what === 'took-back')) await pave.records.say(out.record, people[0]!, 'took-back', {})
    if (out.state === 'open') void pave.steps.go(out.record, true)
    return write('person', { team: out.team ?? 'security', what, steps: [{ name: 'back-in', input: { person: about, out: out.record, people: people.length, waits: 'a yes from Security' } }] })
  }
  if (order === 'agent' || order === 'agent again') {
    // The same switch as `pave agent pause` and `resume`. Each of the two touched a key on the page for exactly this.
    const { goOn, stop } = await import('./agents.ts')
    let last: { record?: string } = {}
    for (const name of order === 'agent' ? [by] : said.people ?? []) last = (await (order === 'agent' ? stop : (one: Call) => goOn(one, { shown: true }))({ ...call, who: person(name), body: { ...(reason ? { reason } : {}) }, params: [about], plan: false, key: `${key} ${name}`, request: `${order} ${about}` })).body as { record?: string }
    if (!last.record) throw wrong('Say who agreed')
    return { status: 202, body: { paper: key, record: last.record } }
  }
  throw wrong(`Nobody here knows the order ${order}`)
}
const read = (paper: string): Order | undefined => { try { return decodeJwt(paper) as unknown as Order } catch { return undefined } }
