// New versions of what others make. One file in `company-org` says where Dependabot looks and when. Pave copies the blocks that fit a repository into its own file, by pull request, and puts a changed copy right.
// When there is a new copy of a base image, Pave makes Dependabot look at once in each repository that stands on it.
import { basename, dirname } from 'node:path/posix'
import { parse, parseDocument, type YAMLMap, type YAMLSeq } from 'yaml'
import { bring } from './changes.ts'
import { Refused } from './github.ts'
import type { Take } from './news.ts'
import type { Pave } from './pave.ts'
import { digestOf } from './records.ts'
import type { Handler } from './steps.ts'

export const COPY = '.github/dependabot.yml', OURS = 'settings/dependabot.yml'
type Block = { 'package-ecosystem': string; directory?: string; directories?: string[] }

/** The files of `repository` that this kind of block reads in one folder. `**` stands for every folder. */
function read(repository: string, kind: string, folder: string, paths: string[]): string[] {
  const at = folder.replace(/^\/+|\/+$/g, ''), here = at.includes('*') ? paths : paths.filter(path => dirname(path) === (at || '.')), called = (form: RegExp) => here.filter(path => form.test(basename(path)))
  switch (kind) {
    // An image that runs is changed by a release, never by Dependabot. The cards in `platform-images` name an image each.
    case 'docker': return repository === 'platform-deployments' ? [] : called(repository === 'platform-images' ? /^(Dockerfile|.+\.yaml)$/ : /^Dockerfile$/)
    case 'maven': return called(/^pom\.xml$/)
    case 'npm': return called(/^package\.json$/)
    case 'helm': return called(/^Chart\.yaml$/)
    case 'github-actions': return [...called(/^action\.ya?ml$/), ...(at === '' ? paths.filter(path => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(path)) : [])]
    default: return []
  }
}

