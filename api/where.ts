// What runs where, on the front of each app's repository: GitHub's own list of deployments, with one entry for each version that comes to a place.
// What is true comes from the release controller and from our open asks. Each look compares that with what GitHub was told last, and tells only the difference.
// So a look that was cut off, or comes an hour late, tells nothing twice and leaves nothing out.
import type { Release, State } from '../cells/cells.ts'
import type { Repository } from './github.ts'
import type { Stand } from './maps.ts'
import { PLACES, type Pave } from './pave.ts'

/** GitHub's words for: waiting, on its way, live, failed or gone back, and over. */
type Word = 'pending' | 'in_progress' | 'success' | 'failure' | 'inactive'
export type Line = { key: string; version: string; image: string; record: string; word: Word; text: string }
/** An open release: which image, which ask, whether somebody still has to say yes. */
export type Asked = { record: string; version: string; image: string; waits?: string }
/** What GitHub knows. `n` counts the entries of one place, `id` is GitHub's number for this one, 0 until we have it. `opens` is the address behind GitHub's button, '' when there is none. Not there: nobody wrote down yet what GitHub was told. */
type Told = Line & { id: number; n: number; opens?: string }
type Mark = { n: number; lines: Told[] }

const WAY: Record<string, string> = {
  new: 'Starts', closed: 'Runs, and opens after ten healthy minutes', starting: 'Starts beside the old version', ten: 'Gets 10 of 100 calls', fifty: 'Gets 50 of 100 calls', all: 'Gets every call, and we still watch it', settling: 'Gets every call, and we still watch it', moving: 'Gets every call, and we still watch it',
  silent: 'Waits: no figures arrive, so the old version has every call', returning: 'Comes back',
}
const BACK = 'Went back to '
const lineOf = ({ version, image, record }: Pick<Release, 'version' | 'image' | 'record'>, word: Word, text: string): Line => ({ key: `${record} ${image}`, version, image, record, word, text })

/** What is true in one place now: what runs, what is on its way, and what waits. Live means healthy, with every call. */
export function truth(environment: string, state: State | undefined, asked?: Asked): Line[] {
  const { main, next, step = '', held = false, paused = [], ill = '' } = state ?? {}, lines: Line[] = []
  if (step === 'retired') return []
  const again = held && ['returned', 'settling', 'moving'].includes(step) ? next : undefined      // somebody went back after the release had ended: `next` is the old version
  const live = (one: Release) => (step === 'latest' && ill && Date.now() - Date.parse(ill) > 300_000 ? lineOf(one, 'failure', 'Not healthy') : lineOf(one, 'success', 'Live'))
  if (main && paused.includes('*')) lines.push(lineOf(main, 'inactive', 'Stopped'))
  else if (main && environment !== 'production') lines.push(step === 'healthy' ? lineOf(main, 'success', 'Healthy') : step === 'unhealthy' ? lineOf(main, 'failure', 'Not healthy') : lineOf(main, 'in_progress', 'Starts'))
  else if (main) lines.push(['new', 'closed'].includes(step) ? lineOf(main, 'in_progress', WAY[step]!) : again ? lineOf(main, 'failure', `${BACK}${again.version}`) : live(main))
  if (next && main) lines.push(step === 'back' ? lineOf(next, 'failure', `${BACK}${main.version}`) : again ? live(next) : lineOf(next, 'in_progress', WAY[step] ?? 'On its way'))
  if (asked && ![main?.image, next?.image].includes(asked.image)) lines.push(asked.waits ? lineOf(asked, 'pending', `Waits for ${asked.waits}`) : lineOf(asked, 'in_progress', 'Agreed, and starts soon'))
  return lines
}

