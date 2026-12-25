// The programs of an app that this command has started. They are written down, so that they can be ended also when the command itself was killed.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { home, writeAlone } from '../kept.ts'

type Program = { pid: number, born: string, by: number, byBorn: string }
const windows = process.platform === 'win32'
const folder = (app: string) => join(home(), 'run', app)

/** When a program began. The system gives a number again later, so the number alone could be somebody else's program. */
const born = (pid: number): string => (windows
  ? spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).StartTime.Ticks`], { encoding: 'utf8', windowsHide: true })
  : spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } })).stdout?.trim() ?? ''
const lives = (pid: number, since: string) => !!since && born(pid) === since

let me = ''
/** Writes down that this program belongs to this run. What comes back takes the line out again. */
export function writeDown(app: string, component: string, pid: number): () => void {
  const file = join(folder(app), `${component}.pid`)
  writeAlone(file, JSON.stringify({ pid, born: born(pid), by: process.pid, byBorn: me ||= born(process.pid) } satisfies Program))
  return () => rmSync(file, { force: true })
}

/** Ends the programs of this app that still run. `all`: also those of a run that is alive in another terminal. How many were there? */
export async function endPrograms(app: string, { all }: { all: boolean }): Promise<number> {
  let names: string[] = []
  try { names = readdirSync(folder(app)).filter(name => name.endsWith('.pid')) } catch { /* it never ran here */ }
  let ended = 0
  for (const name of names) {
    const file = join(folder(app), name)
    let it: Program
    try { it = JSON.parse(readFileSync(file, 'utf8')) } catch { continue }
    if (!all && lives(it.by, it.byBorn)) continue
    if (lives(it.pid, it.born)) {
      ended++
      process.kill(it.pid)
      // Ten seconds to finish what it began, as in our clusters.
      for (let tries = 0; tries < 40 && lives(it.pid, it.born); tries++) await new Promise(done => setTimeout(done, 250))
      if (lives(it.pid, it.born)) process.kill(it.pid, 'SIGKILL')
    }
    rmSync(file, { force: true })
  }
  return ended
}
