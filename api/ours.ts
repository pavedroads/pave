// What stands on `main` of our own repositories, read as a whole and kept for a few seconds. Only `main` counts, never a branch.
// While GitHub is silent, what we read last still counts, also after a restart. Half an answer never does.
import { Silent, type GitHub } from './github.ts'
import { untar } from './org.ts'
import type { Sql } from './records.ts'

export type Tree = { commit: string; files: Map<string, string> }
type Kept = { tree: Tree; at: number }
type Shelf = { read: (repository: string) => Promise<Tree | undefined>; write: (repository: string, tree: Tree) => Promise<void> }
/** Who may do what, which images are blocked, and what runs where: without these three nobody could go back while GitHub is silent. Without the cards nobody could stop an agent. */
const NEEDED = ['company-org', 'security-guardrails', 'platform-deployments', 'platform-agents']
export const keptIn = (sql: Sql): Shelf => ({
  read: async repository => { const [row] = await sql<{ mark: string }[]>`select mark from seen where source = ${`main:${repository}`}`, { commit, files } = row ? JSON.parse(row.mark) : {}; return row && { commit, files: new Map(files) } },
  write: async (repository, { commit, files }) => { await sql`insert into seen (source, mark, at) values (${`main:${repository}`}, ${JSON.stringify({ commit, files: [...files] })}, ${new Date(Date.now())}) on conflict (source) do update set mark = excluded.mark, at = excluded.at` },
})

export class Ours {
  readonly github: GitHub
  readonly fresh: number
  readonly kept = new Map<string, Kept>()
  readonly asking = new Map<string, { answer: Promise<Tree>; began: number }>()
  readonly shelf: Shelf | undefined
  constructor(github: GitHub, fresh = 15_000, shelf?: Shelf) { this.github = github; this.fresh = fresh; this.shelf = shelf }

  /** Everything on `main`. `newest`: as it stands now, also when we asked a second ago. */
  async main(repository: string, newest = false): Promise<Tree> {
    const had = this.kept.get(repository)
    if (had && !newest && Date.now() - had.at < this.fresh) return had.tree
    const asked = this.question(repository, newest)
    // Whoever has something older does not wait long for GitHub. The question goes on, and its answer counts for the next one.
    const enough = had && !newest ? [new Promise<never>((_, no) => setTimeout(() => no(new Silent('GitHub does not answer')), this.github.settings.patience.short).unref())] : []
    try { return await Promise.race([asked, ...enough]) } catch (error) {
      if (!(error instanceof Silent) || newest) throw error
      const old = had?.tree ?? (NEEDED.includes(repository) ? await this.shelf?.read(repository) : undefined)
      if (!old) throw error
      if (!had) this.kept.set(repository, { tree: old, at: 0 })                                 // old, so the next question goes to GitHub again
      return old
    }
  }

  async file(repository: string, path: string): Promise<string | undefined> { return (await this.main(repository)).files.get(path) }

  /** One question at a time. Its answer can be as old as its beginning, so whoever has just changed something waits for its end and asks again. */
  private async question(repository: string, newest: boolean): Promise<Tree> {
    const running = this.asking.get(repository)
    if (running && !newest && Date.now() - running.began < this.fresh) return running.answer
    await running?.answer.catch(() => undefined)
    const next = this.asking.get(repository)                                                    // somebody else waited too and was quicker: that one began after us
    if (next) return next.answer
    const answer = this.ask(repository).finally(() => this.asking.delete(repository))
    this.asking.set(repository, { answer, began: Date.now() })
    return answer
  }

  private async ask(repository: string): Promise<Tree> {
    const repo = this.github.with(repository, { contents: 'read' }), head = (await repo.news('/git/ref/heads/main')).data?.object.sha as string | undefined
    if (!head) throw new Silent(`${repository} has no main yet`)
    let tree = this.kept.get(repository)?.tree
    if (tree?.commit !== head) {
      const packed = await repo.bytes(`/tarball/${head}`)
      if (!packed) throw new Silent(`GitHub does not give ${repository} at ${head.slice(0, 7)}`)
      tree = { commit: head, files: untar(packed) }
      if (NEEDED.includes(repository)) await this.shelf?.write(repository, tree)
    }
    this.kept.set(repository, { tree, at: Date.now() })
    return tree
  }
}
