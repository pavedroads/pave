// The morning list of a team: open alarms, messages put aside, findings with their last day, updates that wait, and what merged by itself since the morning before.
// It is worked out when somebody opens the page, so it is there at nine, it is never done twice, and what is settled is gone from it.
import { alarmsOf } from './alarms.ts'
import { dueBetween } from './clock.ts'
import { isMissing } from './github.ts'
import { doesOf } from './goals.ts'
import type { Pave } from './pave.ts'
import { findingsFor, findingsOf, inWords, type Open } from './porthos.ts'

export type Line = { kind: 'alarm' | 'put-aside' | 'update' | 'finding' | 'merged'; what: string; app?: string; link?: string }
const NINE = '0 9 * * 1-5', DAYS = 5 * 24 * 3600_000, BOT = 'dependabot[bot]'

/** Nine in the morning on the working day before this one. */
export function morningBefore(now: number): number {
  const today = dueBetween(NINE, now - DAYS, now)!
  return dueBetween(NINE, today - DAYS, today - 1)!
}

/** "a yes from Security and from Sofia or Yuki" is two people's turn, not one long name. */
export const yesFrom = (waits: string): string[] => waits.replace(/^a yes from /, '').split(' and from ')

export async function morningOf(pave: Pave, team: string, apps: string[]): Promise<{ list: Line[] } | { waitsFor: string }> {
  const since = morningBefore(Date.now()), day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' })
  const RESULTS = 'https://github.com/pavedroads/security-scanning-results/issues', finding = ({ number, lastDay, what, app }: Open): Line => ({ kind: 'finding', what: `${what}${lastDay ? `. Last day ${day(lastDay)}` : ''}`, ...(app ? { app } : {}), link: number ? `${RESULTS}/${number}` : `${RESULTS}?q=is%3Aopen+label%3Aplatform` })
  try {
    const linesOf = async (app: string): Promise<Line[]> => {
      const github = pave.github.with(app, { pull_requests: 'read' }), [does, alarms, findings, open, closed] = await Promise.all([doesOf(pave, app, 'production'), alarmsOf(pave, app, team), findingsOf(pave, app), github.news('/pulls?state=open&per_page=50'), github.news('/pulls?state=closed&sort=updated&direction=desc&per_page=30')])
      const updates = (list: any[] | undefined): any[] => (list ?? []).filter(pull => pull.user?.login === BOT)
      return [
        ...alarms.filter(one => !one.over).map(one => ({ kind: 'alarm' as const, what: `${one.incident}: ${one.what}`, app, link: one.page })),
        ...[...does?.aside ?? []].filter(([, n]) => n > 0).map(([topic, n]) => ({ kind: 'put-aside' as const, what: `${n} ${n === 1 ? 'message' : 'messages'} of ${topic} failed five times in the last 7 days`, app })),
        // Without a last day there is no fix yet, so nobody can do anything about it this morning. It stays on the page of the app.
        ...findings.filter(one => one.lastDay).map(one => finding({ ...one, what: inWords(one), app })),
        ...updates(open.data).map(pull => ({ kind: 'update' as const, what: String(pull.title), app, link: pull.html_url })),
        ...updates(closed.data).filter(pull => pull.merged_at && Date.parse(pull.merged_at) > since).map(pull => ({ kind: 'merged' as const, what: String(pull.title), app, link: pull.html_url })),
      ]
    }
    // The repository of a new app comes a minute after its line in company-org. Until then it has no morning, and it holds up no other app.
    const all = await Promise.all([...apps.map(app => linesOf(app).catch(error => { if (!isMissing(error)) throw error; return [] })), findingsFor(pave, team).then(found => found.map(finding))])
    const order = ['alarm', 'put-aside', 'finding', 'update', 'merged']
    return { list: all.flat().sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)) }
  } catch (error: any) { pave.log({ level: 'warn', team, text: error.message }); return { waitsFor: 'GitHub, which does not answer' } }
}
