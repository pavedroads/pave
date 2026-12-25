// Pave brings out the versions of our own tools too: somebody of the team asks, our shared build signs, Pave compares all of it by itself, one approver agrees, and exactly that draft becomes the version.
// Nobody can try a tool on ten of a hundred calls first, because others install it. So the yes comes last here: it is for these bytes, and nothing is built after it.
import { createHash } from 'node:crypto'
import { buildHome, tools } from '@pavedroads/specs/words'
import { parse } from 'yaml'
import { alarm } from './clock.ts'
import { Refused, Silent } from './github.ts'
import { agreed, halted, whoSaysYes } from './halt.ts'
import { late, readyOf, registry, versions, type Draft } from './image.ts'
import type { Take } from './news.ts'
import { limit, No } from './no.ts'
import type { Pave } from './pave.ts'
import { saidOf } from './porthos.ts'
import { BUILD_RECORD, PARTS_LIST, besideImage, workflow } from './proofs.ts'
import { approversOf, called, firstName, type Org } from './rights.ts'
import { End, type Handler, type Job } from './steps.ts'
import { others, usersOf, type Thing } from './tool-users.ts'

type Wanted = { version: string; commit: string; draft: number; since: string; changes: string[] }          // what each step gets
export type Made = { images: Thing[]; files: Thing[] }
const PAVE = 'pavedroads-pave[bot]', MINUTE = 60_000, LARGEST = 100 * 1024 * 1024          // bytes of one file
const STEPS = ['hold-draft', 'signed-build', 'compare', 'looked-at', 'yes-to-version', 'looked-at-again', 'bring-out', 'tell-users']

