// To every customer: Pave checks, freezes the draft, asks for the yes with a pull request, puts the tag on what was agreed, and watches the calls move.
import { parse } from 'yaml'
import type { Cell } from '../cells/cells.ts'
import { changesOf, readersOf, type Named } from './changed.ts'
import { bring, type Change, close } from './changes.ts'
import { cellOf, cellText, differences } from './cell.ts'
import { costOf } from './costs.ts'
import { Refused } from './github.ts'
import { agreed, halted, request, toGoLive } from './halt.ts'
import { askPorthos, lastReady, lasts, late, readyOf, versions, type Draft } from './image.ts'
import { healthyFor } from './maps.ts'
import { PAGE, findingsOf, inWords, notSigned, ruleOf, saidOf } from './porthos.ts'
import { limit, No } from './no.ts'
import { nobodyCalls, reached } from './reach.ts'
import { cellPath, isPractice, type Pave } from './pave.ts'
import { called, full, list, short, type Org } from './rights.ts'
import { told } from './stands.ts'
import { End, type Handler, type Job } from './steps.ts'
import { tellBack, tellFew, tellSteps, tookBack } from './tell.ts'

export type Candidate = { image: string; version: string; commit: string; build: string; draft: Draft; next: Cell; live?: Cell; changes: string[]; money: string; ready?: string; again: boolean; people: string[]; read: Named[]; early: string[] }

/** Somebody has to read and agree, so the yes of Porthos has to last a while longer. */
const HOURS = 4

