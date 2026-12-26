// A merged change reaches staging by itself: proofs, development, healthy, staging, healthy, and then Porthos looks.
import { request as httpRequest } from 'node:http'
import { buildHome } from '@pavedroads/specs/words'
import { parse } from 'yaml'
import { placeOf } from '../cells/cells.ts'
import { bring, close } from './changes.ts'
import { cellOf, cellText } from './cell.ts'
import { Silent } from './github.ts'
import { runsHere } from './maps.ts'
import type { Take } from './news.ts'
import { cellPath, type Pave } from './pave.ts'
import { BUILD_RECORD, PARTS_LIST, READY, besideImage, workflow } from './proofs.ts'
import { full } from './rights.ts'
import { notSigned, saidOf } from './porthos.ts'
import { told } from './stands.ts'
import { End, type Handler, type Job, type Turn } from './steps.ts'

const MINUTE = 60_000
export type Built = { image: string; commit: string; build: string }          // build: the version of the shared build

export const takeImage = (pave: Pave): Take => async (asked, from) => {
  if ((await pave.guardrails()).blocked.has(asked.image!)) { pave.log({ level: 'warn', app: from.repository, text: `${asked.image} is blocked` }); return undefined }
  const about: Built = { image: asked.image!, commit: from.commit, build: from.build }
  const { record } = await pave.records.begin({
    ask: 'image', app: from.repository, team: from.team, person: from.person, what: { ...about, run: from.run }, caller: 'github', key: String(from.run),
    steps: ['proofs', 'development', 'runs-in-development', 'staging', 'runs-in-staging', 'look', 'ready'].map(name => ({ name, input: about })),
  })
  void pave.steps.go(record)
  return record
}

/** A draft or a version on GitHub: which image it names, and which ask froze it. */
export type Draft = { id: number; version: string; image?: string; commit?: string; record?: string; draft: boolean; pre: boolean; body: string; page: string; at?: string }
export async function versions(pave: Pave, app: string): Promise<Draft[]> {
  const all = await pave.github.with(app, { contents: 'write' }).all('/releases?per_page=100'), word = (body: string, name: string, form: string) => new RegExp(`^${name}: ${form}\\s*$`, 'm').exec(body)?.[1]
  return all.map(one => {
    const body = one.body ?? ''
    return { id: one.id, version: /^untagged-/.test(one.tag_name) ? one.name : one.tag_name, image: word(body, 'Image', '\\S+@(sha256:[0-9a-f]{64})'), commit: word(body, 'Commit', '([0-9a-f]{40})'), record: word(body, 'Run record', '([A-Z]+-\\d+)'), draft: one.draft, pre: one.prerelease, body, page: one.html_url, at: one.published_at ?? undefined }
  })
}

/** Nothing lies under this name: no such image, or a name that GitHub's store does not know at all. */
const notThere = (error: any): boolean => error?.status === 404 || /^no token for \S+: 40[134]$/.test(error?.message ?? '')
/** An image lies at GitHub under the name that its repository had when it was built. So Pave looks under the name of now, and then under the one before. */
const whereItLies = <T>(pave: Pave, app: string, ask: (repository: string) => Promise<T>, seconds?: number): Promise<T> => pave.github.under(app, name => registry(() => ask(`pavedroads/${name}`), seconds), notThere)

/** GitHub's number of the repository of an app. It stays when the name changes, and no other repository ever gets it. */
async function numberOf(pave: Pave, app: string): Promise<string> {
  const { id } = await pave.github.with(app, { contents: 'read' }).get('') ?? {}
  if (!id) throw new Silent(`GitHub does not say which repository belongs to ${app}`)
  return String(id)
}

/**
 * `gh` and the registry say whether our shared build made this image, from this branch of this app. Its record names the repository of the app, as it is called now or as it was called before, and no other one.
 * It has the number of that repository too: once `payments` is called `product-api-payments`, somebody could make a new one that is called `payments`.
 */
export async function signedBuild(pave: Pave, app: string, { image, build }: Pick<Built, 'image' | 'build'>, branch: string): Promise<{ commit: string }> {
  const beside = await whereItLies(pave, app, repository => besideImage(pave.registry, repository, image)), number = await numberOf(pave, app), signers = [workflow(buildHome(build), 'app.yml', build)]
  const signed = (type: string) => pave.github.under(app, repository => pave.proofs(beside.image, beside.bundles, { type, signers, repository, number, branch }), error => error.status === 422)
  const { commit } = await signed(BUILD_RECORD)
  await signed(PARTS_LIST)
  return { commit }
}
/** The client waits ten minutes for each answer, because it is made for layers too. Pave reads only small documents: an image with all its proofs in half a minute, and one alone, for which somebody waits, in ten seconds. */
export async function registry<T>(ask: () => Promise<T>, seconds = 30): Promise<T> {
  let late: NodeJS.Timeout | undefined
  const patience = new Promise<never>((_, no) => { late = setTimeout(() => no(new Silent("GitHub's store for images does not answer")), seconds * 1000) })
  try { return await Promise.race([ask(), patience]) } catch (error: any) {
    if (error?.name === 'TypeError' || error?.name === 'TimeoutError' || /\b5\d\d\b/.test(error?.message ?? '')) throw new Silent("GitHub's store for images does not answer")
    throw error
  } finally { clearTimeout(late) }
}

