// What happened in a task of an agent, in words, and where people read it.
import type { Pave } from './pave.ts'
import type { Entry, Row } from './records.ts'

/** What an agent wrote is read on the approval page, like any other change: there it stands under the name of its repository. When it handed over nothing, its record says what happened. */
export async function pageOfTask(pave: Pave, { record, app }: Row, entries: Entry[]): Promise<string> {
  const own = entries.findLast(one => one.what === 'handed-over')?.data.pullRequest
  return own ? `${pave.address('approve')}/requests/${await pave.repositoryOf(app!)}/${own}` : pave.page(record)
}

type Data = Record<string, any>
/** Why an agent was woken, for whoever asks `pave why`. */
export const whyOf = ({ event, about, pullRequest }: Data): string => pullRequest ? `A check is red on pull request ${pullRequest.number}, in which ${pullRequest.by} moves ${about.name} to ${pullRequest.to}` : event.says?.replace(/\.$/, '') ?? `Our newest ${about.name} is not in this app yet`
export const TASK_SAYS: Record<string, (data: Data, who: string) => string | undefined> = {
  'task-began': ({ model, instructions, standIn, level, practice }) => `its time began${model ? `, with ${model}${standIn ? ', which is a stand-in and no model,' : ''} and instructions ${instructions}` : ''}${level === undefined ? '' : `. It stands at level ${level} here${practice ? ', and this app is there for practice, so it may try' : ''}`}`,
  'task-began-again': () => 'its program began a second time, so it only hands over what is there',
  looked: ({ at }) => `it read ${at ?? 'a file'}`,
  'handed-over': ({ try: n, title, pullRequest }) => `it handed over try ${n}: ${title} (pull request ${pullRequest})`,
  'brought-up': ({ pullRequest }) => `main went on, so Pave brought ${pullRequest ? `pull request ${pullRequest}` : 'the change'} onto it, as Dependabot did with its own`,
  checks: ({ state }) => ({ running: 'the checks run', green: 'every check is green', red: 'a check is red' } as Data)[state] ?? 'the checks were read',
  'step-refused': ({ step, text }) => `no to ${step}: ${text}`,
  'work-is-done': () => 'it says that it is done, and a person reads it',
  'task-ended': ({ how, text }) => (how === 'done' ? 'it is done' : `it stopped: ${text ?? 'nobody knows why'}`),
  'task-told': ({ pullRequest, cost = '' }) => `${pullRequest ? `the page for a person stands on pull request ${pullRequest}` : 'the page for a person stands here'}. ${cost}`.trim(),
  'task-was-read': () => 'people read it, and it is on main',
}