/** Can what runs in staging go to production now? Says what is missing, before anything is asked. */
export async function candidate(pave: Pave, org: Org, app: string, plan = false): Promise<Candidate> {
  const no = (message: string, page = '/no/not-healthy-yet/', more = {}) => limit(message, page, { owner: org.owned.get(app)?.team, ...more }), early: string[] = []
  // The half hour in staging is when a team wants to talk about what will change. So whoever only looks reads all of it, and below it what is still missing.
  const notYet = (message: string, page: string, more: { fix: string; ask?: string }): void => { if (!plan) throw no(message, page, more); early.push(`${message}. ${more.fix}`) }
  const [staging, live] = [await pave.cell(app, 'staging', true), await pave.cell(app, 'production', true)]
  if (!staging) throw no(`${app} does not run in staging yet`)
  const { image } = staging, all = await versions(pave, app), drafts = all.filter(one => one.draft), draft = drafts.find(one => one.image === image), had = all.find(one => !one.draft && one.image === image)
  if (live?.image === image && drafts[0]) throw no(`${app} ${staging.version} is in production already, and ${drafts[0].version} is on its way to staging`, '/no/not-healthy-yet/', { fix: `Ask again when it has been healthy there for 30 minutes. See how far it is: pave app status ${app}` })
  if (live?.image === image) throw no(`${app} ${staging.version} is in production already. Merge a change first`)
  // The build of a newer change took the draft. So nobody waits for the minutes of a version that can't go on.
  if (!draft && drafts.length) throw no(`${staging.version} in staging is not the newest build any more. The next one is on its way there, and takes its place`, '/no/not-healthy-yet/', { fix: `See how far it is: pave app status ${app}` })
  // Its number is used, and the build makes no draft for a commit that is in a version already. Only the next change brings a new number, also when nothing was wrong with this one.
  if (!draft && had) {
    const record = /^Went back: .+, (\S+)$/m.exec(had.body)?.[1]
    throw no(`${had.version} ${record ? 'went back' : 'was in production before'}, and a number is used only once`, '/do/go-back-a-version/', { fix: `Merge the next change, the mend or any small one. Its build stands on top of ${had.version} and gets a new number${record ? `. Why it went back: pave why ${record}` : ''}` })
  }
  const stand = await pave.maps.read(app, 'staging'), minutes = healthyFor(stand, image)
  if (minutes < 30) notYet(minutes === 0 ? `${staging.version} is not healthy in staging` : `${staging.version} is healthy in staging for ${Math.floor(minutes)} minutes. It needs 30`, '/no/not-healthy-yet/', { fix: minutes === 0 ? `See: pave app status ${app}` : `Ask again in ${Math.ceil(30 - minutes)} minutes` })
  if ((await pave.guardrails(true)).blocked.has(image)) throw no(`The image of ${staging.version} is blocked. Security says why`, '/rules/sec-01/', { ask: 'security' })

  const [made] = await pave.records.sql<{ record: string; input: any; looked: Date | null }[]>`
    select r.record, s.input, (select max(e.at) from entries e where e.record = r.record and e.what = 'asked-porthos') as looked from records r join steps s using (record) where r.ask = 'image' and r.app = ${app} and s.name = 'proofs' and s.input->>'image' = ${image} order by r.asked_at desc limit 1`
  if (!made) throw no(`Pave did not bring ${staging.version} to staging, so it does not know its build. Run the build again`)
  const last = await lastReady(pave, app, image), ready = last && lasts(last.until) ? last : undefined, said = ready ? undefined : await saidOf(pave, app, image), silent = (said?.answer === 'not-looked' && !notSigned(said)) || (made.looked !== null && Date.now() - made.looked.getTime() > 30 * 60_000)
  if (said?.answer === 'holds') {
    const all = (await findingsOf(pave, app, image)).filter(one => one.holds.includes(image)), [first] = all
    if (!first) throw no(`Porthos holds ${staging.version} up. Security can read why`, '/no/nobody-looked-at-it/', { ask: 'security' })
    throw no(`${ruleOf(first.kind)}: ${inWords(first)}${all.length > 1 ? `, and ${all.length - 1} more` : ''}. Porthos holds ${staging.version} up`, PAGE[first.kind], { rule: ruleOf(first.kind), ...(first.lastDay ? { limit: `Its last day was ${first.lastDay}` } : {}), ...(first.fix ? { fix: `Take ${first.package} ${first.fix}, then merge` } : {}), ask: 'security' })
  }
  if (!last && !silent) notYet(`Porthos has not said ready for ${staging.version}`, '/no/nobody-looked-at-it/', { fix: 'Wait for its look, about 5 minutes', ask: 'security' })

  await doors(pave, app, staging, no)
  if (!draft) throw no(`No draft names the image of ${staging.version}. Run the build of main again`)
  const { commit, build } = made.input, file = await pave.appFile(app, commit)
  if (!file) throw no('There is no app.yaml at this commit')
  const next = cellOf({ app: file, environment: 'production', version: draft.version, image, record: 'R-0', versions: await pave.types(build), before: live }), change = costOf(next).total - (live ? costOf(live).total : 0)
  return {
    image, version: draft.version, commit, build, draft, next, live, changes: [...differences(live, next).filter(line => !/^(version|image|components|resources)\b/.test(line)), ...[nobodyCalls(next)].filter(line => line !== undefined)], ready: ready?.until, again: !!last && !lasts(last.until, HOURS), early,
    money: change === 0 ? 'It costs as much as before' : `It costs about £${Math.abs(change)} a month ${change > 0 ? 'more' : 'less'}`, ...await hands(pave, org, app, live, commit),
  }
}

