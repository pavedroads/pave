// The emergency key moves an app without Pave. Afterwards Pave puts Git right and writes down who did it, so nothing brings the bad version back.
import type { Stand } from './maps.ts'
import type { Pave } from './pave.ts'

const REASON = 'The emergency key was used'

/** One record for each use. The release controller tells us of it with `key`, the time of the use. */
export async function afterTheKey(pave: Pave, all: Stand[]): Promise<void> {
  for (const { app, environment, state, wish, says } of all) {
    if (environment !== 'production' || !state?.key || !state.main) continue
    const { key, held, paused, lines } = state, main = state.next && state.step.startsWith('return') ? state.next : state.main, back = held && wish.release.version !== main.version, stopped = !back && paused.includes('*') && !lines.includes('*')
    if (!back && !stopped) continue
    // Whatever somebody asked Pave for since then says more than the key does.
    const [since] = await pave.records.sql`select 1 from records where app = ${app} and ask in ('rollback', 'pause', 'resume') and asked_at > ${new Date(key)} limit 1`
    if (since) continue
    const org = await pave.org(), name = /\(([a-z0-9-]+)\)$/.exec(says?.text ?? '')?.[1], person = name && (org.people.has(name) || org.accounts.has(name)) ? name : 'pave', team = org.repositories.get(app)?.team
    const ask = { app, team, person, reason: REASON, caller: 'by-hand', key: `${app} ${key}` }, from = wish.release.version
    const undo = { do: 'rollback', environment, from, to: { version: main.version, image: main.image } }
    const { record } = await pave.records.begin(back
      ? { ...ask, ask: 'rollback', what: { from, to: main.version, key }, steps: ['tell', 'git-back', 'pages'].map(name => ({ name, input: undo })) }
      : { ...ask, ask: 'pause', what: { environment, key }, steps: ['tell', 'paused-line'].map(name => ({ name, input: { do: 'pause', environment } })) })
    void pave.steps.go(record)
  }
}
