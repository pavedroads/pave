// A test copy of a pull request, with an address of its own. It starts when the checks are green, follows each commit, and goes at the merge or after seven days.
// What runs is a ConfigMap for the cell maker. Once a minute it is compared with what is open on GitHub, so a copy also goes when Pave was down at the merge.
import { hostsOf, placeOf, type Cell } from '../cells/cells.ts'
import { cellOf, type AppFile } from './cell.ts'
import { registry } from './image.ts'
import { runsHere, type Preview, type Stand } from './maps.ts'
import type { Take } from './news.ts'
import type { Pave } from './pave.ts'
import { BUILD_RECORD, PARTS_LIST, besideImage, workflow } from './proofs.ts'
import { list, type Org } from './rights.ts'
import { day } from './server.ts'
import { End, type Handler, type Job } from './steps.ts'

const MINUTE = 60_000, WEEK = 7 * 24 * 60 * MINUTE
/** MiB that Kubernetes sets aside for one of each: the lines `requests` in the types of golden-paths. */
const ASKS: Record<string, Record<string, number>> = { part: { small: 64, medium: 512, large: 1024 }, database: { small: 128, medium: 256, large: 1024 }, topic: { small: 72 }, files: { small: 184 } }
/** MiB that all apps together may ask for in the cluster of development, staging and the test copies: its 5572, without our own programs there. */
const ROOM = Number(process.env.ROOM_FOR_APPS ?? 3500)

export const sizeOf = (cell: Cell): number =>
  Object.values(cell.components).reduce((sum, { copies = 1, size = 'small', paused }) => sum + (paused || cell.paused ? 0 : copies * ASKS.part![size]!), 0) + Object.values(cell.resources ?? {}).reduce((sum, { type, size = 'small' }) => sum + ASKS[type.split(' ')[0]!]![size]!, 0)

/** MiB that all these hold together, with what was stopped by an order since. Whoever is stopped holds no place, its database does. A job runs for a minute a day, so one place serves the jobs of all. */
export function heldBy(cells: Cell[], stands: Stand[] = []): number {
  let held = 0, job = 0
  for (const cell of cells) {
    const state = stands.find(one => one.app === cell.app && one.environment === cell.environment)?.state, off = state?.paused ?? [], all = state?.step === 'retired' || off.includes('*')
    for (const [name, part] of Object.entries(cell.components)) {
      const needs = all || off.includes(name) ? 0 : sizeOf({ ...cell, components: { [name]: part }, resources: {} })
      if (part.schedule) job = Math.max(job, needs); else held += needs
    }
    held += sizeOf({ ...cell, components: {} })
  }
  return held + job
}

/** Our own people, and the two of ours that open pull requests themselves. A stranger has only a copy of the repository, and its runs may ask for nothing. */
const ours = (org: Org, app: string, pull: any): boolean =>
  pull?.head?.repo?.full_name === `pavedroads/${app}` && (org.accounts.has(String(pull.user?.login).toLowerCase()) || ['pavedroads-pave[bot]', 'dependabot[bot]'].includes(pull.user?.login))
const pullOf = async (pave: Pave, app: string, number: number): Promise<any> => (await pave.github.with(app, { pull_requests: 'write', issues: 'write' }).news(`/pulls/${number}`)).data

export const takePreview = (pave: Pave): Take => async (asked, from) => {
  const { repository: app, team, person, run, commit, build } = from, image = asked.image!
  if ((await pave.guardrails()).blocked.has(image)) { pave.log({ level: 'warn', app, text: `${image} is blocked` }); return undefined }
  const pull = from.pull ? await pullOf(pave, app, from.pull) : undefined
  if (pull?.state !== 'open' || !ours(await pave.org(), app, pull)) return undefined
  const about = { image, commit, build, pull: pull.number }
  const { record } = await pave.records.begin({ ask: 'preview', app, team, person, what: { ...about, run }, caller: 'github', key: String(run), steps: ['preview-proofs', 'preview-room', 'preview-runs'].map(name => ({ name, input: about })) })
  void pave.steps.go(record)
  return record
}