/** Every app and partner it calls has to be there, and open to it. */
async function doors(pave: Pave, app: string, cell: Cell, no: (message: string, page: string, more?: object) => No): Promise<void> {
  const files = (await pave.guardrails()).files, today = new Date(Date.now()).toISOString().slice(0, 10)
  for (const other of new Set(Object.values(cell.components).flatMap(part => part.calls ?? []))) {
    const partner = /^partner\/(.+)$/.exec(other)?.[1]
    if (partner) {
      const text = files.get(`partners/${partner}.yaml`), file = text === undefined ? undefined : parse(text), open = Object.hasOwn(file?.openTo ?? {}, app) ? file.openTo[app] : undefined
      if (!open || String(open.ends) < today) throw no(`${called(partner)} is not open to ${app}${open ? ' any more' : ''}`, '/no/door-is-closed/', { fix: `pave partner request ${partner} --app ${app}`, ask: 'security' })
      if (!file.addresses?.production?.length) throw no(`${called(partner)} has no address in production yet`, '/no/door-is-closed/', { ask: 'security' })
      continue
    }
    const theirs = await pave.cell(other, 'production')
    if (!theirs) throw no(`${app} calls ${other}, and ${other} does not run in production`, '/no/calls-an-app-that-is-not-there/')
    const open = Object.values(theirs.components).some(part => (Array.isArray(part.openTo) ? part.openTo : Object.keys(part.openTo ?? {})).some(who => who === app || who === 'public'))
    if (!open) throw no(`${other} is not open to ${app} in production`, '/no/door-is-closed/', { ask: theirs.owner, fix: `A line in the app.yaml of ${other}` })
  }
}

/** Who wrote what is new since the version that runs, and who read it. Of a first version we only say who read it. */
async function hands(pave: Pave, org: Org, app: string, live: Cell | undefined, commit: string): Promise<{ people: string[]; read: Named[] }> {
  const old = live && (await versions(pave, app)).find(one => one.version === live.version)?.commit
  // A no of GitHub to this question holds no release up: then nobody is named.
  const read = live && !old ? [] : readersOf(org, await changesOf(pave, org, app, old, commit).catch(error => { if (error instanceof Refused) return []; throw error }))
  if (!old) return { people: [], read }
  const said = await pave.github.with(app, { contents: 'read' }).get(`/compare/${old}...${commit}`), logins: string[] = (said?.commits ?? []).map((one: any) => String(one.author?.login ?? '').toLowerCase())
  const people = [...new Set(logins.map(login => org.accounts.get(login)).filter(person => person !== undefined))]
  // Two of us may each have read what the other wrote. A record never names one person as both, so there each of them stands as a writer.
  return { people, read: read.filter(one => !people.includes(org.accounts.get(one.person) ?? one.person)) }
}

