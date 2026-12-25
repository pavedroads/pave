// The images of others that we may use: the cards of `platform-images`, who looks after each, until when it is mended, which of our apps stand on it, and what Porthos found in it.
import { parse } from 'yaml'
import { isMissing } from './github.ts'
import type { Pave } from './pave.ts'
import { findingsOf, inWords } from './porthos.ts'
import { called, type Somebody } from './rights.ts'

type Card = { name: string; owner: string; purpose: string; use: 'base' | 'tool' | 'as-is'; ends: string; next?: string }
type App = { app: string; team: string }
const REPOSITORY = 'https://github.com/pavedroads/platform-images', FIVE = 5 * 60_000
const named = (text = ''): string[] => [...new Set([...text.matchAll(/\bpavedroads\/images\/([a-z0-9-]+)[:@]/g)].map(found => found[1]!))]
/** A cell of the list, without its signs for bold, code and links. */
const plain = (text: string): string => text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*|`/g, '').trim()

const kept = new WeakMap<Pave, Map<string, { at: number; names: string[] }>>()
/** What the Dockerfile of an app on `main` stands on. Asked again after five minutes. While GitHub is silent the last answer holds, and a new app whose repository is not there yet stands on nothing. */
async function under(pave: Pave, app: string): Promise<string[]> {
  const all = kept.get(pave) ?? new Map<string, { at: number; names: string[] }>(), had = all.get(app)
  kept.set(pave, all)
  if (had && Date.now() - had.at < (pave.ours.fresh ? FIVE : 0)) return had.names
  try {
    const names = named(await pave.github.with(app, { contents: 'read' }).file('Dockerfile', 'main'))
    all.set(app, { at: Date.now(), names })
    return names
  } catch (error: any) {
    if (had) return had.names
    if (isMissing(error)) return []
    throw error
  }
}

/** image -> the apps on it: by their Dockerfile, and by the types behind their database, topic and files. */
async function standing(pave: Pave, apps: App[]): Promise<Map<string, App[]>> {
  const types = (await pave.ours.main('platform-golden-paths')).files, cells = (await Promise.all((['development', 'staging', 'production'] as const).map(place => pave.cells(place)))).flat(), on = new Map<string, App[]>()
  await Promise.all(apps.map(async one => {
    const used = cells.filter(cell => cell.app === one.app).flatMap(cell => [...Object.values(cell.components), ...Object.values(cell.resources ?? {})]).flatMap(({ type }) => named(types.get(`types/${type.replace(' ', '-')}.yaml`)))
    for (const name of new Set([...await under(pave, one.app), ...used])) on.set(name, [...on.get(name) ?? [], one])
  }))
  return on
}

/** The table under "Turned down" in LIST.md. "The same" means what the line above says. */
function turnedDown(list = ''): { name: string; why: string; instead: string; lookAgain?: string }[] {
  const lines = list.split(/^## Turned down.*$/m)[1]?.split(/^## /m)[0]!.split('\n').filter(line => line.startsWith('|')).slice(2) ?? [], out: { name: string; why: string; instead: string; lookAgain?: string }[] = []
  for (const line of lines) {
    const [name = '', why = '', instead = '', again = ''] = line.split('|').slice(1, -1).map(plain)
    out.push({ name, why, instead: instead === 'The same' ? out.at(-1)?.instead ?? instead : instead, ...(again ? { lookAgain: again } : {}) })
  }
  return out
}

export async function imagesOf(pave: Pave, who: Somebody, apps: App[]): Promise<object> {
  const [{ files }, on] = await Promise.all([pave.ours.main('platform-images'), standing(pave, apps)]), cards = [...files].filter(([path, text]) => /^[a-z0-9-]+\.yaml$/.test(path) && /^kind: Image$/m.test(text)), order = ['base', 'as-is', 'tool']
  const found = async ({ name, owner }: Card): Promise<object> => {
    if (!who.security && !who.teams.some(one => one.team === owner)) return { no: `What Porthos found in ${name} is for ${called(owner)} and Security` }
    const all = await findingsOf(pave, `images/${name}`).catch(() => undefined)
    return all ? { list: all.map(one => ({ what: inWords(one), ...(one.lastDay ? { lastDay: one.lastDay } : {}), ...(one.fix ? { fix: `${one.package} ${one.fix}` } : {}) })) } : { waitsFor: 'GitHub, which does not answer' }
  }
  const images = await Promise.all(cards.map(async ([, text]) => {
    const card = parse(text) as Card
    return { name: card.name, purpose: card.purpose, use: card.use, owner: card.owner, ends: String(card.ends), ...(/^# .*\bguess\b/m.test(text) ? { guess: true } : {}), ...(card.next ? { next: card.next } : {}), on: (on.get(card.name) ?? []).sort((a, b) => (a.app < b.app ? -1 : 1)), found: await found(card) }
  }))
  return { asOf: new Date(Date.now()).toISOString(), images: images.sort((a, b) => order.indexOf(a.use) - order.indexOf(b.use) || (a.name < b.name ? -1 : 1)), turnedDown: turnedDown(files.get('LIST.md')), wish: `${REPOSITORY}/issues/new/choose` }
}
