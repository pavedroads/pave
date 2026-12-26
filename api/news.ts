// GitHub never calls us, so Pave asks each repository what is new. A run of a workflow can leave a file with an ask in it.
// What it may ask for follows from what GitHub says about that run, never from the file.
import { tools } from '@pavedroads/specs/words'
import { isApp } from './apps.ts'
import type { Repository } from './github.ts'
import { sizeLabels } from './labels.ts'
import type { Pave } from './pave.ts'
import { isDigest } from './registry.ts'
import type { Org } from './rights.ts'
import { unzip } from './unzip.ts'
import { takeNews } from './org-news.ts'
import { takeSite } from './site.ts'

const TOOLS: readonly string[] = tools
const DAY = 24 * 3600_000
export type Asked = { ask: string; image?: string; version?: string; images?: { name: string; digest: string }[]; files?: { name: string; sha256: string }[]; sealed?: string }
/** `repository`: the name that we use for it, so a run in product-api-payments is a build of payments. */
export type Origin = { repository: string; team: string; run: number; commit: string; branch: string; event: string; person: string; build: string; pull?: number }
export type Take = (asked: Asked, origin: Origin) => Promise<string | undefined>

/** The parts of our shared build that this run used: `app`, `tool` or `repository`, and the version. */
const sharedIn = (run: any): [string, string][] => (run.referenced_workflows ?? []).flatMap((w: any) => { const [, name, at] = /^pavedroads\/platform-workflows\/\.github\/workflows\/(\w+)\.yml@(?:refs\/tags\/)?(v\d+\.\d+\.\d+)$/.exec(w.path) ?? []; return name ? [[name, at]] : [] })

/** What this run may ask for. Undefined means: nothing. */
export function mayAsk(run: any, repository: string, accepted: Record<string, string[]>): { ask: string; build: string } | undefined {
  if (run.head_repository?.id !== run.repository?.id) return undefined                                  // a fork gets nothing, whatever its branch is called
  const build = (file: string): string | undefined => sharedIn(run).find(([name, at]) => name === file && accepted[file]?.includes(at))?.[1]
  const file = String(run.path).replace('.github/workflows/', '').split('@')[0], onMain = run.head_branch === 'main' && run.event !== 'pull_request'
  if (file === 'ci.yml' && build('app')) return onMain && run.event === 'push' ? { ask: 'image', build: build('app')! } : run.event === 'pull_request' ? { ask: 'preview', build: build('app')! } : undefined
  if (!onMain) return undefined
  // A version is asked for only by the build that Pave itself began. Whoever starts one by hand gets signatures, and no version.
  if (file === 'ci.yml' && TOOLS.includes(repository) && build('tool')) return run.event === 'repository_dispatch' && run.actor?.login === 'pavedroads-pave[bot]' ? { ask: 'version', build: build('tool')! } : undefined
  if (file === 'copy.yml' && repository === 'platform-images') return { ask: 'copy', build: '' }
  if (repository === 'company-org' && ['people.yml', 'settings.yml'].includes(file!)) return { ask: 'news', build: '' }
  if (repository.startsWith('team-')) return { ask: 'site', build: '' }
  return undefined
}

/** The version of our shared build that does not count here yet, when nothing else is missing: once Security adds it, this run may ask. */
export function waitsFor(run: any, repository: string, accepted: Record<string, string[]>): string | undefined {
  if (mayAsk(run, repository, accepted)) return undefined
  const used = sharedIn(run).map(([, at]) => at)
  return mayAsk(run, repository, { app: used, tool: used })?.build
}

export class News {
  readonly pave: Pave
  readonly take: Record<string, Take>
  readonly pace: number
  readonly next = new Map<string, number>()
  readonly labelled = new Set<string>()
  readonly told = new Set<string>()          // the builds that wait for their version, each said once
  constructor(pave: Pave, take: Record<string, Take>, pace = 1) { this.pave = pave; this.take = { site: takeSite(pave), news: takeNews(pave), ...take }; this.pace = pace }

  /** One round: every repository whose time has come. One that does not answer never holds up the others. */
  async look(): Promise<void> {
    const { pave } = this, org = await pave.org(), waits = await this.busy()
    let silent = 0
    for (const [repository, { retired }] of org.owned) {
      if (retired || (this.next.get(repository) ?? 0) > Date.now()) continue
      this.next.set(repository, Date.now() + (waits.has(repository) ? 10_000 : 60_000) * this.pace)
      try { await this.one(repository, org) } catch (error: any) {
        if (error.status !== 404 && error.status !== 422) silent++
        pave.log({ level: 'warn', repository, text: `no news: ${error.message}` })
      }
    }
    if (silent === 0) await pave.heard('github')
  }

  /** Where a build is expected any minute, Pave looks more often. */
  private async busy(): Promise<Set<string>> {
    const rows = await this.pave.records.sql<{ app: string }[]>`select distinct app from records where state = 'open' and app is not null and ask in ('create', 'image', 'preview', 'version')`
    return new Set(rows.map(row => row.app))
  }