export function releaseSteps(pave: Pave): Record<string, Handler> {
  const title = (job: Job): string => `Release ${job.row.app} ${job.input.version} to production`
  const github = (app: string) => pave.github.with(app, { contents: 'write' })
  const draftOf = async (job: Job) => (await versions(pave, job.row.app!)).find(one => one.id === job.input.draft)

  /** GitHub forgets the number of a draft that is changed without it, so everything is sent each time. */
  const write = (job: Job, draft: Draft, body: string) => github(job.row.app!).patch(`/releases/${draft.id}`, { tag_name: job.input.version, name: job.input.version, target_commitish: job.input.commit, draft: true, body })
  const newer = 'A newer build came while you asked. Ask again once it runs in staging'
  /** The number of the ask in the draft freezes it: the build leaves it alone and begins the next one. */
  const hold = async (job: Job): Promise<boolean> => {
    const draft = await draftOf(job)
    if (!draft?.draft || draft.image !== job.input.image) return false
    if (draft.record !== job.record) await write(job, draft, `${bare(draft.body)}\nRun record: ${job.record}`)
    return true
  }
  /** A yes of Porthos counts for 48 hours. When it ends before somebody can agree, Porthos looks once more, and the release goes on by itself. */
  const lookOnceMore: Handler = async job => {
    const app = job.row.app!, { image, again, ready } = job.input, { asked, sent } = job.kept ?? {}, wait = { wait: 15, for: 'Porthos, which looks once more. Its last yes is too old' }
    if (!again) return { done: { until: ready } }
    const no = await halted(pave, job.record)
    if (no) throw no
    const yes = await readyOf(pave, app, image), said = asked && await saidOf(pave, app, image, asked - 60_000)
    if (yes && lasts(yes.until, HOURS)) return { done: { until: yes.until } }
    if (said?.answer === 'holds') throw new End('refused', 'Porthos looked once more, and holds this version up. The page of the app says why')
    if (!asked) { job.say('pave', 'asked-porthos', {}); return { ...wait, wait: 0, keep: { asked: Date.now() } } }
    if (!sent || (notSigned(said || undefined) && Date.now() - sent > 5 * 60_000)) { await askPorthos(pave, job); return { ...wait, keep: { asked, sent: Date.now() } } }
    return (said?.answer === 'not-looked' && !notSigned(said)) || Date.now() - asked > 30 * 60_000 ? { done: { until: yes?.until } } : { ...wait, keep: job.kept }
  }
  const freeze: Handler = async job => { if (!await hold(job)) throw new End('refused', newer); return { done: {} } }
  const unfreeze = async (job: Job): Promise<void> => {
    const draft = await draftOf(job)
    if (draft?.draft && draft.record === job.record) await write(job, draft, bare(draft.body))
  }

  const production: Handler = async job => {
    const app = job.row.app!, { image, version, commit, build } = job.input, path = cellPath(app, 'production'), [file, types, org] = [(await pave.appFile(app, commit))!, await pave.types(build), await pave.org()]
    const turn = await request(pave, job, {
      repository: 'platform-deployments', title: title(job), waits: job.input.waits,
      text: [
        `${full(org, job.row.person)} asks to give ${app} ${version} to every customer.`, '', ...(job.input.changes as string[]).map(line => `- ${line}`), `- ${job.input.money}`,
        ...(job.input.people.length ? [`- written by ${list(job.input.people)}`] : []), ...(job.results['look-once-more']?.until ? [] : ['- Porthos did not answer, so two people have to agree, one of them from Security']), '', `Image ${image}, from commit ${commit}.`,
      ],
      files: async main => {
        const text = await main(path), before = text === undefined ? undefined : parse(text)
        return { [path]: before?.image === image ? text! : cellText(cellOf({ app: file, environment: 'production', version, image, record: job.record, versions: types, before })) }
      },
      message: async () => {
        // pave-approval sets the check first and says who agreed right after. The merge waits a moment for the name.
        let yes = await agreed(pave, job.record)
        for (let tries = 0; !yes && tries < 20 && !isPractice(app); tries++) { await new Promise(done => setTimeout(done, 500 * pave.steps.pace)); yes = await agreed(pave, job.record) }
        return `Asked by ${full(org, job.row.person)}. ${yes ? `Read and approved by ${full(org, yes.who)}${yes.data.note ? ` (${yes.data.note})` : ''}. ` : ''}Image ${image}. Run record ${job.record}.`
      },
    }, () => unfreeze(job))
    if ('done' in turn) { job.say('pave', 'agreed-and-merged', { version, ...turn.done }); return turn }
    // A build may have written to the draft in the same second as we did. So the second and the third look make sure that it is still held.
    const looks = (job.kept?.looks ?? 0) + 1
    if ((looks === 2 || looks === 3) && !await hold(job)) { await close(pave.github, job.record, 'platform-deployments'); throw new End('refused', newer) }
    // Nobody agreed within these 48 hours: Porthos looks again, so that a late yes still counts.
    let end = job.kept?.end ?? job.results['look-once-more']?.until
    if (end && !lasts(end)) {
      const yes = await readyOf(pave, app, image)
      if (!yes) { job.say('pave', 'asked-porthos', {}); await askPorthos(pave, job) }
      end = yes?.until ?? new Date(Date.now() + 30 * 60_000).toISOString()
    }
    return { ...turn, keep: { ...turn.keep, looks, end } }
  }

  /** The tag stands on the commit that was built and agreed to, whatever the draft says by now. */
  const publish: Handler = async job => {
    const { version, commit } = job.input, repo = github(job.row.app!), tag = `refs/tags/${version}`
    try { await repo.post('/git/refs', { ref: tag, sha: commit }) } catch (error) {
      if (!(error instanceof Refused) || error.status !== 422) throw error
      const there = (await repo.get(`/git/ref/tags/${version}`))?.object.sha
      if (there !== commit) throw new End('failed', `The tag ${version} stands on another commit. Security has to look`, { tag: there, commit })
    }
    const draft = await draftOf(job)
    if (draft?.draft) await repo.patch(`/releases/${draft.id}`, { tag_name: version, name: version, target_commitish: commit, draft: false, prerelease: true, make_latest: 'false' })
    job.say('pave', 'published', { version, commit })
    return { done: { page: draft?.page } }
  }

  /** The release controller moves the calls. Pave writes down each step, and puts Git right when they went back. */
  const calls: Handler = async job => {
    const app = job.row.app!, { image, version } = job.input, stand = await pave.maps.read(app, 'production'), state = stand?.state, kept = job.kept ?? {}
    const now = state && `${state.step} ${state.share}`, ours = !!state && (state.main?.image === image || state.next?.image === image)
    // The release controller goes on when Pave is away. A line has the time in which Pave read the step, so an older step says since when it is so.
    // Not the time of its last words: within one step they go on, such as how many calls it still waits for.
    const since = state && Date.now() - Date.parse(state.since) > 20_000 ? state.since : undefined
    if (state && ours && now !== kept.now) job.say('pave-releases', 'calls', { version, step: state.step, share: state.main?.image === image && !state.next ? 100 : state.share, ...(stand?.says ? { text: stand.says.text } : {}), ...(since ? { since } : {}) })
    if (state?.step === 'latest' && state.main?.image === image) return { done: {} }
    const mine = ours || kept.mine, over = mine && !ours && stand!.wish.release.image !== image
    if (state?.main && state.main.image !== image && (state.held || over)) {
      const [byHand] = await pave.records.sql<{ record: string; person: string }[]>`select record, person from records where ask = 'rollback' and app = ${app} and asked_at > ${job.row.asked_at} order by asked_at desc limit 1`
      if (byHand) throw new End('gone-back', tookBack(await pave.org(), byHand, state.main.version), { record: byHand.record, to: state.main.version })
      if (Date.parse(state.key ?? '') > job.row.asked_at.getTime()) return { wait: 5, for: 'Pave, which writes down what the emergency key did', keep: { ...kept, now, mine } }
      // Since when every call is back, as the cluster says it. Pave may hear of it later, and it writes the rest down when Git is right again.
      const back: string = kept.back ?? state.since
      if (!kept.told) await tellBack(pave, job, version, state.main.version, back, stand?.says?.text)
      const turn = await bring(pave.github, job, await goBack(pave, app, state.main, [`${version} did worse than ${state.main.version}, so every call went back by itself.`]))
      if ('wait' in turn) return { ...turn, keep: { ...kept, now, mine, told: true, back } }
      await wentBack(pave, app, version, job.record, back)
      throw new End('gone-back', stand?.says?.text ?? `${version} did worse than ${state.main.version}`, { to: state.main.version, since: back }, 'pave-releases')
    }
    const few = !!state?.main && state.next?.image === image && / calls in a day\. An approver has to say/.test(stand?.says?.text ?? '')
    if (few && kept.few !== state.step) await tellFew(pave, job, version, state.main!.version, state.step, stand!.says!.text)
    // A first version that does not come up waits without an end. Its team can mend it, so they read where to look, and the next version takes its place.
    const never = state?.step === 'closed' && !!state.ill && Date.now() - Date.parse(state.ill) > 10 * 60_000
    // Until the release program has seen this version, its last sentence is still about the one before.
    const why = state && !ours ? `${version} starts in production` : never ? `${version} does not come up in production. Its lines: pave app logs ${app} --env production. Merge a change that mends it, and ask again: the next version takes its place` : stand?.says ? told(version, stand.says.text) : 'OpenRiti'
    return { wait: 5, for: why, keep: { ...kept, now, mine, ...(few ? { few: state.step } : {}) } }
  }

  const latest: Handler = async job => {
    const draft = await draftOf(job)
    if (!draft) return late(job, 60, 'the page of this version', new End('failed', 'The page of this version is gone'))
    if (draft.pre) await github(job.row.app!).patch(`/releases/${draft.id}`, { prerelease: false, make_latest: 'true' })
    const cell = await pave.cell(job.row.app!, 'production'), reach = cell && reached(cell, job.input.version)
    job.say('pave', 'latest', { version: job.input.version, ...(reach ? { reach } : {}) })
    return { done: {} }
  }
  return { 'look-once-more': lookOnceMore, freeze, production, publish, calls, latest, ...tellSteps(pave) }
}
/** One line on the page of a version that went back, and it is no longer Latest. The notes of the next one begin with it. The reason stays in the record. */
export async function wentBack(pave: Pave, app: string, version: string, record: string, since: string | number = Date.now()): Promise<void> {
  const page = (await versions(pave, app)).find(one => one.version === version && !one.draft)
  if (!page || page.body.includes(`, ${record}`)) return
  const at = new Date(since).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })
  await pave.github.with(app, { contents: 'write' }).patch(`/releases/${page.id}`, { prerelease: true, make_latest: 'false', body: `${page.body.trimEnd()}\nWent back: ${at}, ${record}` })
}
const bare = (body: string): string => body.replace(/\n*^Run record: .*$/gm, '').trimEnd()

