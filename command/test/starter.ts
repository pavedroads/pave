// The starter code of platform-golden-paths as Pave takes it for a new app, at the commit of package.json. The package itself has lost its .npmrc and .gitignore.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const commit = JSON.parse(readFileSync(join(import.meta.dirname, '../../package.json'), 'utf8')).devDependencies['@pavedroads/golden-paths'].split('#')[1]
export type Make = (answers: Record<string, string>) => Iterable<[string, string]>

/** Fetched once and kept. PAVE_STARTER names another make.js, to try a change of platform-golden-paths. */
export async function starter(): Promise<Make | undefined> {
  const kept = join(import.meta.dirname, '../../node_modules/.cache'), folder = join(kept, `golden-paths-${commit}`)
  if (!process.env.PAVE_STARTER && !existsSync(folder)) {
    const packed = await fetch(`https://codeload.github.com/pavedroads/platform-golden-paths/tar.gz/${commit}`).then(async answer => answer.ok ? Buffer.from(await answer.arrayBuffer()) : undefined, () => undefined)
    if (!packed) return undefined
    mkdirSync(kept, { recursive: true })
    const work = mkdtempSync(join(kept, 'new-'))
    if (spawnSync('tar', ['-xz', '-C', work, '--strip-components=1'], { input: packed }).status === 0) renameSync(work, folder)
    else return void rmSync(work, { recursive: true, force: true })
  }
  return (await import(process.env.PAVE_STARTER || join(folder, 'start/make.js'))).make
}