const numbers = (version: string): number[] => (version.match(/\d+/g) ?? []).map(Number)
const older = (a: string, b: string): boolean => { const [x, y] = [numbers(a), numbers(b)], at = x.findIndex((n, i) => n !== y[i]); return at >= 0 && x[at]! < y[at]! }
/** The last word about an entry that is not true any more. Undefined: it had its last word. */
function last(old: Told, now: Line[]): [Word, string] | undefined {
  const here = now.find(line => line.word === 'success') ?? now[0]
  if (old.text.startsWith(BACK) || (old.word === 'inactive' && !here)) return undefined
  if (old.word === 'pending') return ['inactive', 'It did not go live']
  if (!here) return ['inactive', 'It does not run here any more']
  if (older(here.version, old.version)) return ['failure', `${BACK}${here.version}`]
  return ['inactive', here.version === old.version ? 'A newer build took its place' : `${here.version} took its place`]
}

export class Where {
  readonly pave: Pave
  readonly pace: number
  readonly quiet = new Map<string, number>()                     // an app whose repository says no is left alone for five minutes, and for 30 seconds when GitHub is silent
  constructor(pave: Pave, pace = 1) { this.pave = pave; this.pace = pace }

  /** One look at every app and place. Where nothing changed, GitHub is not asked. */
  async look(): Promise<void> {
    const { pave } = this, { sql } = pave.records, org = await pave.org()
    const [stands, asks, marks] = await Promise.all([
      pave.maps.all(),
      sql<{ app: string; record: string; input: any; step: string; back: boolean }[]>`select r.app, r.record, s.input, s.name as step, s.result->'keep' ? 'told' as back from records r join lateral (select name, input, result from steps where record = r.record and state <> 'done' order by n limit 1) s on true where r.ask = 'release' and r.state = 'open' order by r.asked_at`,
      sql<{ source: string; mark: string }[]>`select source, mark from seen where source like 'where:%'`,
    ])
    const known = new Map(marks.map(row => [row.source, JSON.parse(row.mark) as Mark])), apps = new Set([...stands.map(stand => stand.app), ...asks.map(ask => ask.app), ...[...known.keys()].map(source => source.slice(6).split('/')[0]!)])
    for (const app of apps) {
      const line = org.repositories.get(app)
      if (!line || line.retired || (this.quiet.get(app) ?? 0) > Date.now()) continue
      try {
        for (const environment of PLACES) {
          const stand = stands.find(one => one.app === app && one.environment === environment), open = environment === 'production' ? asks.find(ask => ask.app === app) : undefined
          await this.place(app, environment, truth(environment, stand?.state, open && this.asked(open, stand)), known.get(`where:${app}/${environment}`) ?? { n: 0, lines: [] })
        }
      } catch (error: any) {
        this.quiet.set(app, Date.now() + (error.status === 503 ? 30_000 : 300_000) * this.pace)
        pave.log({ level: 'warn', app, text: `GitHub does not show what runs where: ${error.message}` })
      }
    }
  }

  /** The open release, until the release controller has it. It went back when the controller refused it, or when its record says so. */
  private asked({ record, input: { version, image, waits }, step, back }: { record: string; input: any; step: string; back: boolean }, stand: Stand | undefined): Asked | undefined {
    if (back || ['latest', 'tell'].includes(step) || (stand?.wish.release.image === image && stand!.state?.refused.includes(stand!.wish.release.id))) return undefined
    const before = { 'look-once-more': 'Porthos, which looks at it once more', freeze: waits, production: waits }[step]
    return { record, version, image, ...(before ? { waits: before } : {}) }
  }

