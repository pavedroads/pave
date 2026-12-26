// Plays `tool.yml` of `platform-workflows`: a merge refreshes the draft of a tool, and a start by Pave signs everything, puts it at the draft and asks for the version.
import { createHash } from 'node:crypto'
import type { Release, Run } from '../../test/github.ts'
import { BUILD_RECORD, PARTS_LIST, workflow } from '../proofs.ts'
import { MANIFEST } from '../registry.ts'
import type { World } from './world.ts'

export const sum = (data: Buffer | string): string => `sha256:${createHash('sha256').update(data).digest('hex')}`
/** What a test may let go wrong while everything is signed. */
export type Wrong = { signer?: string; commit?: string; noFile?: string; noParts?: string; breaks?: string; says?: (request: any) => any; leaves?: (draft: Release) => void }
type Makes = { images?: string[]; files?: string[] }

/** A tool with v1.0.0 out, one change merged since then, and the draft of v1.0.1. */
export function tool(w: World, name: string, makes: Makes = {}, change = 'Give Maven the patience that its store asks for (#11; written by mateo-ruiz)') {
  const { github } = w, list = [...(makes.images ?? []), ...(makes.files ?? [])].length > 0
  if (!github.file('company-org', 'repositories.yaml')!.includes(`${name}:`)) github.commit('company-org', { 'repositories.yaml': `${github.file('company-org', 'repositories.yaml')}${name}: platform\n` })
  if (!github.repos.has(name)) github.addRepo(name, { 'README.md': name })
  if (list) github.commit(name, { 'tool.yaml': `${makes.images ? `images: {${makes.images.map(one => `${one}: ${one}`).join(', ')}}\n` : ''}${makes.files ? `files: [${makes.files.join(', ')}]\n` : ''}` })
  const repo = github.repo(name), first = github.main(name).sha
  repo.refs.set('tags/v1.0.0', first)
  repo.releases.unshift({ id: ++github.count, tag_name: 'v1.0.0', name: 'v1.0.0', body: `The first version.\n\nCommit: ${first}\n`, draft: false, prerelease: false, target_commitish: first, published_at: new Date().toISOString() })
  let handled = repo.events.length, since: number | undefined
  const looks = () => github.asked.filter(one => one.method === 'GET' && one.path.includes(`/${name}/actions/workflows/ci.yml/runs?event=repository_dispatch`)).length
  const it = {
    repo, wrong: {} as Wrong, builds: 0,
    /** GitHub shows a run some moments after somebody started it: only when Pave has looked for it this often. Counted in looks, so it is the same on a slow machine. */
    slow: 0,
    /** Somebody merges, and the draft names the new commit. A draft with a run record is left alone, and the next number begins. */
    merge: (text: string, files: Record<string, string> = { [`change-${++github.count}`]: 'x' }): string => {
      const { sha } = github.commit(name, files, text), held = repo.releases.filter(one => one.draft && /^Run record: /m.test(one.body)).length, open = repo.releases.find(one => one.draft && !/^Run record: /m.test(one.body))
      const version = `v1.0.${1 + held}`, body = `What is new since v1.0.0.\n\n${[text, ...(open ? wordsIn(open.body) : [])].map(line => `- ${line}`).join('\n')}\n\nCommit: ${sha}\n`
      if (open) Object.assign(open, { body, target_commitish: sha, assets: [] })
      else repo.releases.unshift({ id: ++github.count, tag_name: version, name: version, body, draft: true, prerelease: false, target_commitish: sha, published_at: null, assets: [] })
      return sha
    },
    draft: (version = 'v1.0.1'): Release => repo.releases.find(one => one.tag_name === version)!,
    /** Every start that nobody looked at yet. */
    turn: () => {
      while (handled < repo.events.length) {
        const { type, payload, by } = repo.events[handled]!
        if (type === 'release' && looks() - (since ??= looks()) < it.slow) return
        handled++; since = undefined
        if (type === 'release') build(payload as { version: string; commit: string }, by)
      }
    },
  }
  const build = ({ version, commit }: { version: string; commit: string }, by: string): void => {
    const { wrong } = it, draft = repo.releases.find(one => one.draft && one.tag_name === version), at = github.main(name).sha, moved = commit !== at, about: Partial<Omit<Run, 'artifacts'>> = { event: 'repository_dispatch', by, head: at, shared: [{ path: 'pavedroads/platform-workflows/.github/workflows/tool.yml@refs/tags/v1.3.0', ref: 'refs/tags/v1.3.0' }] }
    it.builds++
    if (moved || wrong.breaks || !draft) return void github.run(name, { ...about, conclusion: 'failure', jobs: [{ name: 'tool / check', conclusion: 'failure', steps: [{ name: moved ? 'Is it still the commit that somebody said yes to?' : wrong.breaks ?? 'Is there a draft?', conclusion: 'failure' }] }] })
    const signer = wrong.signer ?? workflow('platform-workflows', 'tool.yml', 'v1.3.0'), statement = { signer, repository: name, branch: 'main', commit: wrong.commit ?? commit, predicate: {} }
    const images = (makes.images ?? []).map(one => {
      const digest = w.registry.manifest(`pavedroads/${one}`, { schemaVersion: 2, mediaType: MANIFEST, config: w.registry.blob(`pavedroads/${one}`, '{}'), layers: [], annotations: { commit, one, build: it.builds } })
      for (const type of [BUILD_RECORD, PARTS_LIST]) if (!(type === PARTS_LIST && wrong.noParts === one)) w.sign(one, digest, { type, ...statement })
      return { name: one, digest }
    })
    const files = (list ? makes.files ?? [] : [`${name}.tgz`]).map(file => {
      const data = Buffer.from(`${file} of ${name} at ${commit}`), sha256 = sum(data).slice(7)
      if (wrong.noFile !== file) repo.proofs.set(sum(data), [{ type: BUILD_RECORD, ...statement }])
      return { file, data, sha256 }
    })
    draft.assets = files.map(({ file, data }) => ({ id: ++github.count, name: file, data }))
    draft.body = draft.body.replace(/^Commit: /m, `${images.map(one => `Image: ghcr.io/pavedroads/${one.name}@${one.digest}\n`).join('')}Commit: `)
    wrong.leaves?.(draft)
    const request = { apiVersion: 'pavedroads.dev/v1', kind: 'Request', ask: 'version', version, ...(images.length ? { images } : {}), ...(files.length ? { files: files.map(({ file, sha256 }) => ({ name: file, sha256 })) } : {}) }
    github.run(name, { ...about, artifacts: { 'pave-request': { 'pave-request.json': JSON.stringify(wrong.says?.(request) ?? request) } } })
  }
  it.merge(change)
  return it
}
const wordsIn = (body: string): string[] => body.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2))
