// Starts the real command, as a person does, against the stand-in. Nothing here touches the keys, folders or browser of whoever runs the tests.
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { TestContext } from 'node:test'
import { StandIn } from './stand-in.ts'

/** `page` is what stands behind "More:" at the end of a no. `err` is the rest. */
export type Ran = { exit: number, out: string, err: string, page?: string }
// PAVE_FILE=dist/pave-linux-x64 runs the same tests with the one file that people install.
const [program, first] = process.env.PAVE_FILE ? [resolve(process.env.PAVE_FILE), []] : [process.execPath, [join(import.meta.dirname, '..', 'main.ts')]]

/** `script` makes a real terminal. */
export const terminal = process.platform === 'linux' && spawnSync('script', ['--version']).status === 0

/** A folder, a platform and a command of one test. */
export async function platform(t: TestContext) {
  const it = await new StandIn().listen(), folder = realpathSync(mkdtempSync(join(tmpdir(), 'pave-test-')))
  t.after(() => { it.stop(); rmSync(folder, { recursive: true, force: true }) })
  it.repositories = join(folder, '.github')
  // A browser that signs in by itself: it opens the address and follows it back. Not every system knows the names below .localhost, so it asks this computer and only says the name.
  const bin = join(folder, '.bin')
  mkdirSync(bin)
  for (const name of ['xdg-open', 'open']) writeFileSync(join(bin, name), `#!/bin/sh\necho "$1" >> "${join(folder, '.opened')}"\nexec "${process.execPath}" -e 'const u=new URL(process.argv[1]);if(u.pathname.endsWith("/auth"))require("http").get({host:"127.0.0.1",port:u.port,path:u.pathname+u.search,headers:{host:u.host}},r=>fetch(r.headers.location))' "$1"\n`, { mode: 0o755 })      // Linux calls it by the first name, a Mac by the second
  const env: Record<string, string> = {
    PATH: `${bin}:${process.env.PATH}`, HOME: folder, PAVE_HOME: join(folder, '.pave'), PAVE_ADDRESS: it.address, PAVE_LOOK_EVERY: '0', DISPLAY: ':99', NO_COLOR: '1', LANG: 'C.UTF-8',
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', PAVE_LETTERS: join(folder, '.letters'),
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.file://${folder}/.github/.insteadOf`, GIT_CONFIG_VALUE_0: `${it.gitHubAt}/`, PAVE_GITHUB: it.gitHubAt,
  }
  type More = { more?: Record<string, string | undefined>, input?: string, cwd?: string }
  const begin = (typed: string, { more = {}, cwd = folder }: More = {}) => {
    const words = [...typed.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2])
    return spawn(program, [...first, ...words], { cwd, env: { ...env, ...more } as NodeJS.ProcessEnv, stdio: ['pipe', 'pipe', 'pipe'] })
  }
  const pave = (typed: string, more: More = {}): Promise<Ran> => new Promise((done, failed) => {
    const child = begin(typed, more)
    let out = '', err = ''
    child.stdout.on('data', part => { out += part })
    child.stderr.on('data', part => { err += part })
    child.on('close', code => {
      const [, said, page] = /^([\s\S]*?)\n?More: (\S+)$/.exec(err.trimEnd()) ?? [undefined, err.trimEnd()]
      if (said && code && code !== 10 && !page?.startsWith('https://')) failed(new Error(`Every no names a page, and this one does not: pave ${typed}\n${err}`))
      done({ exit: code ?? 1, out: out.trimEnd(), err: said, page })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(more.input)
  })
  /** For a command that goes on until somebody stops it: starts it, and waits for a word of it. */
  const until = async (typed: string, word: RegExp, more: More = {}) => {
    const child = begin(typed, more)
    let out = ''
    const ended = new Promise<number>(done => child.on('close', code => done(code ?? 1)))
    t.after(() => { child.kill('SIGKILL') })
    await new Promise<void>((done, failed) => {
      for (const pipe of [child.stdout, child.stderr]) pipe.on('data', part => { out += part; if (word.test(out)) done() })
      void ended.then(() => failed(new Error(`it ended before: ${out}`)))
    })
    return { said: () => out, stop: async () => { child.kill('SIGINT'); return ended }, kill: async () => { child.kill('SIGKILL'); await once(child, 'exit') } }
  }
  /** At a terminal: after each word on the screen somebody types the next thing, or pastes it in several pieces. `behind` runs in the same shell afterwards. */
  const atTerminal = (typed: string, answers: [RegExp, ...string[]][], { behind = '', more = {} }: { behind?: string, more?: Record<string, string> } = {}) => new Promise<{ exit: number, screen: string }>((done, failed) => {
    const quoted = [program, ...first].map(word => `'${word}'`).join(' ')
    const child = spawn('script', ['-qefc', `trap : INT; ${quoted} ${typed}; ended=$?; ${behind || ':'}; exit $ended`, '/dev/null'], { cwd: folder, env: { ...env, TERM: 'xterm', ...more } as NodeJS.ProcessEnv })
    let screen = '', from = 0
    child.stdout.on('data', async part => {
      screen += part
      const found = answers[0]?.[0].exec(screen.slice(from))
      if (!found) return
      const [, ...pieces] = answers.shift()!
      from = screen.length
      for (const piece of pieces) { child.stdin.write(piece); await new Promise(next => setTimeout(next, 5)) }
    })
    child.stdin.on('error', () => {})
    child.on('error', failed).on('close', code => done({ exit: code ?? 1, screen: screen.replace(/\r/g, '') }))
  })
  return { it, folder, env, pave, until, atTerminal, write: (path: string, text: string) => { mkdirSync(join(folder, path, '..'), { recursive: true }); writeFileSync(join(folder, path), text) } }
}