  private async place(app: string, environment: string, now: Line[], mark: Mark): Promise<void> {
    const { pave } = this, repo = pave.github.with(app, { deployments: 'write' }), cell = await pave.cell(app, environment), [opens = ''] = cell ? pave.opensAt(cell) : []
    const keep = () => pave.records.sql`insert into seen (source, mark, at) values (${`where:${app}/${environment}`}, ${JSON.stringify(mark)}, ${new Date(Date.now())}) on conflict (source) do update set mark = excluded.mark, at = excluded.at`
    const say = async (told: Told, word: Word, text: string): Promise<void> => {
      if (told.word === word && told.text === text && told.opens === opens) return
      await this.status(repo, told, word, text, opens)
      Object.assign(told, { word, text, opens }); await keep()
    }
    const drop = async (old: Told, word: Word, text: string): Promise<void> => { await say(old, word, text); mark.lines = mark.lines.filter(one => one !== old); await keep() }
    const name = async (told: Told, commit: string | undefined): Promise<void> => { told.id = await this.entry(repo, environment, told, commit); await keep() }
    /** The number of a new entry is written down before GitHub makes it. So one that was cut off is found again. */
    const begin = async (line: Line, commit: string | undefined): Promise<void> => { const told: Told = { ...line, word: 'pending', text: '', id: 0, n: ++mark.n }; mark.lines.push(told); await keep(); await name(told, commit) }
    /** The newest entry of this version says what is true. An older one says that there is a newer one. */
    const tell = async (line: Line): Promise<void> => {
      const same = mark.lines.filter(one => one.key === line.key), told = same.pop()
      if (told) await say(told, line.word, line.text)
      for (const old of same) await drop(old, 'inactive', 'Its new entry says where it runs')
    }

    for (const told of mark.lines) if (!told.id) await name(told, await this.commitOf(app, told.image))
    for (const old of mark.lines.filter(one => !now.some(line => line.key === one.key))) await drop(old, ...(last(old, now) ?? [old.word, old.text] as const))
    for (const line of now) {
      const commit = mark.lines.some(one => one.key === line.key) ? undefined : await this.commitOf(app, line.image)
      if (commit) await begin(line, commit)                      // without a commit somebody brought it in by hand: nobody knows its build, so nobody claims one
      await tell(line)
    }
    // GitHub shows the newest entry of a place. After a no, or after going back, that would be the wrong one, so what is live gets a new entry.
    const live = now.find(line => line.word === 'success'), at = mark.lines.find(one => one.key === live?.key)
    if (live && at && at.n < mark.n && !now.some(line => ['pending', 'in_progress'].includes(line.word))) { await begin(live, await this.commitOf(app, live.image)); await tell(live) }
  }

  /** Makes one entry, or finds the one that was made just before Pave was cut off. */
  private async entry(repo: Repository, environment: string, { n, version, record }: Told, commit: string | undefined): Promise<number> {
    const there = (await repo.get(`/deployments?environment=${environment}&per_page=20`) as any[] ?? []).find(one => one.payload?.n === n && one.payload.record === record)
    return (there ?? await repo.post('/deployments', { ref: commit, environment, description: version, auto_merge: false, required_contexts: [], production_environment: environment === 'production', payload: { version, record, n } })).id
  }

  private async status(repo: Repository, { id, record }: Told, word: Word, text: string, opens: string): Promise<void> {
    const [said] = await repo.get(`/deployments/${id}/statuses?per_page=1`) as any[] ?? []
    if (said?.state === word && said.description === text && (said.environment_url ?? '') === opens) return
    await repo.post(`/deployments/${id}/statuses`, { state: word, description: text.slice(0, 140), auto_inactive: false, log_url: this.pave.page(record), ...(opens ? { environment_url: opens } : {}) })
  }

  /** The commit that this image was built from. Whoever brought it to staging wrote it down. */
  private async commitOf(app: string, image: string): Promise<string | undefined> {
    const [row] = await this.pave.records.sql<{ commit: string }[]>`select s.input->>'commit' as commit from records r join steps s using (record) where r.app = ${app} and s.input->>'image' = ${image} and s.input ? 'commit' order by r.asked_at limit 1`
    return row?.commit
  }
}

/** For the loops of the program. */
export const whereItRuns = (pave: Pave, pace: number): (() => Promise<void>) => { const where = new Where(pave, pace); return () => where.look() }
