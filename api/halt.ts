// The yes and the no come from `pave-approval`, never from here. Pave writes down what it said, and the steps read it.
import { bring, close, isMerged, type Change } from './changes.ts'
import { ours } from './no.ts'
import type { Pave } from './pave.ts'
import type { Entry } from './records.ts'
import { called, list, approversOf, firstName, type Org } from './rights.ts'
import { End, type Handler, type Job, type Turn } from './steps.ts'
import { refused } from './tell.ts'

/** Somebody said no, took it back, or says it was not them. */
const ENDS: Record<string, { state: 'refused' | 'taken-back'; text: (who: string) => string }> = {
  'said-no': { state: 'refused', text: who => `${who} said no` },
  'took-back': { state: 'taken-back', text: who => `${who} took it back` },
  'not-me': { state: 'refused', text: who => `${who} says it was not them` },
}
export async function halted(pave: Pave, record: string): Promise<End | undefined> {
  const said = (await pave.records.entries(record)).find(entry => ENDS[entry.what])
  if (!said) return undefined
  const { state, text } = ENDS[said.what]!
  return new End(state, text(called(said.who)), said.data.reason ? { reason: said.data.reason } : {}, said.who)
}
export const agreed = async (pave: Pave, record: string): Promise<Entry | undefined> => (await pave.records.entries(record)).find(entry => entry.what === 'agreed' || entry.what === 'let-through')

/** A pull request that somebody may say no to. After a no it is closed, `undo` runs, and the ask ends. */
export async function request(pave: Pave, job: Job, change: Change, undo?: () => Promise<unknown>): Promise<Turn> {
  const no = await halted(pave, job.record)
  if (no && !await isMerged(pave.github, job.record, change)) { await close(pave.github, job.record, change.repository); await undo?.(); await refused(pave, job, no, change); throw no }
  return bring(pave.github, job, change)
}

/** An ask that is no pull request. `pave-approval` finds it in the list of open asks. */
export const aYes = (pave: Pave): Handler => async job => {
  const no = await halted(pave, job.record)
  if (no) throw no
  const yes = await agreed(pave, job.record)
  return yes ? { done: { by: yes.who, ...yes.data } } : { wait: 60, for: job.input.waits ?? 'a yes' }
}

export const SILENT = 3 * 60_000
/** A look and a production secret need a permit, and only the approval machine makes one. While it is silent nobody can agree, so nothing is written down, and going back needs nobody. */
export function mustAnswer(pave: Pave, app: string): void {
  // A Pave that has just started has heard nobody yet. Its three minutes count from the start.
  if (Date.now() - (pave.good.get('approval') ?? pave.began) > SILENT) throw ours(`The approval machine does not answer. Platform is on it. Going back still works: pave release rollback ${app}`)
}

/** For a look, a secret or one more run it is enough that somebody else who works on the code agrees: in the team, or in its buddy team (`other` in security-guardrails/approval/asks.ts). */
function others(org: Org, team: string, but: string): { own: string[]; buddy?: string; theirs: string[] } {
  const work = (of = ''): string[] => Object.entries(org.teams.get(of)?.members ?? {}).filter(([name, { role, away }]) => name !== but && !away && !org.people.get(name)?.away && ['engineer', 'approver', of].includes(role)).map(([name]) => name)
  const buddy = org.teams.get(team)?.buddy
  return { own: work(team), buddy, theirs: work(buddy) }
}
/** Who is asked to put something live. An approver may do that alone, also after asking for it, because somebody else read each change by then (`live` in security-guardrails/approval/judge.ts). */
export function whoIsAsked(org: Org, team: string, me?: string): string[] {
  const own = approversOf(org, team), names = own.length > 0 ? own : approversOf(org, org.teams.get(team)?.buddy ?? 'platform')
  return [...(me && names.includes(me) ? ['you'] : []), ...names.filter(name => name !== me).map(firstName)]
}
/** "a yes from Marta or Ravi" in the record, and "a yes from you or Ravi" for Marta. */
export const toGoLive = (org: Org, team: string, me?: string): string => `a yes from ${list(whoIsAsked(org, team, me), 'or') || `an approver of ${called(team)}`}`
/** "a yes from Leila or Owen, or from somebody in Settlement". In a team of one: "a yes from Leila or Owen of Checkout". */
export const somebodyElse = (org: Org, team: string, but: string): string => {
  const { own, buddy, theirs } = others(org, team, but), names = (some: string[]) => list(some.map(firstName), 'or')
  return `a yes from ${[...(own.length ? [names(own)] : []), ...(theirs.length ? [own.length ? `somebody in ${called(buddy!)}` : `${names(theirs)} of ${called(buddy!)}`] : [])].join(', or from ') || `somebody else in ${called(team)}`}`
}
/** Who finds it under "Waits for you": the team itself, and the buddy team only when nobody else is there. */
export const askedFor = (org: Org, team: string, but: string): string[] => { const { own, theirs } = others(org, team, but); return own.length ? own : theirs }
/** "a yes from Sofia or Yuki". Here whoever asks never counts. */
export function whoSaysYes(org: Org, team: string, but: string): string {
  const names = approversOf(org, team).filter(name => name !== but)
  return names.length > 0 ? `a yes from ${list(names.map(firstName), 'or')}` : `a yes from an approver of ${called(team)}`
}
