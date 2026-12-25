// What Porthos wrote down in `security-scanning-results` beside its signed yes: a no, a look that was not possible, and what is open in an app.
import { isApp, namesOf, ownName } from './apps.ts'
import type { Pave } from './pave.ts'
import { list } from './rights.ts'

const PORTHOS = 'pavedroads-porthos[bot]'
export type Said = { image: string; answer: 'ready' | 'holds' | 'not-looked'; why: string | null; looked: string }
type Kind = 'flaw' | 'key' | 'base' | 'blocked' | 'proof' | 'moved'
export type Finding = {
  number: number; kind: Kind; what: string | null; id: string | null; package: string | null; serious: boolean; attacked: boolean; fix: string | null; lastDay: string | null
  holds: string[]; images: Record<string, Place>
}
/** As it stands in the issue. `key` is its name for good. `others` is an image that others made, `blind` what nobody could look at: neither is ever in an app. `team`: who answers for it, when that is not the team of an app. */
type Written = Omit<Finding, 'kind'> & { kind: Kind | 'others' | 'blind'; key?: string; team?: string }
/** The same finding in one image. Debian and Alpine may mend one flaw on two days, so each image has a fix and a last day of its own. */
type Place = { version: string | null; holds: boolean; exception: string | null } & Partial<Pick<Finding, 'fix' | 'lastDay' | 'serious' | 'attacked'>>
/** The page that says more, and the rule behind it. A key that got out is more urgent than any rule. */
export const PAGE: Record<Kind, string> = { flaw: '/rules/sec-04/', key: '/no/a-key-got-out/', base: '/rules/sec-10/', blocked: '/rules/sec-01/', proof: '/rules/sec-01/', moved: '/rules/sec-01/' }
export const ruleOf = (kind: Kind): string => /sec-\d\d/.exec(PAGE[kind])?.[0].toUpperCase() ?? 'SEC-01'

/** One finding in the words for this app alone. The title of the issue may name others. */
export const inWords = (one: Finding): string => ({
  flaw: `${one.id} in ${one.package}${one.attacked ? ', and attackers use it' : one.serious ? ', a serious flaw' : ''}`, key: `a key or a password lies in the image: ${one.what}`, blocked: 'Security blocked it',
  base: one.what === 'ended' ? 'the base it stands on gets no fixes any more' : 'the base it stands on is not on our list', proof: 'nobody can prove where the image comes from', moved: 'its name leads to another image now',
})[one.kind]

/** The block for programs at the end of an issue. */
function block(text: string): any {
  try { return JSON.parse(/```json\n([\s\S]*)\n```/.exec(text.split('<!-- for programs -->').at(-1)!)![1]!) } catch { return undefined }
}
/** Issues that only the App of Porthos can have written. */
const written = (all: any[]): any[] => all.filter(one => one.user?.login === PORTHOS && !one.pull_request)
const results = (pave: Pave) => pave.github.with('security-scanning-results', { issues: 'read' })

/** An image has the name under which it lies at GitHub, and that is the name its repository had when it was built. So one app can stand there under more than one. */
const namesIn = async (pave: Pave, app: string): Promise<string[]> => [...new Set([...namesOf(await pave.owned(), app), app])]
/** The look was fine, and only the signature failed. Asking again after some minutes helps. */
export const notSigned = (said: Said | undefined): boolean => said?.answer === 'not-looked' && said.why === 'not-signed'
/** What it said last about this image, when that is newer than `since`. */
export async function saidOf(pave: Pave, app: string, image: string, since = 0): Promise<Said | undefined> {
  const { data } = await results(pave).news('/issues?state=open&labels=answers&per_page=10'), all: Record<string, Said> = block(written(data ?? []).at(-1)?.body ?? '') ?? {}
  return (await namesIn(pave, app)).map(name => all[`${name}@${image.slice(7, 19)}`]).filter(said => said?.image === image && Date.parse(said.looked) >= since).sort((a, b) => (a!.looked < b!.looked ? 1 : -1))[0]
}