  async one(repository: string, org: Org): Promise<void> {
    const { pave } = this, { sql } = pave.records, repo = pave.github.with(repository, { actions: 'read' })
    // `platform-images` tells of each copy that everybody can read, also in a run where another copy went wrong.
    const { data } = await repo.news(`/actions/runs?status=${repository === 'platform-images' ? 'completed' : 'success'}&per_page=50`)
    if (data && !this.labelled.has(repository) && (isApp(repository) || TOOLS.includes(repository))) {
      // New or old, once after each start. Without labels a team can still work, so they never hold up the news.
      await sizeLabels(pave, repository).then(() => this.labelled.add(repository), error => pave.log({ level: 'warn', repository, text: `no labels for the size of a change: ${error.message}` }))
    }
    const fresh = ((data?.workflow_runs ?? []) as any[]).filter(run => Date.now() - Date.parse(run.updated_at) < 3 * DAY)
    const [row] = await sql<{ mark: string }[]>`select mark from seen where source = ${`runs:${repository}`}`, done: string[] = row ? JSON.parse(row.mark) : []
    const open = fresh.filter(run => !done.includes(runKey(run))).reverse(), over: string[] = []        // the oldest first
    if (open.length === 0) return
    const { accepted } = await pave.guardrails()
    for (const run of open) {
      // Whoever takes a new version of the shared build too early loses nothing: such a run is not ticked off, so it goes on by itself once that version counts.
      const key = runKey(run), version = waitsFor(run, repository, accepted)
      if (!version) { await this.run(repository, org, repo, run, accepted); over.push(key); continue }
      if (!this.told.has(key)) pave.log({ level: 'warn', repository, run: run.id, text: `this build waits: ${version} of our shared build does not count here yet. Security adds it to build-versions.yaml in security-guardrails` })
      this.told.add(key)
    }
    if (over.length > 0) {
      const mark = JSON.stringify([...done, ...over].slice(-200))
      await sql`insert into seen (source, mark, at) values (${`runs:${repository}`}, ${mark}, ${new Date(Date.now())}) on conflict (source) do update set mark = excluded.mark, at = excluded.at`
    }
  }

  private async run(repository: string, org: Org, repo: Repository, run: any, accepted: Record<string, string[]>): Promise<void> {
    const { pave } = this, may = mayAsk(run, repository, accepted), team = org.owned.get(repository)?.team
    if (!may || !team || !this.take[may.ask]) return
    const { artifacts } = (await repo.get(`/actions/runs/${run.id}/artifacts?name=pave-request&per_page=10`)) ?? {}, left = artifacts?.find((one: any) => one.name === 'pave-request' && !one.expired)
    if (!left) return
    const packed = await repo.bytes(`/actions/artifacts/${left.id}/zip`), text = packed && unzip(packed).get('pave-request.json')?.toString('utf8')
    const asked = text && readAsk(text)
    if (!asked || asked.ask !== may.ask) return pave.log({ level: 'warn', repository, run: run.id, text: `the run asks for ${asked ? asked.ask : 'something we do not understand'}, and it may ask for ${may.ask}` })
    const record = await this.take[may.ask]!(asked, {
      repository, team, run: run.id, commit: run.head_sha, branch: run.head_branch, event: run.event, build: may.build, person: await this.person(org, run), ...(run.pull_requests?.[0] ? { pull: run.pull_requests[0].number } : {}),
    })
    if (record) pave.log({ level: 'info', repository, run: run.id, ask: asked.ask, record })
  }

  /** Whose change it was. Behind a commit of Pave stands whoever asked for it. */
  private async person(org: Org, run: any): Promise<string> {
    const login = String(run.actor?.login ?? '').toLowerCase(), record = /Run record: ([A-Z]+-\d+)/.exec(run.head_commit?.message ?? '')?.[1]
    if (org.accounts.has(login)) return org.accounts.get(login)!
    return (login === 'pavedroads-pave[bot]' && record && (await this.pave.records.row(record))?.person) || 'pave'
  }
}
const runKey = (run: any): string => String(run.id)

/** Refuses a file that says more, or something else, than the contract. */
export function readAsk(text: string): Asked | undefined {
  let read: any
  try { read = JSON.parse(text) } catch { return undefined }
  const { apiVersion, kind, ask, ...rest } = read ?? {}, only = (...keys: string[]) => Object.keys(rest).every(key => keys.includes(key))
  if (apiVersion !== 'pavedroads.dev/v1' || kind !== 'Request') return undefined
  const images = (list: any): boolean => Array.isArray(list) && list.length > 0 && list.every((one: any) => /^[a-z][a-z0-9-]*$/.test(one?.name) && isDigest(one?.digest))
  if (['image', 'preview'].includes(ask) && only('image') && isDigest(rest.image)) return { ask, image: rest.image }
  if (ask === 'version' && only('version', 'images', 'files') && /^v\d+\.\d+\.\d+$/.test(rest.version) && (rest.images === undefined || images(rest.images)) && (rest.files === undefined || Array.isArray(rest.files)) && (rest.images || rest.files)) return { ask, ...rest }
  if (ask === 'copy' && only('images') && images(rest.images)) return { ask, images: rest.images }
  if (ask === 'site' && only()) return { ask }
  if (ask === 'news' && only('sealed') && /^[A-Za-z0-9_-]{80,}$/.test(rest.sealed)) return { ask, sealed: rest.sealed }
  return undefined
}