export type Ready = { until: string; exceptions: string[] }
const until = (bundle: any): string => { try { return (bundle.predicate ?? JSON.parse(Buffer.from(bundle.dsseEnvelope.payload, 'base64').toString()).predicate).until ?? '' } catch { return '' } }
/** The yes from Porthos that lasts longest, also when it has ended. It looks at an image again and again, and only a yes with its own signature counts. */
export async function lastReady(pave: Pave, app: string, image: string): Promise<Ready | undefined> {
  const said = await pave.github.with('security-scanning', { attestations: 'read' }).get(`/attestations/${image}?per_page=100&predicate_type=${encodeURIComponent(READY)}`), bundles = (said?.attestations ?? []).map((one: any) => one.bundle).filter(Boolean)
  if (bundles.length === 0) return undefined
  const what = await whereItLies(pave, app, repository => pave.registry.document(repository, image), 10)
  for (const bundle of bundles.sort((a: any, b: any) => (until(a) < until(b) ? 1 : -1))) {
    try {
      const { predicate } = await pave.proofs(what, [bundle], { type: READY, signers: [workflow('security-scanning', 'look.yml', 'main')], repository: 'security-scanning', branch: 'main' })
      return { until: predicate.until, exceptions: predicate.exceptions ?? [] }
    } catch (error: any) { if (error.status !== 422) throw error }
  }
}
/** The same, when it still counts. */
export const readyOf = async (pave: Pave, app: string, image: string): Promise<Ready | undefined> => { const last = await lastReady(pave, app, image); return last && lasts(last.until) ? last : undefined }
/** Does it count now, and for some hours more? */
export const lasts = (end: string | undefined, hours = 0): boolean => end !== undefined && Date.parse(end) > Date.now() + hours * 60 * MINUTE
/** Porthos looks at this image. Asked twice it looks twice, and that changes nothing. */
export const askPorthos = (pave: Pave, job: Job) => pave.github.with('security-scanning', { contents: 'write' }).post('/dispatches', { event_type: 'look', client_payload: { app: job.row.app, image: job.input.image, record: job.record } })

