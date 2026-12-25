// A change in one of our repositories is one pull request, opened for whoever asked. It is merged only when the App `pave-approval` let in exactly this commit.
// Every look begins with what GitHub has already, so a look that was cut off anywhere is simply done again.
import { Refused, type GitHub, type Repository } from './github.ts'
import { End, type Job, type Turn } from './steps.ts'

export const APPROVAL = { check: 'approval', app: 6385411 }
const LET_IN = ['success', 'neutral'], RED = ['failure', 'timed_out', 'startup_failure'], WAS_RED = '(a check was red)', NOT_ANSWERED = '(GitHub did not answer the check)', NOT_STARTED = '(no check could start)', TRIES = 3

export type Read = (path: string) => Promise<string | undefined>
export type Change = {
  repository: string
  title: string                                                            // tells this pull request from the others of the same record
  text: string[]                                                           // what Pave checked, for whoever says yes
  files: (main: Read) => Promise<Record<string, string | null>>            // each file as it has to be, made from `main` of now. null takes it out
  message?: () => Promise<string>                                          // what the merge leaves in Git
  waits?: string                                                           // whom we wait for, when the check does not say it
  reads?: string                                                           // another repository that its check reads: a red check may be green once that one has arrived everywhere
}

/** One step from the first look to the merge. `done.number` is the pull request, `done.nothing` says that main had it already. */
export async function bring(github: GitHub, job: Job, change: Change): Promise<Turn> {
  const repo = github.with(change.repository, { contents: 'write', pull_requests: 'write', checks: 'read' }), branch = `pave/${job.record}`, place = await repo.called()
  const all = await pullsOf(repo, branch), ours = all.filter(pull => pull.title === change.title)
  const merged = ours.find(pull => pull.merged_at), open = ours.find(pull => pull.state === 'open')
  if (merged) { await drop(repo, branch); return { done: { number: merged.number, commit: merged.merge_commit_sha } } }
  if (!open) {
    if (ours.length > 0) throw new End('refused', `Somebody closed pull request ${ours[0].number} in ${place}`, { pull: ours[0].number })
    return begin(repo, branch, job, change)
  }

  const { number, head: { sha } } = open, again = async (why = '(too old)'): Promise<Turn> => {
    // An old request never wins: it gets another title, so nobody takes it for the new one.
    await repo.patch(`/pulls/${number}`, { title: `${change.title} ${why}`, state: 'closed' })
    await drop(repo, branch)
    return { wait: 0, for: `${place} moved on. Pave asks again` }
  }
  if (await isOld(repo, sha, change)) return again()
  const [check] = (await repo.news(`/commits/${sha}/check-runs?check_name=${APPROVAL.check}&app_id=${APPROVAL.app}&filter=latest`)).data?.check_runs ?? []
  // A red run keeps the files of its hour for ever. So when main moved since, Pave writes the same change once more, three times at most. Then somebody has to look.
  const stuck = async (reds = RED): Promise<Turn | undefined> => {
    const red = ((await repo.news(`/commits/${sha}/check-runs?filter=latest&per_page=100`)).data?.check_runs ?? []).find((one: any) => one.app?.id !== APPROVAL.app && reds.includes(one.conclusion))
    if (!red) {
      // A file in .github/workflows that calls something which is not there starts nothing. GitHub writes no check then, only the end of its suite, and this commit never gets another one.
      if (!((await repo.news(`/commits/${sha}/check-suites?per_page=100`)).data?.check_suites ?? []).some((one: any) => one.conclusion === 'startup_failure')) return undefined
      if ((await places(repo, sha)).moved) return again(NOT_STARTED)
      return { wait: 60, for: `Platform, because no check can start in ${place} right now. Nothing is wrong with the change. Pave asks again by itself once that is mended`, keep: { number, sha } }
    }
    const found = await foundBy(repo, red.id), silent = found.length > 0 && found.every(one => one.title === UNREAD), where = `the check "${red.name}" on pull request ${number} in ${place}`
    // The approval machine wants every run on a commit green, so a second run on the same one would not help. The same change comes again as a new one.
    if (silent && all.filter(pull => pull.title === `${change.title} ${NOT_ANSWERED}`).length < TRIES) {
      const what = `GitHub, which did not answer the check "${red.name}". Nothing is wrong with the change. Pave asks once more in a minute`
      await again(NOT_ANSWERED)
      job.say('pave', 'waits', { for: what })
      return { wait: 60, for: what }
    }
    if (!silent && all.filter(pull => pull.title === `${change.title} ${WAS_RED}`).length < TRIES) {
      if ((await places(repo, sha)).moved) return again(WAS_RED)
      if (change.reads) { await again(WAS_RED); return { wait: 120, for: `the news from ${change.reads} to arrive. The check "${red.name}" did not know it yet` } }
    }
    return { wait: 60, for: silent ? `Platform, because GitHub did not answer ${where}, ${TRIES + 1} times in a row. Nothing is wrong with the change` : `Platform, because ${where} is red${found[0] ? `: ${short(found[0].message)}` : ''}`, keep: { number, sha, red: red.name, repository: place } }
  }
  const wait: Turn = { wait: 10, for: check?.output?.title ? `pave-approval, which says: ${check.output.title}` : change.waits ?? `the check ${APPROVAL.check} on pull request ${number}`, keep: { number, sha } }
  if (!LET_IN.includes(check?.conclusion)) return await stuck() ?? wait
  try {
    const done = await repo.put(`/pulls/${number}/merge`, { sha, merge_method: 'squash', commit_title: `${change.title} (#${number})`, commit_message: `${change.message ? await change.message() : ''}\n\nRun record: ${job.record}`.trim() })
    await drop(repo, branch)
    return { done: { number, commit: done.sha } }
  } catch (error) {
    if (!(error instanceof Refused) || ![405, 409, 422].includes(error.status)) throw error
    // Only GitHub knows which checks it needs. A red one that it does not need never gets here.
    return /conflict|not mergeable/i.test(error.message) ? again() : await stuck([...RED, 'cancelled']) ?? wait
  }
}