const last = new WeakMap<Pave, { at: number; all: Written[] }>()
/** Every open finding. Asked once a minute at most, because it can be several hundred. */
async function allOpen(pave: Pave): Promise<Written[]> {
  let had = last.get(pave)
  if (!had || Date.now() - had.at > 60_000) last.set(pave, had = { at: Date.now(), all: written(await results(pave).all('/issues?state=open&labels=finding&per_page=100')).flatMap(one => { const said = block(one.body ?? ''); return said?.images ? [{ ...said, number: one.number }] : [] }) })
  return had.all
}
const isInImage = (one: Written): one is Written & Finding => one.kind !== 'others' && one.kind !== 'blind'
type Weight = Pick<Finding, 'attacked' | 'holds' | 'lastDay'>
const weight = (one: Weight): string => `${one.attacked ? 0 : 1}${one.holds.length ? 0 : 1}${one.lastDay ?? '9999'}`
const byWeight = <T extends Weight>(all: T[]): T[] => all.sort((a, b) => (weight(a) < weight(b) ? -1 : 1))
/** A finding as those see it to whom these places belong. The top of a finding belongs to the image whose day comes first, and that may be somebody else's. */
function seenBy(one: Finding, mine: (place: string) => boolean): Finding | undefined {
  const own = Object.entries(one.images).filter(([place]) => mine(place)).map(([, place]) => place), [near] = own.filter(place => place.fix).sort((a, b) => ((a.lastDay ?? '9999') < (b.lastDay ?? '9999') ? -1 : 1))
  if (own.length === 0) return undefined
  const { fix = one.fix, lastDay = one.lastDay } = near ?? own[0]!
  return { ...one, fix, lastDay, serious: own.some(place => place.serious ?? one.serious), attacked: own.some(place => place.attacked ?? one.attacked) }
}
/** What is open in this app, or in this one image of it, the most urgent first. */
export async function findingsOf(pave: Pave, app: string, image?: string): Promise<Finding[]> {
  const all = await allOpen(pave), names = await namesIn(pave, app), mine = (place: string) => names.some(name => (image ? place === `${name}@${image.slice(7, 19)}` : place.startsWith(`${name}@`)))
  return byWeight(all.filter(isInImage).flatMap(one => seenBy(one, mine) ?? []))
}

/** What lies in no app, for the team that answers for it. `number`: its issue. A line about several has none. */
export type Open = { what: string; app?: string; lastDay: string | null; number?: number }
const nameAt = (place: string): string => ownName(place.replace(/@.*/, '').replace(/^code\//, ''))
const few = (names: string[]): string => list(names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names)
/** The repository in whose code a key lies. No image is named there. */
const keyInCode = (one: Written): string | undefined => /^key (code\/\S+)/.exec(one.key ?? '')?.[1]
/** Only Security can find these out: where an image comes from, who moved its name, why it is blocked, and what became of a key in our code. */
const isSecuritys = (one: Written): boolean => ['proof', 'moved', 'blocked'].includes(one.kind) || keyInCode(one) !== undefined

/** The program that asks for each yes, also for the changes of Platform. Security makes it, so what is open in it is for them alone. */
const asksForTheYes = (place: string): boolean => nameAt(place) === 'pave-approval'

/** Platform reads what is open in the images that everybody builds on and in our own programs, and in one line what others made. Security reads what only they can find out, and what is open in the program that asks for each yes. The most urgent first. */
export async function findingsFor(pave: Pave, team: string): Promise<Open[]> {
  if (team !== 'platform' && team !== 'security') return []
  const all = await allOpen(pave), owned = await pave.owned(), isOfAnApp = (name: string) => isApp(name) && owned.has(name)
  const about = (places: string[], what: string) => { const names = [...new Set(places.map(nameAt))].sort(); return names.length === 1 && isOfAnApp(names[0]!) ? { app: names[0]!, what } : { what: `${few(names)}: ${what}` } }
  const openIn = (mine: (place: string) => boolean): (Open & Weight)[] => all.filter(isInImage).filter(one => !isSecuritys(one)).flatMap(one => {
    const seen = seenBy(one, mine), places = Object.keys(one.images).filter(mine), holds = places.filter(place => one.images[place]!.holds)
    // Without a last day there is no fix yet, as in an app. Only what stops everything new is told all the same.
    return seen && (seen.lastDay || holds.length) ? [{ ...seen, holds, ...about(places, `${inWords(seen)}${seen.lastDay ? '' : '. Nothing new goes live with it'}`) }] : []
  })
  if (team === 'security') return [...byWeight(openIn(asksForTheYes)), ...byWeight(all.filter(one => isSecuritys(one) || (one.kind === 'blind' && !one.team))).map(one => {
    const code = keyInCode(one), places = Object.keys(one.images)
    return { ...(code ? about([code], `a key or a password lies in the code: ${one.what}`) : isInImage(one) ? about(places, inWords(one)) : { what: `Porthos could not look for keys everywhere: ${few(places.map(nameAt))}` }), lastDay: null, number: one.number }
  })]
  return byWeight([...openIn(place => /^(images\/)?[a-z0-9-]+@/.test(place) && !isOfAnApp(nameAt(place)) && !asksForTheYes(place)), ...madeByOthers(all)])
}
/** Each image that others made has an issue of its own, with all there is to know. One thing mends it, its maker's next version, so here all of them are one line. */
function madeByOthers(all: Written[]): (Open & Weight)[] {
  const old = all.filter(one => one.kind === 'others'), used = old.filter(one => one.attacked).length, unseen = all.filter(one => one.kind === 'blind' && one.team === 'platform').flatMap(one => Object.keys(one.images)).length, images = (n: number) => `${n} image${n === 1 ? '' : 's'} that others made`
  const words = [...(old.length ? [`${images(old.length)} need${old.length === 1 ? 's' : ''} a newer version${used ? `, and attackers use a flaw in ${old.length === 1 ? 'it' : `${used} of them`}` : ''}`] : []), ...(unseen ? [`${old.length ? unseen : images(unseen)} could not be looked at`] : [])]
  return words.length ? [{ what: words.join('. '), lastDay: null, attacked: used > 0, holds: [] }] : []
}