export function imageSteps(pave: Pave): Record<string, Handler> {
  /** Another image of this app came after this one. Pave never puts an older one over a newer one. */
  const older = async (job: Job): Promise<void> => {
    const [newer] = await pave.records.sql<{ record: string }[]>`select r.record from records r join entries e on e.record = r.record and e.n = 1 where r.ask = 'image' and r.app = ${job.row.app} and (e.data->>'run')::bigint > ${(await pave.records.entries(job.record))[0]!.data.run} order by (e.data->>'run')::bigint desc limit 1`
    if (!newer) return
    await close(pave.github, job.record, 'platform-deployments', `a newer build came, and ${newer.record} goes on`)
    throw new End('taken-back', `A newer build came: ${newer.record}`, { newer: newer.record })
  }

  const proofs: Handler = async job => {
    await older(job)
    const { commit } = await signedBuild(pave, job.row.app!, job.input, 'main').catch(error => { throw error.status === 422 ? new End('refused', error.message) : error })
    if (commit !== job.input.commit) throw new End('refused', 'The build record names another commit than the run')
    job.say('pave', 'proofs-count', { image: job.input.image })
    return { done: {} }
  }

  const put = (environment: 'development' | 'staging'): Handler => async job => {
    await older(job)
    const app = job.row.app!, { image, commit, build } = job.input as Built, [draft, file, types, org] = [(await versions(pave, app)).find(v => v.image === image), await pave.appFile(app, commit), await pave.types(build), await pave.org()]
    if (!draft) return late(job, 10, 'the draft that names this image', new End('failed', 'No draft names this image. The build has to run again'))
    if (!file) throw new End('refused', 'There is no app.yaml at this commit')
    const team = org.owned.get(app)?.team
    if (file.name !== app || file.owner !== team) throw new End('refused', `app.yaml says ${file.name} of ${file.owner}, and company-org says ${app} of ${team}. Both have to say the same`)
    const turn = await bring(pave.github, job, {
      repository: 'platform-deployments', title: `Release ${app} ${draft.version} to ${environment}`, waits: 'the check of pave-approval',
      text: [`${full(org, job.row.person)} merged this change, and the build is signed.`, `Image ${image}, from commit ${commit.slice(0, 7)}.`],
      files: async main => {
        const text = await main(cellPath(app, environment)), before = text === undefined ? undefined : parse(text)
        return { [cellPath(app, environment)]: before?.image === image ? text! : cellText(cellOf({ app: file, environment, version: draft.version, image, record: job.record, versions: types, before })) }
      },
      message: async () => `Image ${image}`,
    })
    if ('done' in turn) job.say('pave', `asked-for-${environment}`, { version: draft.version, ...turn.done })
    return 'done' in turn ? { done: { ...turn.done, version: draft.version } } : turn
  }

  const runs = (environment: 'development' | 'staging'): Handler => async job => {
    await older(job)
    const app = job.row.app!, { image } = job.input as Built, stand = await pave.maps.read(app, environment)
    if (runsHere(stand, image) && await answers(pave, app, environment)) {
      const cell = await pave.cell(app, environment), [address] = cell ? pave.opensAt(cell) : []      // a job opens none, and an address where nobody answers helps nobody
      job.say('pave-releases', 'healthy', { environment, version: job.results[environment].version, ...(address ? { address } : {}) })
      return { done: { since: stand!.state!.since } }
    }
    // Until the release program has seen this version, its last sentence is still about the one before.
    const says = stand?.state?.main?.image === image && stand.says ? told(job.results[environment].version, stand.says.text) : undefined
    const why = runsHere(stand, image) ? `an answer from http://${app}.${environment}.${pave.settings.base}/health` : (await pave.maps.troubles())[cellPath(app, environment)] ?? says ?? `${job.results[environment].version} starts in ${environment}`
    const turn = late(job, 24 * 60, why, new End('failed', `${app} was not healthy in ${environment} for a day: ${why}`)), since = 'wait' in turn ? turn.keep.since : 0
    if (Date.now() - since > 10 * MINUTE && !job.kept?.told && 'wait' in turn) { job.say('pave', 'waits', { environment, for: why }); return { ...turn, keep: { since, told: true } } }
    return turn
  }

  /** Porthos looks at this image. When Pave dies right after the call, a second look begins. It changes nothing. */
  const look: Handler = async job => {
    const had = await readyOf(pave, job.row.app!, job.input.image)
    if (!had && !job.kept) { job.say('pave', 'asked-porthos', {}); return { wait: 0, for: 'Porthos', keep: { asked: true } } }     // written first, so the record knows it also when Pave dies now
    if (had) return { done: {} }
    await askPorthos(pave, job)
    return { done: { at: new Date(Date.now()).toISOString() } }
  }

  const ready: Handler = async job => {
    await older(job)
    const yes = await readyOf(pave, job.row.app!, job.input.image)
    if (yes) { job.say('porthos', 'ready', yes); return { done: yes } }
    // A no is an answer too, and so is "I could not look". The clocks of GitHub and ours may differ by a moment.
    const asked = Date.parse(job.results.look.at ?? new Date(Date.now()).toISOString()), said = await saidOf(pave, job.row.app!, job.input.image, asked - MINUTE)
    if (said?.answer === 'holds') { job.say('porthos', 'holds', {}); return { done: { holds: true } } }
    if (Date.now() - asked < 30 * MINUTE) {
      const sent: number = job.kept?.sent ?? asked
      if (notSigned(said) && Date.now() - sent > 5 * MINUTE) { await askPorthos(pave, job); return { wait: 15, for: 'Porthos, which looks once more', keep: { sent: Date.now() } } }
      if (notSigned(said) || said?.answer !== 'not-looked') return { wait: 15, for: 'Porthos', keep: { sent } }
    }
    job.say('pave', 'waits', { for: `Porthos ${said ? 'could not look' : 'does not answer'}. Two people may sign in its place, one of them from Security` })
    return { done: { silent: true } }
  }

  return { proofs, development: put('development'), 'runs-in-development': runs('development'), staging: put('staging'), 'runs-in-staging': runs('staging'), look, ready }
}

/** Wait a little more, or end it after so many minutes. */
export function late(job: Job, minutes: number, what: string, end: End, wait = 5): Turn {
  const since: number = job.kept?.since ?? Date.now()
  if (Date.now() - since > minutes * MINUTE) throw end
  return { wait, for: what, keep: { ...job.kept, since } }
}

/** Does the app answer behind its own door? One that opens none is not asked. */
async function answers(pave: Pave, app: string, environment: 'development' | 'staging'): Promise<boolean> {
  const cell = await pave.cell(app, environment)
  if (!cell || !placeOf(cell).look) return true
  const host = `${app}.${environment}.${pave.settings.base}`, way = new URL(pave.settings.doors[environment] ?? `http://${host}`)
  return new Promise(done => {
    const ask = httpRequest({ host: way.hostname, port: way.port || 80, path: '/health', headers: { host }, timeout: 3_000 }, answer => { answer.resume(); done(answer.statusCode === 200) })
    ask.on('timeout', () => ask.destroy()).on('error', () => done(false)).end()
  })
}
