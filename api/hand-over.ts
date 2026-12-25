// What a task reads in its one repository, and what it hands over: one commit of the App `pave` on a branch of its own, and one pull request.
// The words of an agent stand in a box, letter for letter, so nothing in them is a link, a name or an order.
import { mayChange, models, wakes } from '@pavedroads/agents'
import { agentsOf } from './agents.ts'
import { APPROVAL } from './changes.ts'
import { Refused, type Repository } from './github.ts'
import { No, limit, notThere, notYou } from './no.ts'
import type { Pave } from './pave.ts'
import { called } from './rights.ts'
import type { Task } from './tasks.ts'

type Blob = { path: string; mode: string; type: string; sha: string; size?: number }
const PLAIN = ['100644', '100755'], LARGEST = 200_000, GOOD = ['success', 'neutral', 'skipped']
const repoOf = (pave: Pave, task: Task): Repository => pave.github.with(task.work.repository, { contents: 'write', pull_requests: 'write' })

/** Where a task begins: `from` is what it reads first, `on` the commit of main under its own one. For a red pull request it reads what Dependabot wrote. Undefined: that one is closed already. */
export async function start(pave: Pave, task: Task): Promise<{ from: string; on: string } | undefined> {
  const repo = repoOf(pave, task), { pullRequest } = task.work, top = (await repo.get('/git/ref/heads/main')).object.sha as string
  if (!pullRequest) return { from: top, on: top }
  const pull = await repo.get(`/pulls/${pullRequest.number}`)
  if (pull?.state !== 'open') return undefined
  const commit = await repo.get(`/git/commits/${pull.head.sha}`)
  return { from: pull.head.sha, on: commit.parents[0].sha }
}

const treeOf = async (repo: Repository, commit: string): Promise<Blob[]> => (await repo.news(`/git/trees/${commit}?recursive=1`)).data?.tree ?? []
export const filesOf = async (pave: Pave, task: Task): Promise<string[]> => (await treeOf(repoOf(pave, task), task.head!)).filter(one => one.type === 'blob' && PLAIN.includes(one.mode)).map(one => one.path)

export async function fileOf(pave: Pave, task: Task, path: string): Promise<string> {
  const repo = repoOf(pave, task), one = (await treeOf(repo, task.head!)).find(one => one.path === path && one.type === 'blob' && PLAIN.includes(one.mode))
  if (!one) throw notThere('There is no such file')
  if ((one.size ?? 0) > LARGEST) throw limit(`${path} is too large to read here`, '/no/not-your-role/')
  const bytes = Buffer.from(String((await repo.get(`/git/blobs/${one.sha}`)).content), 'base64')
  if (bytes.includes(0)) throw limit(`${path} is no text`, '/no/not-your-role/')
  return bytes.toString('utf8')
}

/** On one line, and it calls nobody: GitHub writes to each person behind an @. */
const line = (text: string): string => text.replace(/[\p{C}@#]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
/** A box that nothing inside can close. */
const box = (text: string): string => { const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(run => run[0].length + 1))); return `${fence}text\n${text.replace(/\r\n?/g, '\n').replace(/[^\P{C}\n\t]/gu, '')}\n${fence}` }
/** The first line of all that an agent hands over. */
const firstLine = ({ work, row }: Task): string => `An agent wrote this: ${work.agent}. ${called(work.lead)} answers for it, and ${called(row.team ?? '')} decides.`
/** A model or a stand-in for one? Its card says so, and not what it tells us about itself. */
const whoAnswers = async (pave: Pave, { work }: Task): Promise<string[]> => models[(await agentsOf(pave)).get(work.agent)?.card.model.name ?? '']?.standIn ? ['**Who answered.** A stand-in with prepared answers, and no model.'] : []
const page = (pave: Pave, task: Task): string => `What it did, step by step: ${pave.page(task.record)}`