/** One comment for each pull request, changed when there is something new to say, never a second one. */
const MARK = '<!-- pave: test copy -->', told = new Map<string, string>()
async function tell(pave: Pave, app: string, number: number, text: string, first = true): Promise<void> {
  const key = `${pave.github.settings.url} ${app} ${number}`, body = `${text}\n\n${MARK}`
  if (told.get(key) === body) return
  const repo = pave.github.with(app, { pull_requests: 'write', issues: 'write' }), had = (await repo.all(`/issues/${number}/comments?per_page=100`)).find(one => one.user?.login === 'pavedroads-pave[bot]' && one.body?.includes(MARK))
  if (!had && !first) return
  if (!had) await repo.post(`/issues/${number}/comments`, { body })
  else if (had.body !== body) await repo.patch(`/issues/comments/${had.id}`, { body })
  told.set(key, body)
}

const addresses = (pave: Pave, { cell, number }: Pick<Preview, 'cell' | 'number'>): string[] => hostsOf(cell, placeOf(cell, number)).map(host => `http://${host}.staff.development.${pave.settings.base}`)
function runs(pave: Pave, copy: Preview, commit: string, stand: Stand): string {
  const at = addresses(pave, copy), open = Object.keys(stand.wish.doors).some(name => name.endsWith('-staff')), last = day(copy.until.slice(0, 10))
  return [
    at.length ? `**Try this change on its test copy: ${list(at)}**` : '**This change runs as a test copy.** It has no address, because no component of this app answers calls.', '',
    ...(at.length ? [open ? 'The address asks you to sign in. Only our own people get in.' : 'Nobody can open it yet: the company sign-in has to stand in front of it, and it is not there. This comment changes when it is.', ''] : []),
    `It runs commit ${commit.slice(0, 7)} beside development, one copy of each component. Its data is its own and starts empty: only what you make up goes in, and nothing of a customer. It has no secret, only a made-up value for each, and no way to a partner.`, '',
    `It goes away with its data when this pull request is merged or closed, on ${last} at the latest. Each new commit brings a new one.`,
  ].join('\n')
}

/** As in development, with one copy of each component. */
function small(file: AppFile): AppFile {
  const here = <T extends { environments?: Record<string, any> }>(all: Record<string, T> = {}, more: object) => Object.fromEntries(Object.entries(all).map(([name, one]) => [name, { ...one, environments: { preview: { ...one.environments?.development, ...more } } }]))
  return { ...file, components: here(file.components, { copies: 1 }), ...(file.resources ? { resources: here(file.resources, {}) } : {}) }
}

