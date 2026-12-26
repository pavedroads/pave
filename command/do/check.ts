// pave app check: the same check as on the pull request, and what the change would do.
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { checkFile, checkRepository, companyOnMain, kindOfPlace, Unreadable } from '@pavedroads/specs'
import { listOf, ownName } from '../../api/apps.ts'
import { pageAt } from '../address.ts'
import { fileHere, readApp, type App } from '../app-file.ts'
import { changes } from '../changes.ts'
import type { Input, Output } from '../commands.ts'
import { costLine } from '../cost.ts'
import { checkDockerfile } from '../dockerfile.ts'
import { dim, green, plain, red, yellow } from '../say.ts'

type Remark = { file: string, line: number, message: string, about?: string, page?: string }

export const check = async (_input: Input): Promise<Output> => compared(fileHere(), await onMain())

type Checked = Output & { body: { ok: boolean, problems: Remark[], notes: Remark[], changes: string[], cost?: string, comparedWithMain: boolean } }
export function compared({ folder, text }: { folder: string, text: string }, main: Record<string, string> | undefined): Checked {
  let app = {} as App
  try { app = readApp(text) ?? app } catch { /* the check below names the line */ }
  // Its repository has another name than the app, and `company-org` knows it. In the minute when it changes, main can still have the file under the name of before.
  const name = typeof app.name === 'string' ? app.name : ownName(basename(folder)), repository = (listOf(main?.['company-org/repositories.yaml'] ?? '').get(name)?.repository ?? name) || basename(folder), own = `${repository}/app.yaml`
  const { ok, problems, notes } = main ? checkRepository(main, repository, { [own]: text }) : checkFile(own, text)
  const mine = (list: Remark[]) => list.filter(remark => remark.file === own).map(remark => ({ ...remark, file: 'app.yaml' }))
  const wrong: Remark[] = [...problems.map(p => ({ ...p, file: p.file === own ? 'app.yaml' : p.file })), ...theDockerfile(folder, Object.values(app.components ?? {}).some(c => c?.type === 'custom'), main)].map(remark => ({ ...remark, message: plain(remark.message) }))
  const there = Object.entries(main ?? {}).find(([file]) => { const place = kindOfPlace(file); return place?.kind === 'App' && place.name === name })?.[1], before = there ? readApp(there) : undefined, will = wrong.length ? [] : changes(before, app).map(plain), cost = wrong.length || !main ? [] : costLine(before, app)
  return {
    body: { ok: ok && !wrong.length, problems: wrong, notes: mine(notes), changes: will, cost: cost[0], comparedWithMain: !!main },
    lines: [
      ...wrong.flatMap(p => [red(`${p.file} line ${p.line}: ${firstSentence(p.message)[0]}`), ...firstSentence(p.message)[1], ...(p.about ? [p.about] : []), ...(p.page ? [dim(`More: ${pageAt(p.page)}`)] : [])]),
      ...(wrong.length ? ['Nothing was changed.'] : [`${green('No rule says no.')} The pull request asks the same of app.yaml, and reads the other files too.`]),
      ...mine(notes).map(note => `${yellow('note')} app.yaml line ${note.line}: ${note.message}`),
      ...(will.length ? ['', before ? 'What will change, compared with main:' : 'What this app will have:', ...will, ...cost] : main && !wrong.length ? ['Nothing changes, compared with main.'] : []),
      ...(main ? [] : ['', yellow('GitHub did not answer, so we looked at this file alone, and not at the apps and teams it names.')]),
    ],
    exit: wrong.length ? 3 : 0,
  }
}

/** "openFor is not a key." and then what to do, each on a line of its own. */
function firstSentence(message: string): [string, string[]] {
  const [, first, rest] = /^(.+?[.?!])\s+(\S.*)$/s.exec(message) ?? [undefined, message, '']
  return [first, rest ? [rest] : []]
}

/** The files of everybody else, as they stand on main. Without GitHub we still look at this file. */
async function onMain(): Promise<Record<string, string> | undefined> {
  // PAVE_GITHUB names another place for the tests, and then these files come from there too.
  const ask: typeof fetch = (address, more) => fetch(String(address).replace(/^https:\/\/(github|codeload\.github|raw\.githubusercontent)\.com\/pavedroads(?=\/)/, process.env.PAVE_GITHUB || '$&'), more)
  try { return await companyOnMain(ask) } catch (error) {
    if (error instanceof Unreadable) return undefined
    throw error
  }
}

function theDockerfile(folder: string, custom: boolean, main: Record<string, string> | undefined): Remark[] {
  const file = join(folder, 'Dockerfile')
  if (!existsSync(file)) return []
  const bases = Object.entries(main ?? {}).filter(([path, text]) => /^platform-images\/[^/]+\.yaml$/.test(path) && /^use:\s*base\s*$/m.test(text)).map(([path]) => path.slice(path.indexOf('/') + 1, -5))
  return checkDockerfile(readFileSync(file, 'utf8'), bases).map(({ line, message, hint }) => ({ file: 'Dockerfile', line, message: [message, hint, custom && 'The type custom, with a Dockerfile of your own, is not built yet.'].filter(Boolean).join(' '), page: 'https://pavedroads.dev/rules/sec-10/' }))
}