export type Change = { path: string; text: string | null }
/** `n`: which try this is. The branch always holds one commit, whatever came before. */
export async function handOver(pave: Pave, task: Task, n: number, key: string, title: string, files: Change[]): Promise<{ pullRequest: number; commit: string }> {
  const repo = repoOf(pave, task), branch = `pave/${task.record}`, mark = `Ask: ${key}`, said = line(title) || `A change by ${task.work.agent}`
  const pull = ((await repo.get(`/pulls?state=all&head=pavedroads:${encodeURIComponent(branch)}&per_page=10`)) as any[] ?? [])[0]
  if (pull && pull.state !== 'open') throw notYou(`Pull request ${pull.number} is closed, so this task is over`)
  const there = (await repo.get(`/git/ref/heads/${branch}`))?.object.sha as string | undefined
  // This very ask was cut off after the branch had moved? Then its commit is there already.
  let commit = there && String((await repo.get(`/git/commits/${there}`)).message).split('\n').includes(mark) ? there : undefined
  if (!commit) {
    if (there && there !== task.tries.at(-1)?.commit) throw notYou('Somebody else wrote in the branch of this task, so a person has it now')
    commit = await commitOf(repo, task, `${said}\n\n${firstLine(task)}\nTry ${n}.\n${mark}`, files)
    try { await (there ? repo.patch(`/git/refs/heads/${branch}`, { sha: commit, force: true }) : repo.post('/git/refs', { ref: `refs/heads/${branch}`, sha: commit })) } catch (error) {
      if (error instanceof Refused) throw new No(503, 'GitHub did not take the branch. Ask again', '/no/our-turn/')
      throw error
    }
  }
  if (pull) return { pullRequest: pull.number, commit }
  // It does not end with "Run record: ..." as the other requests of Pave: there the approval machine reads who asked, and here nobody of us did.
  const from = task.work.pullRequest, both = from ? [`**Which update.** #${from.number}, from ${from.by}. This one holds it too: merge this one, and ${from.by} closes its own.`] : []
  const body = [firstLine(task), '', `**Why.** ${wakes[task.work.event.kind]}`, ...both, ...await whoAnswers(pave, task), `**Who reads it.** Two people of ${called(task.row.team ?? '')}. An agent is never one of the two, and it does not merge this by itself.`, page(pave, task)].join('\n')
  return { pullRequest: (await repo.post('/pulls', { title: said, head: branch, base: 'main', body })).number, commit }
}

async function commitOf(repo: Repository, task: Task, message: string, files: Change[]): Promise<string> {
  // Asked here once more, at the last place before GitHub: never the pipeline, never app.yaml.
  const may = mayChange(task.work.repository, files.map(one => one.path))
  if (!may.ok) throw limit(may.message, '/no/not-your-role/')
  const had = new Map((await treeOf(repo, task.head!)).map(one => [one.path, one])), odd = files.find(({ path }) => had.has(path) && !PLAIN.includes(had.get(path)!.mode))
  if (odd) throw limit(`${odd.path} is no plain file. Nothing was taken`, '/no/not-your-role/')
  const lost = files.find(({ path, text }) => text === null && !had.has(path))
  if (lost) throw limit(`There is no ${lost.path} that could go away. Nothing was taken`, '/no/not-found/')
  const tree = await repo.post('/git/trees', { base_tree: task.head, tree: files.map(({ path, text }) => ({ path, mode: had.get(path)?.mode ?? '100644', type: 'blob', ...(text === null ? { sha: null } : { content: text }) })) })
  return (await repo.post('/git/commits', { message, tree: tree.sha, parents: [task.on] })).sha
}

/** The checks of the last change, or of Dependabot's own when nothing was handed over yet. What pave-approval says is about people, so it does not count here. */
export async function checksOf(pave: Pave, task: Task): Promise<Checks> {
  const { repository } = task.work, repo = pave.github.with(repository, { checks: 'read' })
  const all = (((await repo.news(`/commits/${task.head}/check-runs?filter=latest&per_page=100`)).data?.check_runs ?? []) as any[]).filter(one => one.app?.id !== APPROVAL.app)
  if (!all.length) return noneYet(pave, task)
  if (all.some(one => one.status !== 'completed')) return { state: 'running' }
  const red = all.find(one => !GOOD.includes(one.conclusion))
  return red ? { state: 'red', says: `${red.name}: ${red.output?.summary || red.output?.title || await printed(pave, repository, red.id) || red.conclusion}`.slice(0, 2000) } : { state: 'green' }
}
/** GitHub starts no check while a pull request does not fit onto main. So nobody waits for one until the time is over. */
async function noneYet(pave: Pave, task: Task): Promise<Checks> {
  const own = task.tries.at(-1)?.pullRequest, theirs = task.work.pullRequest?.number, repo = pave.github.with(task.work.repository, { pull_requests: 'read' }), pull = own && await repo.get(`/pulls/${own}`)
  if (pull?.mergeable_state !== 'dirty') return { state: 'running' }
  const up = await bringUp(pave, task, pull), bot = up || !theirs ? undefined : await repo.get(`/pulls/${theirs}`)
  if (up || (bot?.state === 'open' && bot.mergeable_state === 'dirty')) return { state: 'running', ...(up ? { up } : {}) }          // Dependabot brings its own one onto main within a few minutes
  return { state: 'red', says: `No check starts: pull request ${own} no longer fits onto main. Somebody changed the same lines there since this task began, so a person has to bring the two together.` }
}

/** The agent's change on the newest main. `from`: what Dependabot wrote there. `on`: the commit of main below it. */
export type Up = { try: number; pullRequest: number; commit: string; from: string; on: string }
type Checks = { state: 'running' | 'green' | 'red'; says?: string; up?: Up }
/** Main went on, and the agent's change no longer fits. Dependabot brings its own one onto the new main by itself. Then Pave lays the files of the agent on top of that, letter for letter.
    It thinks of nothing new, and it stays away where somebody else changed one of these files or wrote in the branch: that is for a person. */
