// What stands on `main` of our own repositories, read as a whole and kept for a few seconds. Only `main` counts, never a branch.
// While GitHub is silent, what we read last still counts. Half an answer never does.
import { Silent, type GitHub } from './github.ts'
import { untar } from './org.ts'

export type Tree = { commit: string; files: Map<string, string> }
type Kept = { tree: Tree; at: number }

export class Ours {
  readonly github: GitHub
  readonly fresh: number
  readonly kept = new Map<string, Kept>()
  readonly asking = new Map<string, Promise<Tree>>()
  constructor(github: GitHub, fresh = 15_000) { this.github = github; this.fresh = fresh }

  /** Everything on `main`. `newest`: ask now, also when we asked a second ago. */
  async main(repository: string, newest = false): Promise<Tree> {
    const had = this.kept.get(repository)
    if (had && !newest && Date.now() - had.at < this.fresh) return had.tree
    let asked = this.asking.get(repository)
    if (!asked) {
      asked = this.ask(repository).finally(() => this.asking.delete(repository))
      this.asking.set(repository, asked)
    }
    try { return await asked } catch (error) {
      if (error instanceof Silent && had && !newest) return had.tree
      throw error
    }
  }

  async file(repository: string, path: string): Promise<string | undefined> { return (await this.main(repository)).files.get(path) }

  private async ask(repository: string): Promise<Tree> {
    const repo = this.github.with(repository, { contents: 'read' }), head = (await repo.news('/git/ref/heads/main')).data?.object.sha as string | undefined
    if (!head) throw new Silent(`${repository} has no main yet`)
    let tree = this.kept.get(repository)?.tree
    if (tree?.commit !== head) {
      const packed = await repo.bytes(`/tarball/${head}`)
      if (!packed) throw new Silent(`GitHub does not give ${repository} at ${head.slice(0, 7)}`)
      tree = { commit: head, files: untar(packed) }
    }
    this.kept.set(repository, { tree, at: Date.now() })
    return tree
  }
}