/** The copy for one repository: each block whose folders all hold something to look at. Of two blocks of one kind the one that reads more wins, and the first when both read the same. */
export function copyFor(ours: string, repository: string, paths: string[]): string | undefined {
  const doc = parseDocument(ours.replace(/^(\s*#.*\n|\s*\n)+/, '')), blocks = (doc.toJS()?.updates ?? []) as Block[], best = new Map<string, { block: Block; reads: number }>()
  for (const block of blocks) {
    const kind = block['package-ecosystem'], each = (block.directories ?? [block.directory ?? '/']).map(folder => read(repository, kind, folder, paths)), reads = new Set(each.flat()).size
    if (each.every(files => files.length > 0) && reads > (best.get(kind)?.reads ?? 0)) best.set(kind, { block, reads })
  }
  if (best.size === 0) return undefined
  const kept = new Set([...best.values()].map(one => one.block)), list = doc.get('updates') as YAMLSeq
  list.items = list.items.filter((_, i) => kept.has(blocks[i]!))
  doc.commentBefore = ` A copy of the blocks in company-org/${OURS} that fit this repository. Pave makes it, so change it there.`
  if (doc.contents) (doc.contents as YAMLMap).spaceBefore = false
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false })
}
/** The same for Dependabot, whatever the words beside it and the order of the blocks. */
export function same(a: string, b: string): boolean {
  const all = (text: string) => { const { updates = [], ...rest } = parse(text) ?? {}; return JSON.stringify([rest, updates.map((block: unknown) => JSON.stringify(block)).sort()]) }
  try { return all(a) === all(b) } catch { return false }
}

/** A new app has its copy from its first commit on. */
export async function withCopy(pave: Pave, app: string, files: Map<string, string>): Promise<Map<string, string>> {
  const ours = await pave.ours.file('company-org', OURS), copy = ours && copyFor(ours, app, [...files.keys()])
  return copy ? new Map([...files, [COPY, copy]]) : files
}

export class Copies {
  readonly pave: Pave
  constructor(pave: Pave) { this.pave = pave }

  /** One look at each repository. While nothing changed there, GitHub answers for nothing. It asks for one copy in each look, so GitHub's machines keep time for everybody else's checks. */
  async look(): Promise<void> {
    const { pave } = this, org = await pave.org(), ours = await pave.ours.file('company-org', OURS)
    if (!ours) return
    for (const [repository, { team, retired }] of org.owned) {
      if (retired) continue
      try { if (await this.one(repository, team, ours)) return } catch (error: any) { pave.log({ level: 'warn', repository, text: `no look at ${COPY}: ${error.message}` }) }
    }
  }

  /** True when it asked. */
  private async one(repository: string, team: string, ours: string): Promise<boolean> {
    const { pave } = this, repo = pave.github.with(repository, { contents: 'read' }), { data } = await repo.news('/git/trees/main?recursive=1'), files = ((data?.tree ?? []) as { path: string; type: string; sha: string }[]).filter(one => one.type === 'blob')
    const wanted = copyFor(ours, repository, files.map(one => one.path)), sha = files.find(one => one.path === COPY)?.sha
    if (!wanted) return false
    const there = sha && await repo.file(COPY)
    if (there && same(there, wanted)) return false
    if (files.some(one => one.path === 'app.yaml') && await this.waits(repository)) return false
    // Asked once for what stands there and what we want. When somebody closes the request, that is an answer. When somebody changes a finished copy, Pave asks again.
    const { sql } = pave.records, [had] = await sql<{ n: string }[]>`select count(*) as n from records r join entries e on e.record = r.record and e.n = 1 where r.ask = 'dependabot' and r.state = 'done' and e.data->>'repository' = ${repository}`
    const { record, joined } = await pave.records.begin({
      ask: 'dependabot', team, person: 'pave', what: { repository, says: sha ? `${COPY} says something else than company-org` : `${COPY} is missing` }, caller: 'dependabot', key: digestOf({ repository, sha: sha ?? '', wanted, had: had?.n ?? '0' }),
      steps: [{ name: 'dependabot', input: { repository, text: wanted } }],
    })
    void pave.steps.go(record)
    return !joined
  }

  /** A merge in an app is a new version, and that begins its 30 minutes in staging anew. So an app gets its copy when nothing of it is under way or waits for a release. */
  private async waits(app: string): Promise<boolean> {
    const { pave } = this, [open] = await pave.records.sql`select 1 from records where app = ${app} and state = 'open' limit 1`, [staging, production] = [await pave.cell(app, 'staging'), await pave.cell(app, 'production')]
    return open !== undefined || staging?.image !== production?.image
  }
}

/** For the loops of the program. */
export const looksAtCopies = (pave: Pave): (() => Promise<void>) => { const copies = new Copies(pave); return () => copies.look() }

export function dependabotSteps(pave: Pave): Record<string, Handler> {
  const copy: Handler = async job => {
    const { repository, text } = job.input, turn = await bring(pave.github, job, {
      repository, title: 'Say where Dependabot looks for new versions', waits: 'the check of pave-approval', files: async () => ({ [COPY]: text }),
      text: [`Dependabot looks here for new versions of ${(parse(text).updates as Block[]).map(block => block['package-ecosystem']).join(', ')}.`, '', `This is a copy. Where it looks and when stands in \`${OURS}\` of \`company-org\`, for all repositories in one place.`],
    })
    if ('done' in turn) job.say('pave', 'copied', { repository, ...turn.done })
    return turn
  }
  return { dependabot: copy }
}

/** `platform-images` has a new copy of a base image. Each repository that stands on it hears of it once, and Dependabot opens its pull request there. */
export const takeCopy = (pave: Pave): Take => async asked => {
  const { sql } = pave.records, org = await pave.org(), told: string[] = []
  for (const [repository, { retired }] of org.owned) {
    if (retired) continue
    const text = await pave.github.with(repository, { contents: 'read' }).file('Dockerfile').catch(error => { if (error instanceof Refused) return undefined; throw error })
    for (const { name, digest } of asked.images!) {
      const source = `copy:${repository}/${name}`
      if (!text || !new RegExp(`${pave.settings.images}/images/${name}[:@\\s]`).test(text) || text.includes(digest)) continue
      const [had] = await sql<{ mark: string }[]>`select mark from seen where source = ${source}`
      if (had?.mark === digest) continue
      // A repository without the block `docker` can't look yet. When it gets one, Dependabot looks by itself.
      try { await pave.github.with(repository, { contents: 'write' }).post('/dependabot/updates', { package_ecosystem: 'docker', directory: '/' }) } catch (error) {
        if (!(error instanceof Refused)) throw error
        pave.log({ level: 'warn', repository, text: `Dependabot does not look for ${name}: ${error.message}` }); continue
      }
      await sql`insert into seen (source, mark, at) values (${source}, ${digest}, ${new Date(Date.now())}) on conflict (source) do update set mark = excluded.mark, at = excluded.at`
      told.push(`${repository}: ${name}`)
    }
  }
  if (told.length > 0) pave.log({ level: 'info', text: `Dependabot looks for a new base image in ${told.join(', ')}` })
  return undefined
}