/** Git names again what runs. Only the version, calls, uses, settings, secrets and schedule go back, the rest stays. */
export async function goBack(pave: Pave, app: string, to: { version: string; image: string }, why: string[]): Promise<Change> {
  const path = cellPath(app, 'production'), old = await cellWith(pave, path, to.image)
  return {
    repository: 'platform-deployments', title: `Go back to ${app} ${to.version} in production`, text: [...why, '', `Image ${to.image}.`], waits: 'the check of pave-approval',
    files: async main => {
      const text = await main(path)
      if (text === undefined || !old) throw new End('failed', `There is no cell file of ${to.version} to go back to`)
      const now = parse(text) as Cell
      return { [path]: now.image === to.image ? text : cellText(back(now, old)) }
    },
    message: async () => `Back to image ${to.image}.`,
  }
}
export function back(now: Cell, old: Cell): Cell {
  return {
    ...old, paused: now.paused, owner: now.owner, tier: now.tier, data: now.data,
    components: Object.fromEntries(Object.entries(old.components).map(([name, part]) => {
      const here = now.components[name] ?? { ...part, paused: undefined }
      return [name, { ...part, openTo: here.openTo, objectives: here.objectives, copies: here.copies, size: here.size, paused: here.paused }]
    })),
    ...(now.resources ?? old.resources ? { resources: { ...old.resources, ...now.resources } } : {}),
  }
}
/** The cell file as it was when it named this image. */
async function cellWith(pave: Pave, path: string, image: string): Promise<Cell | undefined> {
  const repo = pave.github.with('platform-deployments', { contents: 'read' })
  for (const { sha } of await repo.get(`/commits?path=${encodeURIComponent(path)}&per_page=50`) ?? []) {
    const text = await repo.file(path, sha), cell = text === undefined ? undefined : parse(text) as Cell
    if (cell?.image === image) return cell
  }
  return undefined
}

/** What the person reads after `pave release promote`. */
export const planOf = (org: Org, app: string, team: string, person: string, one: Candidate): string[] => [
  `${app} ${one.version} to every customer`, ...one.changes, one.money, ...(one.people.length ? [`written by ${list(one.people.map(name => short(org, name)))}`] : []), ...(one.again ? ['Porthos looks once more first, because its last yes is too old. That takes about 5 minutes'] : one.ready || one.early.length ? [] : ['Porthos did not answer: two people have to agree, one from Security']), `needs ${toGoLive(org, team, person)}`, ...one.early.map(line => `not yet: ${line}`),
]
