// app.yaml on this laptop: where it is, what stands in it, and how one more block gets in.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parse } from 'yaml'
import { ownName } from '../api/apps.ts'
import { no, yours } from './ends.ts'
import { plain } from './say.ts'

export type Component = {
  type: string, schedule?: string, calls?: string[], uses?: string[], settings?: Record<string, string>, secrets?: string[]
  openTo?: string[] | Record<string, string[]>, environments?: Record<string, { settings?: Record<string, string> }>
}
export type Resource = { type: string, purpose?: string, keep?: string }
export type App = { name: string, owner: string, purpose?: string, components: Record<string, Component>, resources?: Record<string, Resource> }

/** The folder with app.yaml: this one or one above it. */
export function appFolder(from = process.cwd()): string | undefined {
  for (let here = from; ; here = dirname(here)) {
    if (existsSync(join(here, 'app.yaml'))) return here
    if (dirname(here) === here) return undefined
  }
}

/** Every value is text, as it was written. */
export const readApp = (text: string): App => parse(text, { schema: 'failsafe', logLevel: 'silent' })

export function fileHere(): { folder: string, file: string, text: string } {
  const folder = appFolder()
  if (!folder) throw yours('There is no app.yaml in this folder.', 'Go into the folder of your app first, or begin one: pave app create', no('not-found'))
  const file = join(folder, 'app.yaml')
  return { folder, file, text: textOf(file) }
}
function textOf(file: string): string {
  try { return readFileSync(file, 'utf8') } catch (error) { throw yours(`We can't read ${file}: ${(error as NodeJS.ErrnoException).code}.`, 'Look who may read it: ls -l app.yaml') }
}

export function appHere(): { folder: string, file: string, text: string, app: App } {
  const { folder, file, text } = fileHere()
  let app: App | undefined
  try { app = readApp(text) } catch { /* said below */ }
  if (!app || typeof app !== 'object') throw yours('We can\'t read app.yaml.', 'pave app check names the line.')
  return { folder, file, text, app }
}

/** The app that a command is about: the name that was typed, or the app of this folder. Whoever types the name of its repository, product-api-refunds, means refunds. */
export function appName(typed: string | undefined, forExample: string): string {
  // Anything else can't be in an address, and Pave would answer that it knows no such call.
  if (typed && !/^[\w/-]+$/.test(typed)) throw yours(`${plain(typed)} is not the name of an app.`, `A name has small letters, digits and hyphens. For example: ${forExample}`)
  if (typed) return ownName(typed)
  const folder = appFolder()
  const name = folder && textOf(join(folder, 'app.yaml')).match(/^name:\s*["']?([a-z0-9-]+)/m)?.[1]
  if (!name) throw yours('Which app?', `Type its name, or go into its folder. For example: ${forExample}`)
  return name
}

/** Puts one block at the end of `components` or `resources`. No other letter of the file changes. */
export function addBlock(text: string, part: 'components' | 'resources', block: string[]): string {
  // A file from Git for Windows keeps its own line ends.
  if (text.includes('\r\n')) return addBlock(text.replaceAll('\r\n', '\n'), part, block).replaceAll('\n', '\r\n')
  const lines = text.replace(/\n*$/, '\n').split('\n').slice(0, -1)
  const start = lines.findIndex(line => new RegExp(`^${part}:`).test(line))
  if (start < 0) return [...lines, `${part}:`, ...block.map(line => `  ${line}`), ''].join('\n')
  if (/^\w+:\s*[^\s#]/.test(lines[start])) throw yours(`app.yaml line ${start + 1}: ${part} stands on one line.`, `Write ${part}: on a line of its own and each part below it, then ask again.`)
  let end = lines.findIndex((line, k) => k > start && /^[^\s#]/.test(line))
  if (end < 0) end = lines.length
  // Empty lines and remarks before the next part belong to that part.
  while (end > start + 1 && /^(#.*)?\s*$/.test(lines[end - 1])) end--
  const indent = lines.slice(start + 1, end).find(line => /^\s+[^\s#]/.test(line))?.match(/^\s+/)?.[0] ?? '  '
  return [...lines.slice(0, end), ...block.map(line => indent + line), ...lines.slice(end), ''].join('\n')
}
