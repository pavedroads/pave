// An app has one name for good: payments. Its repository on GitHub is called after its type and that name: product-api-payments.
// `company-org/repositories.yaml` ties the two together. This file makes one list out of it, and nothing else in Pave builds the name of a repository or takes one apart.
// The list stands under the name that we use: an app under its own, one of our repositories under its own. So whatever Pave wrote down about payments counts on when its repository gets another name.
import { appOf, appRepository, namesOf as namesInTime } from '@pavedroads/specs/words'
import { parse } from 'yaml'
import type { Tree } from './ours.ts'

/** `repository`: how GitHub calls it. */
export type Owned = { team: string; repository: string; retired?: string }
export type List = Map<string, Owned>
const FILE = 'repositories.yaml', OWNER = 'pavedroads'

export const day = (value: unknown): string => (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10)
/** An app, by its own name or by the name of its repository. Everything else in the list is one of our own repositories, or the wiki of a team. */
export const isApp = (name: string): boolean => appOf(name) !== undefined
/** payments, whether somebody says payments or product-api-payments. A part keeps its place: product-api-payouts/payout-file is payouts/payout-file. */
export const ownName = (name: string): string => name.replace(/^[^/]+/, first => appOf(first) ?? first)

const read = (text: string | undefined): [string, Record<string, any>][] => Object.entries<any>(parse(text ?? '') ?? {}).map(([repository, line]) => [repository, typeof line === 'string' ? { team: line } : line ?? {}])
/** The one list. With two lines for one app nobody guesses, whatever they look like: it has no team and no repository until `company-org` says which one is right. */
export function listOf(text: string | undefined): List {
  const list: List = new Map()
  for (const [repository, { team, retired }] of read(text)) {
    const name = ownName(repository)
    if (list.has(name)) { list.set(name, { team: '', repository: '' }); continue }
    list.set(name, { team, repository, ...(retired ? { retired: day(retired) } : {}) })
  }
  return list
}
const lists = new WeakMap<Tree, List>()
/** The same for `company-org` as it stands on main. GitHub is asked by it all day long, so it is made once. */
export function ownedIn(tree: Tree): List {
  const list = lists.get(tree) ?? listOf(tree.files.get(FILE))
  lists.set(tree, list)
  return list
}

/** Under which names GitHub may know it, the one of now first. What was built under another one lies there, and its proofs say so. `company-specs` has these names, and no other one ever counts. */
export const namesOf = (list: List, name: string): string[] => { const one = list.get(ownName(name)); return one ? namesInTime(one.repository) : [name] }
/** https://github.com/pavedroads/product-api-payments, or a page of it. */
export const onGitHub = (list: List, name: string, path = ''): string => `https://github.com/${OWNER}/${namesOf(list, name)[0]}${path}`
/** The repository that a new app gets: product-api-loyalty. */
export const newRepository = ({ type, name }: { type: string; name: string }): string => appRepository(type, name)
/** Somebody calls a new app product-api-loyalty, like its repository: they mean loyalty. Undefined: the name does not begin like that. */
export const meantFor = (name: string): string | undefined => (name.startsWith('product-') ? ownName(name).replace(/^product-/, '') : undefined)

/** One new line, where the alphabet wants it. Every other line stays as it is. */
export function withLine(text: string, name: string, value: string): string {
  const lines = text.replace(/\n*$/, '').split('\n').filter((line, _, all) => line !== '' || all.length > 1), after = lines.findIndex(line => /^[.a-z]/.test(line) && line.split(':')[0]!.localeCompare(name, 'en') > 0)
  return `${lines.toSpliced(after < 0 ? lines.length : after, 0, `${name}: ${value}`).join('\n')}\n`
}
/** The same file with something new about one of them. The rest of its line stays. */
export function withNews(text: string, name: string, news: { team?: string; retired?: string }): string {
  const repository = listOf(text).get(ownName(name))?.repository, line = new RegExp(`^${repository?.replaceAll('.', '\\.')}: .*$`, 'm')
  // Without this, an owner who did not change would look like a change that main has already.
  if (!repository || !line.test(text)) throw new Error(`${name} has no line of its own in company-org/repositories.yaml`)
  const { team, ...more } = { ...read(text).find(([one]) => one === repository)![1], ...news }, words = Object.entries({ team, ...more, ...(more.retired ? { retired: day(more.retired) } : {}) }).map(([key, value]) => `${key}: ${value}`)
  return text.replace(line, `${repository}: ${words.length > 1 ? `{${words.join(', ')}}` : team}`)
}
