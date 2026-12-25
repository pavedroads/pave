// What Porthos wrote down in `porthos-results` beside its signed yes: a no, a look that was not possible, and what is open in an app.
import { namesOf } from './apps.ts'
import type { Pave } from './pave.ts'

const PORTHOS = 'pavedroads-porthos[bot]'
export type Said = { image: string; answer: 'ready' | 'holds' | 'not-looked'; why: string | null; looked: string }
type Kind = 'flaw' | 'key' | 'base' | 'blocked' | 'proof' | 'moved'
export type Finding = {
  number: number; kind: Kind; what: string | null; id: string | null; package: string | null; serious: boolean; attacked: boolean; fix: string | null; lastDay: string | null
  holds: string[]; images: Record<string, Place>
}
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
const results = (pave: Pave) => pave.github.with('porthos-results', { issues: 'read' })

/** An image has the name under which it lies at GitHub, and that is the name its repository had when it was built. So one app can stand there under more than one. */
const namesIn = async (pave: Pave, app: string): Promise<string[]> => [...new Set([...namesOf(await pave.owned(), app), app])]
/** The look was fine, and only the signature failed. Asking again after some minutes helps. */
export const notSigned = (said: Said | undefined): boolean => said?.answer === 'not-looked' && said.why === 'not-signed'
/** What it said last about this image, when that is newer than `since`. */
export async function saidOf(pave: Pave, app: string, image: string, since = 0): Promise<Said | undefined> {
  const { data } = await results(pave).news('/issues?state=open&labels=answers&per_page=10'), all: Record<string, Said> = block(written(data ?? []).at(-1)?.body ?? '') ?? {}
  return (await namesIn(pave, app)).map(name => all[`${name}@${image.slice(7, 19)}`]).filter(said => said?.image === image && Date.parse(said.looked) >= since).sort((a, b) => (a!.looked < b!.looked ? 1 : -1))[0]
}

const last = new WeakMap<Pave, { at: number; all: Finding[] }>()
/** A finding as this app sees it, or this one image of it. The top of a finding belongs to the image whose day comes first, and that may be somebody else's. */
function seenBy(one: Finding, names: string[], image?: string): Finding | undefined {
  const own = Object.entries(one.images).filter(([key]) => names.some(name => (image ? key === `${name}@${image.slice(7, 19)}` : key.startsWith(`${name}@`)))).map(([, place]) => place), [near] = own.filter(place => place.fix).sort((a, b) => ((a.lastDay ?? '9999') < (b.lastDay ?? '9999') ? -1 : 1))
  if (own.length === 0) return undefined
  const { fix = one.fix, lastDay = one.lastDay } = near ?? own[0]!
  return { ...one, fix, lastDay, serious: own.some(place => place.serious ?? one.serious), attacked: own.some(place => place.attacked ?? one.attacked) }
}
/** What is open in this app, or in this one image of it, the most urgent first. Asked once a minute at most, because it can be several hundred. */
export async function findingsOf(pave: Pave, app: string, image?: string): Promise<Finding[]> {
  let had = last.get(pave)
  if (!had || Date.now() - had.at > 60_000) last.set(pave, had = { at: Date.now(), all: written(await results(pave).all('/issues?state=open&labels=finding&per_page=100')).flatMap(one => { const said = block(one.body ?? ''); return said?.images ? [{ ...said, number: one.number }] : [] }) })
  const names = await namesIn(pave, app), weight = (one: Finding) => `${one.attacked ? 0 : 1}${one.holds.length ? 0 : 1}${one.lastDay ?? '9999'}`
  return had.all.flatMap(one => seenBy(one, names, image) ?? []).sort((a, b) => (weight(a) < weight(b) ? -1 : 1))
}
