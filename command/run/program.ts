// How the code of an app starts on a laptop: as its image does, read from the Dockerfile.
import { spawn, spawnSync, type ChildProcess, type SpawnSyncOptionsWithStringEncoding } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
import { onLaptop } from '../ends.ts'

const windows = process.platform === 'win32'

/** The start command of the image, on this laptop: /app/main.ts is build/app/main.ts, because a COPY line says so. */
export function startCommand(dockerfile: string): string[] {
  const copies = [...dockerfile.matchAll(/^COPY\s+(\S+)\s+(\S+)\s*$/gm)].map(([, from, to]) => ({ from: from.replace(/\/$/, ''), to: to.replace(/\/$/, ''), folder: to.endsWith('/') }))
  const entry = /^ENTRYPOINT\s+(\[.*\])\s*$/m.exec(dockerfile)?.[1]
  if (!entry) throw onLaptop('The Dockerfile does not say how the app starts.', 'Its last line is ENTRYPOINT ["program", "file"]. pave app check says more.')
  const [program, ...rest] = JSON.parse(entry) as string[]
  const here = (path: string) => {
    for (const { from, to, folder } of copies) {
      if (path === to) return from
      // COPY of a folder puts what is in it below the place. COPY of a file puts the file itself there.
      if (path.startsWith(`${to}/`)) return folder && basename(from) === path.slice(to.length + 1) ? from : `${from}/${path.slice(to.length + 1)}`
    }
    return path
  }
  return [basename(program), ...rest.map(here)]
}

/** The build line of an app is written for sh. Windows has none, but Git brings one along, and npm takes the one that it is told. */
const sh = (): Record<string, string> => {
  const git = windows && spawnSync('git', ['--exec-path'], { encoding: 'utf8', windowsHide: true }).stdout?.trim()
  const bash = git && join(git, '../../../bin/bash.exe')
  return bash && existsSync(bash) ? { npm_config_script_shell: bash } : {}
}
const run = (folder: string, program: string, args: string[]) => {
  const how: SpawnSyncOptionsWithStringEncoding = { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, npm_config_update_notifier: 'false', npm_config_fund: 'false', ...sh() } }
  // npm is a script on Windows, and only a shell starts it. All the words are ours, and none has a space in it.
  return windows ? spawnSync([program, ...args].join(' '), { ...how, shell: true }) : spawnSync(program, args, how)
}

/** Makes build/ from the code, with the same command as the shared build. */
export function build(folder: string, say: (line: string) => void): void {
  const steps: [string, string, string[]][] = existsSync(join(folder, 'pom.xml'))
    ? [['Compiling', 'mvn', ['--batch-mode', '--quiet', '--no-transfer-progress', 'package', '-DskipTests']]]
    : existsSync(join(folder, 'package.json'))
      ? [...(existsSync(join(folder, 'node_modules')) || !existsSync(join(folder, 'package-lock.json')) ? [] : [['Fetching packages', 'npm', ['ci', '--no-audit']] as [string, string, string[]]]), ['Building', 'npm', ['run', 'build', '--if-present']]]
      : []
  for (const [what, program, args] of steps) {
    say(`${what}: ${program} ${args.filter(arg => !arg.startsWith('--')).join(' ')}`)
    const { error, status, stdout, stderr } = run(folder, program, args)
    if (error) throw onLaptop(`${program} is not on this laptop.`, 'pave doctor says where to get it.')
    if (status !== 0) throw onLaptop(`${program} ${args.filter(arg => !arg.startsWith('--')).join(' ')} did not work.`, `${stdout}\n${stderr}`.trim().split('\n').slice(-15).join('\n'))
  }
}

/** A laptop often has more than one Java. JAVA_HOME names the one that Maven takes too. */
export const javaHome = (program: string): string => program === 'java' && process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java') : program

export type Running = { name: string, child: ChildProcess, ended: Promise<number>, stop: () => Promise<unknown> }

/** Starts one component. Each line it prints comes out with its name before it. */
export function start(folder: string, name: string, command: string[], env: Record<string, string>, print: (line: string) => void): Running {
  const [program, ...args] = command
  // In a group of its own, so that Ctrl+C reaches only us, and it hears once that it has to stop, as in our clusters.
  const child = spawn(javaHome(program), args, { cwd: folder, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', process.stderr.isTTY ? 'inherit' : 'pipe'], windowsHide: true, detached: !windows })
  for (const pipe of [child.stdout, child.stderr]) if (pipe) createInterface({ input: pipe }).on('line', print)
  const ended = new Promise<number>(done => {
    child.on('error', () => { print(`${program} is not on this laptop. pave doctor says where to get it.`); done(127) })
    child.on('close', (code, signal) => done(code ?? (signal ? 0 : 1)))
  })
  // It gets ten seconds to finish what it began, as in our clusters.
  const stop = () => { child.kill(); return Promise.race([ended, new Promise(done => setTimeout(done, 10_000).unref()).then(() => child.kill('SIGKILL'))]) }
  return { name, child, ended, stop }
}

export const dockerfileOf = (folder: string): string => {
  const file = join(folder, 'Dockerfile')
  if (!existsSync(file)) throw onLaptop('There is no Dockerfile beside app.yaml.', 'It says how the app starts. pave app create writes one.')
  return readFileSync(file, 'utf8')
}
