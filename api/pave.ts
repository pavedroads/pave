// What every call and every step needs, in one place. `main.ts` makes the real one, the tests make one with stand-ins.
import { parse } from 'yaml'
import { pagesOf, placeOf, type Cell, type Opens } from '../cells/cells.ts'
import { isApp, namesOf, onGitHub, ownedIn, type List } from './apps.ts'
import { readApp, type AppFile, type Versions } from './cell.ts'
import type { Figures } from './figures.ts'
import { Refused, type GitHub } from './github.ts'
import type { Store as Lines } from './logs.ts'
import type { Maps } from './maps.ts'
import { Ours } from './ours.ts'
import type { Checker } from './proofs.ts'
import type { Records } from './records.ts'
import type { Registry } from './registry.ts'
import { full, orgOf, type Org } from './rights.ts'
import type { Steps } from './steps.ts'

export type Settings = {
  base: string                                  // pavedroads.localhost:7080: every address of ours ends with it
  handbook: string                              // where the pages of a no stand
  images: string                                // ghcr.io/pavedroads
  people: string                                // the program beside the sign-in that takes orders of pave-approval
  doors: Record<string, string>                 // environment -> how this program reaches the door of its cluster, when not by the public address
}
export type Place = 'development' | 'staging' | 'production'
export const PLACES: Place[] = ['development', 'staging', 'production']

export class Pave {
  readonly settings: Settings
  readonly records: Records
  readonly github: GitHub
  readonly ours: Ours
  readonly maps: Maps
  readonly registry: Registry
  readonly proofs: Checker
  readonly log: (line: object) => void
  readonly lines?: Lines                        // where the lines of the apps are
  readonly figures?: Figures                    // the store of figures. Without it the pages say that they wait for it
  steps!: Steps                                 // set once the steps know this Pave
  readonly good = new Map<string, number>()     // the last good moment of each loop
  began = Date.now()                            // whoever was not heard yet had all the time since then

  constructor(parts: { settings: Settings; records: Records; github: GitHub; maps: Maps; registry: Registry; proofs: Checker; ours?: Ours; figures?: Figures; lines?: Lines; log?: (line: object) => void }) {
    this.settings = parts.settings; this.records = parts.records; this.github = parts.github; this.maps = parts.maps; this.registry = parts.registry; this.proofs = parts.proofs
    this.figures = parts.figures; this.lines = parts.lines
    this.ours = parts.ours ?? new Ours(parts.github); this.log = parts.log ?? (line => console.log(JSON.stringify({ at: new Date().toISOString(), ...line })))
    // Only an app has two names. Whatever is ours has one, and `company-org` itself is read under it.
    this.github.names = async (name, newest) => {
      const names = isApp(name) ? namesOf(await this.owned(newest), name) : [name]
      if (!names[0]) throw new Refused(`company-org has more than one line for ${name}`, 404)        // GitHub is not asked for a repository without a name
      return names
    }
  }

  address(name: string): string { return `http://${name}.${this.settings.base}` }
  page(record: string): string { return `${this.address('portal')}/records/${record}` }
  yesPage(record: string): string { return `${this.address('approve')}/requests/${record}` }
  /** Where a person can open this app, or its test copy for a pull request, the best address first. Empty: it has no page there. Whoever shows an address of an app asks here. */
  opensAt(cell: Opens, pullRequest?: number): string[] { return pagesOf(cell, placeOf(cell, pullRequest)).map(name => this.address(name)) }

  async org(newest = false): Promise<Org> {
    const org = orgOf(await this.ours.main('company-org', newest))
    this.records.named = who => full(org, who)
    return org
  }
  /** Every app and every repository of ours, with the name that GitHub has for it. */
  async owned(newest = false): Promise<List> { return ownedIn(await this.ours.main('company-org', newest)) }
  /** How GitHub calls the repository of an app now: product-api-payments. */
  async repositoryOf(app: string): Promise<string> { return namesOf(await this.owned(), app)[0]! }
  /** The same as a link, or a page of it: https://github.com/pavedroads/product-api-payments/pull/3. */
  async onGitHub(app: string, path = ''): Promise<string> { return onGitHub(await this.owned(), app, path) }
  /** The cell file of an app as it stands on main. */
  async cell(app: string, environment: string, newest = false): Promise<Cell | undefined> {
    const text = (await this.ours.main('platform-deployments', newest)).files.get(cellPath(app, environment))
    return text === undefined ? undefined : parse(text)
  }
  async cells(environment: string): Promise<Cell[]> {
    const { files } = await this.ours.main('platform-deployments')
    return [...files].filter(([path]) => path.startsWith('apps/') && path.endsWith(`/${environment}.yaml`)).map(([, text]) => parse(text) as Cell)
  }
  /** app.yaml as it stands at a commit. A commit never changes, so it is asked for once. */
  private readonly apps = new Map<string, AppFile | undefined>()
  async appFile(app: string, commit: string): Promise<AppFile | undefined> {
    const key = `${app} ${commit}`
    if (!this.apps.has(key) || commit === 'main') {
      const text = await this.github.with(app, { contents: 'read' }).file('app.yaml', commit)
      if (this.apps.size > 200) this.apps.clear()
      this.apps.set(key, text === undefined ? undefined : readApp(text))
    }
    return this.apps.get(key)
  }

  /** The versions of our shared builds that count, and the images that nobody may start. */
  async guardrails(newest = false): Promise<{ accepted: Record<string, string[]>; blocked: Set<string>; files: Map<string, string> }> {
    const { files } = await this.ours.main('security-guardrails', newest)
    return { accepted: parse(files.get('build-versions.yaml') ?? '') ?? {}, blocked: new Set((parse(files.get('blocked.yaml') ?? '') ?? []).map(String)), files }
  }
  /** Which version of each type goes with a version of the shared build. */
  async types(build: string): Promise<Versions> {
    const all: Record<string, Versions> = parse(await this.ours.file('platform-archetypes', 'versions.yaml') ?? '') ?? {}, found = all[build]
    if (!found) throw new Error(`platform-archetypes/versions.yaml has no line for ${build}`)
    return found
  }

  async heard(loop: string): Promise<void> { this.good.set(loop, Date.now()) }
}

export const cellPath = (app: string, environment: string): string => `apps/${app}/${environment}.yaml`
export const isPractice = (app: string): boolean => app.startsWith('practice-')