export async function bringUp(pave: Pave, task: Task, mine: any): Promise<Up | undefined> {
  const last = task.tries.at(-1), theirs = task.work.pullRequest
  if (!last || !theirs || mine?.state !== 'open' || mine.number !== last.pullRequest) return undefined
  const repo = repoOf(pave, task), made = (commit: string, from: string, on: string): Up => ({ try: last.n, pullRequest: last.pullRequest, commit, from, on })
  if (mine.head.sha !== last.commit) {                                                             // a person wrote in it, or this very step was cut off after the branch had moved
    const there = await repo.get(`/git/commits/${mine.head.sha}`), from = /^Ask: up-([0-9a-f]{40})$/m.exec(there.message)?.[1]
    return from ? made(mine.head.sha, from, there.parents[0].sha) : undefined
  }
  if (mine.mergeable_state !== 'dirty' || !mayChange(task.work.repository, last.files).ok) return undefined
  const bot = await repo.get(`/pulls/${theirs.number}`), from = bot?.head.sha as string
  if (bot?.state !== 'open' || from === task.from) return undefined
  const [was, is, own] = await Promise.all([task.from!, from, last.commit].map(async commit => new Map((await treeOf(repo, commit)).map(one => [one.path, one]))))
  if (last.files.some(path => was!.get(path)?.sha !== is!.get(path)?.sha)) return undefined
  const on = (await repo.get(`/git/commits/${from}`)).parents[0].sha as string, tree = await repo.post('/git/trees', { base_tree: from, tree: last.files.map(path => ({ path, mode: own!.get(path)?.mode ?? '100644', type: 'blob', sha: own!.get(path)?.sha ?? null })) })
  const { sha } = await repo.post('/git/commits', { message: `${line(last.title)}\n\n${firstLine(task)}\nTry ${last.n}, on the newest main.\nAsk: up-${from}`, tree: tree.sha, parents: [on] })
  await repo.patch(`/git/refs/heads/pave/${task.record}`, { sha, force: true })
  return made(sha, from, on)
}
/** The last lines before the mistake in the log of a run. */
async function printed(pave: Pave, repository: string, job: number): Promise<string> {
  const log = await pave.github.with(repository, { actions: 'read' }).bytes(`/actions/jobs/${job}/logs`).catch(() => undefined)
  const lines = (log?.toString('utf8') ?? '').split('\n').map(one => one.replace(/^\S+Z /, '').replace(/\x1b\[[0-9;]*m/g, '')), end = lines.findLastIndex(one => one.startsWith('##[error]'))
  return lines.slice(Math.max(0, end - 40), end + 1).join('\n').slice(-1900)
}

/** What the makers wrote. For a red pull request Dependabot has put it there already, so nobody outside is asked. */
export async function notesOf(pave: Pave, task: Task, version: string): Promise<string> {
  const { pullRequest, repository } = task.work
  if (!pullRequest) return `Our own image, made in the repository platform-images. Its version is ${version}.`
  const pull = await pave.github.with(repository, { pull_requests: 'read' }).get(`/pulls/${pullRequest.number}`)
  return String(pull?.body ?? '').replace(/<[^>]*>/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').slice(0, 20_000)
}

/** The page for a person, below the pull request it is about. Written once. Undefined: there is none. */
export async function tell(pave: Pave, task: Task, end: Record<string, any>, cost: string): Promise<number | undefined> {
  const number = task.tries.at(-1)?.pullRequest ?? task.work.pullRequest?.number
  if (!number) return undefined
  const mark = `<!-- ${task.record} -->`, repo = pave.github.with(task.work.repository, { pull_requests: 'write', issues: 'write' })
  const body = [firstLine(task), '', `**How it ended.** ${sentenceOf(task, end)}`, `**What it cost.** ${cost}`, ...await whoAnswers(pave, task), page(pave, task), ...(end.page ? ['', 'In its own words:', box(String(end.page))] : []), mark].join('\n')
  if (!(await repo.all(`/issues/${number}/comments?per_page=100`)).some(one => one.body?.includes(mark))) await repo.post(`/issues/${number}/comments`, { body })
  return number
}
/** One sentence of ours about the end of a task. */
export function sentenceOf(task: Task, end: Record<string, any>): string {
  const last = task.tries.at(-1), team = called(task.row.team ?? '')
  if (end.how === 'done' && last) return `Pull request ${last.pullRequest} is ready${last.checks === 'green' ? ', and its checks are green' : ''}. Two people of ${team} read it.`
  return `${task.work.agent} did not manage it: ${line(String(end.says || 'it says no more')).replace(/[.]$/, '')}. ${last ? `What it tried stands in pull request ${last.pullRequest}. ` : ''}${team} takes over.`
}
