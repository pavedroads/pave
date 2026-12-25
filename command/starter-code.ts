// The starter code for one more component, from platform-golden-paths, made to fit an app that exists.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { add } from '@pavedroads/golden-paths/start/make.js'
import type { App } from './app-file.ts'

/** component and resources are what it needs in app.yaml. files is what comes into the folder: path and text. */
export type Start = { component: Record<string, unknown>, resources: Record<string, Record<string, unknown>>, files: Map<string, string> }
type Type = Parameters<typeof add>[0]['type']

export function starterCode(folder: string, app: App, type: string, name: string, topic?: string): Start {
  const language = existsSync(join(folder, 'pom.xml')) ? 'java' : 'node', files = new Map<string, string>()
  const alone = { component: { type, ...(topic ? { uses: [topic] } : {}) }, resources: {}, files }
  // An app that is not made from our starter code has another way to start, so its team writes this part too.
  if (!existsSync(join(folder, 'src', 'platform'))) return alone
  let start: ReturnType<typeof add>
  try { start = add({ name: app.name, language, type: type as Type, component: name }) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return alone            // a type that has no starter code in this language
    throw error
  }

  // The starter code of a worker calls its topic `asked`. Here it gets the name of the real one.
  const words = (text: string) => topic ? text.replace(/(['"`])asked\1/g, `$1${topic}$1`) : text
  const tables = existsSync(join(folder, 'tables')) ? readdirSync(join(folder, 'tables')) : []
  const last = Math.max(0, ...tables.map(table => Number.parseInt(table) || 0))
  for (const [path, text] of start.files) {
    const table = /^tables\/\d{4}-(.+)$/.exec(path)?.[1]
    if (path === 'tables/test-data.sql') {
      const now = existsSync(join(folder, path)) ? readFileSync(join(folder, path), 'utf8') : '', more = text.split('\n').filter(line => line && !now.includes(line))
      if (more.length) files.set(path, `${now && `${now.trimEnd()}\n`}${more.join('\n')}\n`)
    } else if (table) {
      // Tables are made in the order of their numbers, and this one comes after those that are there.
      if (!tables.some(one => one.endsWith(`-${table}`))) files.set(`tables/${String(last + 1).padStart(4, '0')}-${table}`, text)
    } else if (!existsSync(join(folder, path))) files.set(path, words(text))
  }
  const uses = (start.component.uses as string[] | undefined)?.map(one => one === 'asked' && topic ? topic : one)
  const missing = Object.entries(start.resources).filter(([one]) => !app.resources?.[one] && !(one === 'asked' && topic))
  return { component: { ...start.component, ...(uses ? { uses } : {}) }, resources: Object.fromEntries(missing), files }
}

export function writeAll(folder: string, files: Map<string, string>): void {
  for (const [path, text] of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true })
    writeFileSync(join(folder, path), text)
  }
}