/** What our shared check calls a part that it could not look at, because GitHub did not answer it. */
const UNREAD = 'Could not be checked'
/** What a check wrote beside its run, without GitHub's own line about the end of the program. */
const foundBy = async (repo: Repository, check: number): Promise<{ title: string; message: string }[]> => ((await repo.news(`/check-runs/${check}/annotations?per_page=100`)).data ?? []).filter((one: any) => one.annotation_level === 'failure' && !/^Process completed with exit code \d+\.$/.test(one.message))
/** One line of it, for a status. In a repository of a team anybody of that team may have written it. */
const short = (text: string): string => { const line = text.replace(/\p{C}+/gu, ' ').replace(/ https:\/\/\S+$/, '').trim().replace(/\.$/, ''); return line.length > 160 ? `${line.slice(0, 159)}…` : line }

/** Is this change on main already? Then a no comes too late. */
export const isMerged = async (github: GitHub, record: string, { repository, title }: Change): Promise<boolean> => (await pullsOf(github.with(repository, { contents: 'write', pull_requests: 'write', checks: 'read' }), `pave/${record}`)).some(pull => pull.title === title && pull.merged_at)
/** The ask ended without a merge: its requests are closed, with one sentence, and nothing of it stays behind. */
export async function close(github: GitHub, record: string, repository: string, why?: string): Promise<void> {
  const repo = github.with(repository, { contents: 'write', pull_requests: 'write' }), branch = `pave/${record}`
  for (const pull of await pullsOf(repo, branch)) if (pull.state === 'open') await repo.patch(`/pulls/${pull.number}`, { state: 'closed', ...(why ? { body: `${pull.body ?? ''}\n\nClosed: ${why}.` } : {}) })
  await drop(repo, branch)
}

// The same question again costs nothing at GitHub while nothing changed.
export const pullsOf = async (repo: Repository, branch: string): Promise<any[]> => (await repo.news(`/pulls?state=all&head=pavedroads:${encodeURIComponent(branch)}&per_page=100`)).data ?? []

async function begin(repo: Repository, branch: string, job: Job, change: Change): Promise<Turn> {
  const top = (await repo.get('/git/ref/heads/main')).object.sha as string, main: Read = path => repo.file(path, top), files = await change.files(main)
  const news: [string, string | null][] = []
  for (const [path, text] of Object.entries(files)) if ((await main(path) ?? null) !== text) news.push([path, text])
  if (news.length === 0) return { done: { nothing: true, commit: top } }
  const tree = await repo.post('/git/trees', { base_tree: top, tree: news.map(([path, text]) => ({ path, mode: '100644', type: 'blob', ...(text === null ? { sha: null } : { content: text }) })) })
  const commit = await repo.post('/git/commits', { message: `${change.title}\n\nRun record: ${job.record}`, tree: tree.sha, parents: [top] })
  try { await repo.post('/git/refs', { ref: `refs/heads/${branch}`, sha: commit.sha }) } catch (error) {
    if (!(error instanceof Refused) || error.status !== 422) throw error
    await repo.patch(`/git/refs/heads/${branch}`, { sha: commit.sha, force: true })          // left by a look that was cut off
  }
  const pull = await repo.post('/pulls', { title: change.title, head: branch, base: 'main', body: [...change.text, '', `Run record: ${job.record}`].join('\n') })
  return { wait: 3, for: change.waits ?? `the check ${APPROVAL.check} on pull request ${pull.number}`, keep: { number: pull.number, sha: commit.sha } }
}

/** Where main stands, and where it stood when this pull request was made. */
async function places(repo: Repository, head: string): Promise<{ top: string; base: string; moved: boolean }> {
  const top = (await repo.news('/git/ref/heads/main')).data.object.sha as string, base = (await repo.news(`/commits/${head}`)).data.parents[0].sha as string
  return { top, base, moved: top !== base }
}
/** Did somebody change the same file on main since this pull request was made? */
async function isOld(repo: Repository, head: string, change: Change): Promise<boolean> {
  const { top, base, moved } = await places(repo, head)
  if (!moved) return false
  for (const path of Object.keys(await change.files(path => repo.file(path, base)))) if (await repo.file(path, top) !== await repo.file(path, base)) return true
  return false
}

async function drop(repo: Repository, branch: string): Promise<void> {
  try { await repo.delete(`/git/refs/heads/${branch}`) } catch (error) { if (!(error instanceof Refused) || ![404, 422].includes(error.status)) throw error }
}
