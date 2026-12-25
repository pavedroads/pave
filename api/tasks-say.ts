// What happened in a task of an agent, in words.
type Data = Record<string, any>
export const TASK_SAYS: Record<string, (data: Data, who: string) => string | undefined> = {
  'task-began': () => 'its time began',
  'task-began-again': () => 'its program began a second time, so it only hands over what is there',
  looked: ({ at }) => `it read ${at ?? 'a file'}`,
  'handed-over': ({ try: n, title, pullRequest }) => `it handed over try ${n}: ${title} (pull request ${pullRequest})`,
  'brought-up': ({ pullRequest }) => `main went on, so Pave brought pull request ${pullRequest} onto it, as Dependabot did with its own`,
  checks: ({ state }) => ({ running: 'the checks run', green: 'every check is green', red: 'a check is red' } as Data)[state] ?? 'the checks were read',
  'step-refused': ({ step, text }) => `no to ${step}: ${text}`,
  'work-is-done': () => 'it says that it is done, and a person reads it',
  'task-ended': ({ how, text }) => (how === 'done' ? 'it is done' : `it stopped: ${text ?? 'nobody knows why'}`),
  'task-told': ({ pullRequest, cost = '' }) => `${pullRequest ? `the page for a person stands on pull request ${pullRequest}` : 'the page for a person stands here'}. ${cost}`.trim(),
  'task-was-read': () => 'people read it, and it is on main',
}