export function previewSteps(pave: Pave, room = ROOM): Record<string, Handler> {
  /** This ask counts while its pull request is open and nobody pushed another commit. */
  const stillAsked = async (job: Job): Promise<void> => {
    const pull = await pullOf(pave, job.row.app!, job.input.pull)
    if (pull?.state !== 'open') throw new End('taken-back', `Pull request ${job.input.pull} is ${pull?.merged ? 'merged' : 'closed'}`)
    if (pull.head.sha !== job.input.commit) throw new End('taken-back', 'A newer commit came, and brings its own test copy')
  }
  const none = async (job: Job, state: 'refused' | 'failed', why: string): Promise<never> => {
    await tell(pave, job.row.app!, job.input.pull, `**There is no test copy of commit ${job.input.commit.slice(0, 7)}.** ${why}. The next commit brings one.`)
    throw new End(state, why)
  }

  /** The image has to be signed for exactly this pull request. The record names the commit that it was made from: the change together with main. */
  const proofs: Handler = async job => {
    const app = job.row.app!, { image, build, pull } = job.input, beside = await registry(() => besideImage(pave.registry, `pavedroads/${app}`, image)), wanted = { signers: [workflow('workflows', 'app.yml', build)], repository: app, branch: `refs/pull/${pull}/merge` }
    try {
      const { commit } = await pave.proofs(beside.image, beside.bundles, { type: BUILD_RECORD, ...wanted })
      await pave.proofs(beside.image, beside.bundles, { type: PARTS_LIST, ...wanted })
      job.say('pave', 'proofs-count', { image })
      return { done: { commit } }
    } catch (error: any) { if (error.status === 422) return none(job, 'refused', error.message); throw error }
  }

  const place: Handler = async job => {
    await stillAsked(job)
    const app = job.row.app!, { image, build, commit, pull: number } = job.input, name = `${app}-pr-${number}`, file = await pave.appFile(app, job.results['preview-proofs'].commit), team = (await pave.org()).repositories.get(app)?.team
    if (!file || file.name !== app || file.owner !== team) return none(job, 'refused', `app.yaml has to name ${app} and its team ${team}`)
    const cell = cellOf({ app: small(file), environment: 'preview', version: `pr-${number}`, image, record: job.record, versions: await pave.types(build) })
    const others = (await pave.maps.previews()).filter(one => one.name !== name), run = heldBy([...await pave.cells('development'), ...await pave.cells('staging'), ...others.map(one => one.cell)], await pave.maps.all())
    if (run + sizeOf(cell) > room) {
      await tell(pave, app, number, `**There is no room for a test copy of commit ${commit.slice(0, 7)} right now.** It needs ${sizeOf(cell)} MiB of memory, and ${Math.max(0, room - run)} are free. The apps in development and staging hold the rest${others.length ? `, and so do these test copies: ${list(others.map(one => one.name).sort())}` : ''}. It starts by itself as soon as there is room. Nothing waits for it, so you can merge without it. To try the change before that, run it on your own computer: \`pave app run\`.`)
      if (!job.kept) job.say('pave', 'waits', { for: 'room for one more test copy' })
      return { wait: 60, for: 'room for one more test copy', keep: { told: true } }
    }
    const [first] = await pave.records.entries(job.record), until = new Date(Date.parse(first!.at) + WEEK).toISOString()
    await pave.maps.keep({ name, app, number, until, cell })
    job.say('pave', 'asked-for-preview', { pull: number, until })
    return { done: { until } }
  }

  const healthy: Handler = async job => {
    await stillAsked(job)
    const app = job.row.app!, { image, commit, pull: number } = job.input, name = `${app}-pr-${number}`, stand = await pave.maps.read(name, 'preview'), copy = (await pave.maps.previews()).find(one => one.name === name)
    if (copy && runsHere(stand, image)) {
      const [address] = addresses(pave, copy)
      await tell(pave, app, number, runs(pave, copy, commit, stand!))
      job.say('pave-releases', 'healthy', { environment: 'preview', version: `pr-${number}`, ...(address ? { address, says: `its test copy runs: ${address}` } : { says: 'its test copy runs' }) })
      return { done: {} }
    }
    const why = (await pave.maps.troubles())[`pave-preview-${name}`] ?? stand?.says?.text.replace(/^pr-\d+ starts$/, 'its programs, which start') ?? 'OpenRiti', since: number = job.kept?.since ?? Date.now()
    return Date.now() - since > 10 * MINUTE ? none(job, 'failed', `It was not healthy after 10 minutes. It waits for: ${why}`) : { wait: 5, for: why, keep: { since } }
  }
  return { 'preview-proofs': proofs, 'preview-room': place, 'preview-runs': healthy }
}

/** What runs, compared with what is open on GitHub. A copy that nobody needs any more gets its end here, and the cell maker takes it away with its data. */
export async function comparePreviews(pave: Pave): Promise<void> {
  for (const copy of await pave.maps.previews()) {
    const { name, app, number, cell } = copy, left = Date.parse(copy.until) - Date.now()
    if (left <= 0) continue
    try {
      const pull = await pullOf(pave, app, number), said = await pave.records.entries(cell.record), why = pull?.state !== 'open' ? `This pull request is ${pull?.merged ? 'merged' : 'closed'}` : left < 2 * MINUTE ? 'Nobody pushed a commit for seven days' : undefined
      if (!why) {
        const stand = await pave.maps.read(name, 'preview')
        if (stand && runsHere(stand, cell.image)) await tell(pave, app, number, runs(pave, copy, said[0]?.data.commit ?? '', stand))      // new words when the sign-in came, or when it was slow
        continue
      }
      // First the words and then the end: once its time is over the copy goes, and nobody would come back to say so.
      await tell(pave, app, number, `**The test copy is gone, with its data.** ${why}.${pull?.state === 'open' ? ' The next commit brings a new one.' : ''}`, false)      // merged before it was up: nobody was told an address, so nobody hears that it is gone
      if (said.length > 0 && !said.some(entry => entry.what === 'gone')) await pave.records.say(cell.record, 'pave', 'gone', { text: why })
      await pave.maps.keep({ ...copy, until: new Date(Date.now()).toISOString() })
    } catch (error: any) { pave.log({ level: 'warn', copy: name, text: error.message }) }
  }
}