export const isTool = (name: string): boolean => (tools as readonly string[]).includes(name)
const numbers = (version: string): number[] => version.slice(1).split('.').map(Number)
/** Above 0: `a` is the newer one. */
export const compareVersions = (a: string, b: string): number => { const [x, y] = [numbers(a), numbers(b)]; return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]! }
const isOut = (one: Draft): boolean => !one.draft && /^v\d+\.\d+\.\d+$/.test(one.version)
/** The version that others install today. */
export const newest = (all: Draft[]): Draft | undefined => all.filter(isOut).sort((a, b) => compareVersions(b.version, a.version))[0]
const free = (body: string): string => body.replace(/\n*^Run record: .*$/gm, '').trimEnd()
/** What is new, in the words of the draft: every line of its list, without the marks of the page. */
export const wordsOf = (body: string): string[] => body.split(/^(?:## Is it ours\?|Image: |Commit: )/m)[0]!.split('\n').filter(line => /^(- | {2}> )/.test(line)).map(line => line.replace(/^(- | {2}> )/, '').slice(0, 300)).slice(0, 60)
const topOf = async (pave: Pave, tool: string): Promise<string> => (await pave.github.with(tool, { contents: 'read' }).get('/git/ref/heads/main'))?.object.sha

/** What `pave release promote platform-workflows` asks for. Says what is missing before anything is asked. */
export async function newVersion(pave: Pave, org: Org, tool: string, person: string) {
  const team = org.owned.get(tool)!.team, no = (message: string, fix: string) => limit(message, '/no/not-ready-yet/', { fix, owner: team })
  const [open] = await pave.records.sql<{ record: string; person: string }[]>`select record, person from records where ask = 'version' and app = ${tool} and state = 'open'`
  if (open) throw new No(409, `${open.record} is on its way already. The next version waits for it`, '/no/already-under-way/', { owner: called(open.person), record: open.record })
  const all = await versions(pave, tool), out = newest(all), top = await topOf(pave, tool), draft = all.find(one => one.draft && one.commit === top && !one.record)
  if (!out) throw no(`${tool} has no version yet. A person makes the first one by hand`, 'docs/tool.md in platform-workflows says how')
  if (out.commit === top) throw no(`Nothing is new in ${tool} since ${out.version}`, 'Merge a change first')
  if (!draft) throw no(`The newest change in ${tool} has no draft yet`, 'Wait for the build of main, about 3 minutes, and ask again')
  const { version, body } = draft, changes = wordsOf(body), waits = whoSaysYes(org, team, person), input: Wanted = { version, commit: top, draft: draft.id, since: out.version, changes }
  return {
    ask: 'version', app: tool, team, what: { version, commit: top, since: out.version, changes }, yes: true, usually: '10 minutes, and then as long as the yes takes', steps: STEPS.map(name => ({ name, input: name === 'yes-to-version' ? { ...input, waits } : input })),
    would: [`${tool} ${version} comes out, from commit ${top.slice(0, 7)}`, ...changes, `needs ${waits}`], more: { version, changes, asked: approversOf(org, team).filter(name => name !== person).map(firstName) },
  }
}

/** A signed build of ours is ready. It counts only for the ask that Pave began it for: this tool, this version, this commit. */
export const takeVersion = (pave: Pave): Take => async (asked, from) => {
  const [row] = await pave.records.sql<{ record: string }[]>`
    select r.record from records r join steps s using (record) where r.ask = 'version' and r.app = ${from.repository} and r.state = 'open' and s.name = 'signed-build' and s.input->>'version' = ${asked.version!} and s.input->>'commit' = ${from.commit}`
  if (!row) { pave.log({ level: 'warn', repository: from.repository, run: from.run, text: `a build asks for ${asked.version}, and nobody asked for that` }); return undefined }
  if (!(await pave.records.entries(row.record)).some(entry => entry.what === 'signed')) {
    await pave.records.say(row.record, 'github', 'signed', { version: asked.version, run: from.run, build: from.build, images: asked.images ?? [], files: (asked.files ?? []).map(({ name, sha256 }) => ({ name, digest: `sha256:${sha256}` })) })
  }
  void pave.steps.go(row.record, true)
  return row.record
}

/** Every version that waits for its yes, with what `pave-approval` shows on its page. Before everything is compared and looked at, nobody can agree to anything. */
export async function versionAsks(pave: Pave): Promise<object[]> {
  const rows = await pave.records.sql<any[]>`
    select r.record, r.app, r.team, r.person, s.input, c.result from records r join steps s on s.record = r.record and s.name = 'yes-to-version' join steps c on c.record = r.record and c.name = 'compare' join steps l on l.record = r.record and l.name = 'looked-at'
    where r.state = 'open' and s.state in ('waiting', 'running') and l.state = 'done' order by r.asked_at`
  return rows.map(({ input: { version, since, commit, changes }, result: { images, files, uses }, ...row }) => ({ ...row, kind: 'version', text: `${called(row.person)} asks to bring out ${row.app} ${version}`, version, since, commit, changes, images, files, uses }))
}

const no = (message: string, data: object = {}) => new End('refused', message, data)
const same = (a: Thing[], b: Thing[]): boolean => JSON.stringify([...a].sort(byName)) === JSON.stringify([...b].sort(byName)), byName = (a: Thing, b: Thing) => (a.name < b.name ? -1 : 1)
const names = (all: { name: string }[]): string => all.map(one => one.name).sort().join(', ') || 'nothing'

/** One file of a draft, as it stands there now. GitHub sends us on to its store, which gets no token of ours. */
async function fileOf(pave: Pave, tool: string, id: number): Promise<Buffer> {
  const { github } = pave, token = await github.token(tool, { contents: 'write' }), { url, owner } = github.settings
  const answer = await github.send('GET', `${url}/repos/${owner}/${tool}/releases/assets/${id}`, { accept: 'application/octet-stream', authorization: `Bearer ${token}` })
  if (!answer.ok) throw answer.status === 404 ? no('A file went away from the draft while Pave looked at it') : new Silent(`GitHub answers ${answer.status} for a file of ${tool}`)
  const pieces: Uint8Array[] = []
  let size = 0
  try { for await (const piece of answer.body ?? []) { if ((size += piece.length) > LARGEST) throw no('A file at the draft is larger than 100 MB'); pieces.push(piece) } } catch (error) { throw error instanceof End ? error : new Silent('GitHub stopped in the middle of a file') }
  return Buffer.concat(pieces)
}

/**
 * What stands at the draft now, and that each piece of it is ours: exactly what tool.yaml names at this commit, signed by a version of our shared build that counts, from this commit of main.
 * Pave reads the registry and the draft itself. What the build said only has to agree with that.
 */
export async function whatStands(pave: Pave, tool: string, record: string, { version, commit, draft: id, since }: Wanted, said: Made & { build: string }): Promise<Made> {
  const all = await versions(pave, tool), draft = all.find(one => one.id === id), repo = pave.github.with(tool, { contents: 'write' })
  if (!draft?.draft || draft.version !== version || draft.commit !== commit || draft.record !== record) throw no(`Somebody changed the draft ${version}. Ask again`)
  const { accepted, blocked } = await pave.guardrails(true), before = all.find(one => isOut(one) && one.version === since)
  if (!accepted.tool?.includes(said.build)) throw no(`${version} was built with ${said.build} of our shared build, and that one does not count`)
  // A commit that main never had, or one that is older than the version before, is not the next version.
  if (!['ahead', 'identical'].includes((await repo.get(`/compare/${commit}...main`))?.status)) throw no(`The commit of ${version} is not on main`)
  if (before?.commit && (await repo.get(`/compare/${before.commit}...${commit}`))?.status !== 'ahead') throw no(`${version} would be older than ${since}`)

  const says = parse(await repo.file('tool.yaml', commit) ?? '') ?? {}, wantsImages: string[] = Object.keys(says.images ?? {}), wantsFiles: string[] = says.files ?? [], wanted = { images: wantsImages, files: wantsImages.length + wantsFiles.length > 0 ? wantsFiles : [`${tool}.tgz`] }
  const images = [...draft.body.matchAll(/^Image: ghcr\.io\/pavedroads\/([a-z0-9-]+)@(sha256:[0-9a-f]{64})\s*$/gm)].map(([, name, digest]) => ({ name: name!, digest: digest! })), assets: { id: number; name: string }[] = (await repo.get(`/releases/${id}`))?.assets ?? [], files: Thing[] = []
  for (const [what, have, want] of [['images', images, wanted.images], ['files', assets, wanted.files]] as const) if (names(have) !== names(want.map(name => ({ name })))) throw no(`The draft ${version} has other ${what} than tool.yaml: ${names(have)}, not ${names(want.map(name => ({ name })))}`)

  const by = { signers: [workflow(buildHome(said.build), 'tool.yml', said.build)], repository: tool, branch: 'main' }
  const signed = async (name: string, look: () => Promise<{ commit: string }>) => {
    try { if ((await look()).commit !== commit) throw no(`${name} was built from another commit than ${version}`) } catch (error: any) { throw error instanceof End || error.status !== 422 ? error : no(`${name} misses a signature that counts. ${error.message}`) }
  }
  for (const { name, digest } of images) {
    if (blocked.has(digest)) throw no(`Security blocked the image ${name}`)
    const beside = await registry(() => besideImage(pave.registry, `pavedroads/${name}`, digest))
    for (const type of [BUILD_RECORD, PARTS_LIST]) await signed(name, () => pave.proofs(beside.image, beside.bundles, { type, ...by }))
  }
  for (const { id, name } of assets) {
    const bytes = await fileOf(pave, tool, id), digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`
    const kept = (await pave.github.with(tool, { attestations: 'read' }).get(`/attestations/${digest}?per_page=100`))?.attestations ?? []
    await signed(name, () => pave.proofs({ digest, bytes }, kept.map((one: any) => one.bundle).filter(Boolean), { type: BUILD_RECORD, ...by }))
    files.push({ name, digest })
  }
  if (!same(images, said.images) || !same(files, said.files)) throw no(`What stands at the draft ${version} is not what the build signed`)
  return { images, files }
}

/** Asks whose build this very program is about to begin. After a break nobody stands here, and Pave looks first whether the build runs already. */
const begins = new Set<string>()

export function toolSteps(pave: Pave): Record<string, Handler> {
  const repo = (job: Job) => pave.github.with(job.row.app!, { contents: 'write' }), draftOf = async (job: Job) => (await versions(pave, job.row.app!)).find(one => one.id === job.input.draft)
  /** GitHub forgets the number of a draft that is changed without it, so everything is sent each time. */
  const write = (job: Job, body: string, more: object = { draft: true }) => repo(job).patch(`/releases/${job.input.draft}`, { tag_name: job.input.version, name: job.input.version, target_commitish: job.input.commit, body, ...more })
  /** An ask that ends without a version lets its draft go, so that the next build can use it. */
  const orLetGo = (handler: Handler): Handler => async job => {
    try { return await handler(job) } catch (error) {
      const draft = error instanceof End ? await draftOf(job) : undefined
      if (draft?.draft && draft.record === job.record) await write(job, free(draft.body))
      throw error
    }
  }
  /** Until the yes, whoever asked can take it back, and an approver can say no. */
  const unlessNo = (handler: Handler): Handler => orLetGo(async job => { const said = await halted(pave, job.record); if (said) throw said; return handler(job) })

  /** Our number in the draft holds it: a merge from now on begins the next one. A build may write in the same second, so Pave looks once more a little later. */
  const hold: Handler = async job => {
    const { version, commit } = job.input as Wanted, draft = await draftOf(job)
    if (!draft?.draft || draft.version !== version || draft.commit !== commit || (draft.record && draft.record !== job.record)) throw no('Something was merged in the same moment. Ask again, then it is in the list')
    if (!draft.record) await write(job, `${free(draft.body)}\nRun record: ${job.record}`)
    return draft.record && job.kept ? { done: {} } : { wait: 5, for: 'a second look at the draft', keep: { held: true } }
  }

  /** Our shared build signs exactly this commit. It is started once, also when Pave dies in the same second. */
  const build: Handler = async job => {
    const tool = job.row.app!, { version, commit } = job.input as Wanted, { had, sent, looks = 0 } = job.kept ?? {}, waits = `our shared build, which signs ${version}`, actions = pave.github.with(tool, { actions: 'read' })
    const all = (((await actions.get('/actions/workflows/ci.yml/runs?event=repository_dispatch&per_page=30'))?.workflow_runs ?? []) as any[]).filter(run => run.event === 'repository_dispatch' && run.actor?.login === PAVE)
    if (!had) { begins.add(job.record); return { wait: 0, for: waits, keep: { had: all.map(run => run.id) } } }                // written down before it is started
    const runs = all.filter(run => !had.includes(run.id)), goesOn = all.some(run => run.status !== 'completed'), said = (await pave.records.entries(job.record)).find(entry => entry.what === 'signed')
    if (said && !goesOn) return { done: { build: said.data.build, run: said.data.run, images: said.data.images, files: said.data.files } }
    if (runs.some(run => run.head_sha !== commit)) throw no('Something was merged before the build began. Ask again, then it is in the list')
    const broken = runs.find(run => run.status === 'completed' && run.conclusion !== 'success')
    if (broken && !goesOn && !runs.some(run => run.conclusion === 'success')) {
      const where = ((await actions.get(`/actions/runs/${broken.id}/jobs?per_page=100`))?.jobs ?? []).find((one: any) => one.conclusion === 'failure'), step = where?.steps?.find((one: any) => one.conclusion === 'failure')?.name
      throw new End('failed', `The build of ${version} broke${where ? ` in ${where.name}${step ? `, at "${step}"` : ''}` : ''}. No version comes out`, { run: broken.html_url })
    }
    if (!sent && runs.length === 0) {
      if (!begins.has(job.record) && looks < 4) return { wait: 15, for: waits, keep: { had, looks: looks + 1 } }
      // The count goes back to nothing before the start. So when this program dies right after it, the next one looks four times again, and starts nothing twice.
      if (!begins.has(job.record)) { begins.add(job.record); return { wait: 0, for: waits, keep: { had } } }
      await repo(job).post('/dispatches', { event_type: 'release', client_payload: { version, commit, record: job.record } })
      begins.delete(job.record)
    }
    const turn = late(job, 60, waits, new End('failed', `The build of ${version} gave no answer within an hour`), 15)
    return 'wait' in turn ? { ...turn, keep: { ...turn.keep, had, sent: true } } : turn
  }

  const compare: Handler = async job => {
    const tool = job.row.app!, wanted = job.input as Wanted, made = await whatStands(pave, tool, job.record, wanted, job.results['signed-build']), uses = await usersOf(pave, tool, wanted.version, made.images)
    job.say('pave', 'compared', { version: wanted.version, commit: wanted.commit, ...made })
    return { done: { ...made, uses: [...uses.map(one => one.says), others(tool)], tell: uses.map(one => one.repository) } }
  }

  /** Porthos looks at each image. Its yes has to count when the version comes out, so this runs before the question and once more after the answer. */
  const looked: Handler = async job => {
    const { images } = job.results.compare as Made, { asked, sent } = job.kept ?? {}, open: Thing[] = []
    for (const { name, digest } of images) {
      if (await readyOf(pave, name, digest)) continue
      const said = asked && await saidOf(pave, name, digest, asked - MINUTE)
      if (said?.answer === 'holds') throw no(`Porthos holds the image ${name} up. Security can read why`)
      if (said?.answer === 'not-looked') throw no(`Porthos could not look at the image ${name}. Ask again later`)
      open.push({ name, digest })
    }
    if (open.length === 0) { if (images.length > 0 && job.name === 'looked-at') job.say('porthos', 'ready', { images: images.map(one => one.name) }); return { done: {} } }
    if (!asked) { job.say('pave', 'asked-porthos', {}); return { wait: 0, for: 'Porthos', keep: { asked: Date.now() } } }
    if (!sent) for (const { name, digest } of open) await pave.github.with('security-scanning', { contents: 'write' }).post('/dispatches', { event_type: 'look', client_payload: { app: name, image: digest, record: job.record } })
    const turn = late(job, 40, 'Porthos', no('Porthos gave no answer within 40 minutes. Ask again later'), 15)
    return 'wait' in turn ? { ...turn, keep: { ...turn.keep, sent: true } } : turn
  }

  /** One approver of the team, a real person. `pave-approval` judges that. Pave only makes sure that a yes in rehearsal never gets through here, and that it was for this commit. */
  const yes: Handler = async job => {
    const said = await agreed(pave, job.record)
    if (!said) return { wait: 60, for: job.input.waits }
    if (said.data.note === 'rehearsal') throw no('A yes in rehearsal counts for the apps of invented teams only')
    if (said.data.commit !== job.input.commit) throw no('The yes was for another commit')
    return { done: { by: said.who, note: said.data.note } }
  }

  /** The tag stands on the commit that was agreed to, whatever main holds by now. What a person brought out by hand meanwhile is taken as it is. */
  const bringOut: Handler = async job => {
    const tool = job.row.app!, wanted = job.input as Wanted, { version, commit } = wanted, all = await versions(pave, tool), draft = all.find(one => one.id === wanted.draft), byHand = all.find(one => isOut(one) && one.version === version)
    const tag = async () => (await repo(job).get(`/git/ref/tags/${version}`))?.object.sha, other = async (there: string) => {
      await alarm(pave, `The tag ${version} of ${tool} stands on another commit than the one that was agreed to`, 'security', { soon: true, page: pave.page(job.record) })
      return new End('failed', `The tag ${version} stands on another commit. Security has to look`, { tag: there, commit })
    }
    /** What came out can't be changed any more, and GitHub names the digest of each file. Did somebody exchange one in the last second? Then nobody is told to use it. */
    const exchanged = async (id: number): Promise<void> => {
      const agreed = (job.results.compare as Made).files, there: any[] = (await repo(job).get(`/releases/${id}`))?.assets ?? []
      if (there.length === agreed.length && there.every(one => agreed.some(file => file.name === one.name && file.digest === one.digest))) return
      await alarm(pave, `The files of ${tool} ${version} are not the ones that were agreed to. Nobody may use this version`, 'security', { soon: true, page: pave.page(job.record) })
      throw new End('failed', `${version} came out with other files than were agreed to. Nobody may use it. Security has to look`, { version, commit })
    }
    if (byHand) {
      const there = await tag()
      if (there !== commit) throw await other(there)
      if (byHand.record === job.record) await exchanged(byHand.id)                       // it was Pave itself, right before it stopped
      job.say('pave', 'published', { version, commit, page: byHand.page })
      return { done: { page: byHand.page } }
    }
    if (!draft) throw new End('failed', `The draft ${version} is gone, and nothing came out`)
    const out = newest(all)
    if (out && compareVersions(out.version, version) > 0) throw no(`${out.version} is out by now. ${version} would be a step back`)
    // Between the question and the answer hours can pass. What comes out is what the page showed, or nothing.
    const { images, files } = job.results.compare as Made, now = await whatStands(pave, tool, job.record, wanted, { images, files, build: job.results['signed-build'].build })
    if (!same(now.images, images) || !same(now.files, files)) throw no(`What stands at the draft ${version} is not what was agreed to`)
    try { await repo(job).post('/git/refs', { ref: `refs/tags/${version}`, sha: commit }) } catch (error) {
      if (!(error instanceof Refused) || error.status !== 422) throw error
      const there = await tag()
      if (there !== commit) throw await other(there)
    }
    const { by, note } = job.results['yes-to-version'], made = await write(job, `${free(draft.body)}\nAgreed: ${called(by)}${note ? `, ${note}` : ''}\nRun record: ${job.record}`, { draft: false, prerelease: false, make_latest: 'true' })
    await exchanged(draft.id)
    job.say('pave', 'published', { version, commit, page: made.html_url ?? draft.page, ...(made.immutable === undefined ? {} : { immutable: made.immutable }) })
    return { done: { page: made.html_url ?? draft.page } }
  }

  /** Each place that has to name the new version gets a record of its own, so this one can end and the next version can begin. */
  const tell: Handler = async job => {
    const tool = job.row.app!, { version } = job.input as Wanted, { images, tell } = job.results.compare as Made & { tell: string[] }, records: string[] = []
    for (const repository of tell) {
      const input = { tool, version, repository, images, because: job.record }, { record } = await pave.records.begin({ ask: 'take-version', app: tool, team: job.row.team ?? undefined, person: job.row.person, what: input, caller: 'pave', key: `${job.record} ${repository}`, steps: [{ name: 'take-version', input }] })
      records.push(record); void pave.steps.go(record)
    }
    if (records.length > 0) job.say('pave', 'told-users', { records, places: tell })
    return { done: { records } }
  }

  return { 'hold-draft': unlessNo(hold), 'signed-build': unlessNo(build), compare: unlessNo(compare), 'looked-at': unlessNo(looked), 'yes-to-version': unlessNo(yes), 'looked-at-again': unlessNo(looked), 'bring-out': orLetGo(bringOut), 'tell-users': tell }
}
