// Where the command keeps your passes: in the key store of your system, or else in a file that only you can read.
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const { env, platform } = process
/** The folder of the command. PAVE_HOME names another one, and then nothing goes to the key store of the system. */
export const home = () => env.PAVE_HOME || (platform === 'win32'
  ? join(env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'pave')
  : join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'pave'))

const run = (program: string, args: string[], input?: string) => {
  // Somebody may have to unlock the key store first, so it gets a minute.
  const { status, stdout } = spawnSync(program, args, { input, encoding: 'utf8', timeout: 60_000, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  return status === 0 ? stdout : undefined
}

// The value goes in through standard input. On a command line everybody on this computer could read it.
type Store = { read: (name: string) => string | undefined, write: (name: string, value: string) => boolean, forget: (name: string) => void }
const macOS: Store = {
  read: name => run('security', ['find-generic-password', '-s', 'pave', '-a', name, '-w']),
  write: (name, value) => run('security', ['-i'], `add-generic-password -U -s pave -a ${name} -w ${value}\n`) !== undefined,
  forget: name => { run('security', ['delete-generic-password', '-s', 'pave', '-a', name]) },
}
const linux: Store = {
  read: name => run('secret-tool', ['lookup', 'service', 'pave', 'name', name]),
  write: (name, value) => run('secret-tool', ['store', '--label', `pave: ${name}`, 'service', 'pave', 'name', name], value) !== undefined,
  forget: name => { run('secret-tool', ['clear', 'service', 'pave', 'name', name]) },
}
const files: Store = {
  read: name => { try { return readFileSync(join(home(), name), 'utf8') } catch { return undefined } },
  write: (name, value) => { writeAlone(join(home(), name), value); return true },
  forget: name => rmSync(join(home(), name), { force: true }),
}

/** Writes a file that only you can read, all of it or nothing. */
export function writeAlone(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  if (platform !== 'win32') chmodSync(dirname(path), 0o700)
  const half = `${path}.${process.pid}`
  writeFileSync(half, text, { mode: 0o600 })
  renameSync(half, path)
}

const system = (): Store | undefined => env.PAVE_HOME ? undefined
  : platform === 'darwin' ? macOS
  : platform === 'linux' && env.DBUS_SESSION_BUS_ADDRESS ? linux
  : undefined

// Base64, because the key stores want one plain word.
const wrap = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64')
const unwrap = (text: string | undefined) => { try { return text ? JSON.parse(Buffer.from(text.trim(), 'base64').toString()) : undefined } catch { return undefined } }

export const read = (name: string): any => unwrap(files.read(name)) ?? unwrap(system()?.read(name))
export function write(name: string, value: unknown): void {
  const text = wrap(value)
  // What the key store gives back is what it really kept.
  const store = system()
  if (store?.write(name, text) && store.read(name)?.trim() === text) return files.forget(name)
  files.write(name, text)
}
export function forget(name: string): void {
  files.forget(name)
  system()?.forget(name)
}
