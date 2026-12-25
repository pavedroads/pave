// pave doctor: is this laptop ready? It only looks, and says what to do about each thing that is not well.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { addressOf, github, isHere } from '../address.ts'
import { appFolder, readApp, type App } from '../app-file.ts'
import type { Output } from '../commands.ts'
import { send, Silent } from '../http.ts'
import { javaHome } from '../run/program.ts'
import { bold, clock, columns, green, red, yellow } from '../say.ts'
import { signedIn } from '../sign-in.ts'
import { commit, version } from '../version.ts'

/** well: good. soon: it works, but do something soon. ill: something will not work. */
type Finding = { what: string, how: 'well' | 'soon' | 'ill', says: string, do?: string, ours?: true }

export async function doctor(): Promise<Output> {
  const { found, refs } = await thePlatform()
  const findings = [theCommand(refs), theSignIn(), ...theTools(), ...found]
  const mark = { well: green('ok  '), soon: yellow('soon'), ill: red('no  ') }
  const ill = findings.filter(f => f.how === 'ill'), yours = ill.filter(f => !f.ours)
  return {
    body: { ready: !ill.length, findings },
    lines: [
      ...columns(findings.map(f => [mark[f.how], f.what, f.says])),
      ...findings.filter(f => f.do).flatMap(f => ['', `${bold(f.what)}: ${f.do}`]),
      '', !ill.length ? 'This laptop is ready.' : !yours.length ? 'Your side is well. The rest is not you.' : `${yours.length === 1 ? 'One thing' : `${yours.length} things`} to do on your side.`,
    ],
    exit: yours.length ? 3 : ill.length ? 9 : 0,
  }
}

/** Every version that has a tag, the newest first, with its commit. `refs` is what GitHub tells every git. */
export function versionsIn(refs: string): { version: string, commit: string }[] {
  const found = new Map<string, string>()
  // A tag can stand there twice. The second time, with ^{} behind it, it names the commit itself.
  for (const [, commit, version] of refs.matchAll(/([0-9a-f]{40}) refs\/tags\/(v\d+\.\d+\.\d+)(?:\^\{\})?(?=\s|$)/g)) found.set(version, commit)
  return [...found].map(([version, commit]) => ({ version, commit })).sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))
}

function theCommand(refs = ''): Finding {
  const what = 'pave', all = versionsIn(refs), behind = all.findIndex(one => one.version === version || one.commit === commit)
  if (behind < 1) return { what, how: 'well', says: all[behind]?.version ?? version }
  const from = 'https://github.com/pavedroads/platform-pave/releases/latest/download/pave-', here = `${process.platform}-${process.arch}`
  const how = process.platform === 'linux' ? `curl -fsSL ${from}${here}.gz | gunzip > pave && chmod +x pave && mv pave ${process.execPath}`
    : process.platform === 'win32' ? `Invoke-WebRequest ${from}windows-x64.exe -OutFile pave.exe` : 'https://github.com/pavedroads/platform-pave/blob/main/docs/install.md'
  return { what, how: 'soon', says: `${all[behind].version} is ${behind === 1 ? 'one version' : `${behind} versions`} old`, do: `Take ${all[0].version}:\n  ${how}` }
}

function theSignIn(): Finding {
  const me = signedIn(), what = 'sign-in'
  if (!me || me.until < Date.now()) return { what, how: 'ill', says: me ? 'it has ended' : 'you are not signed in', do: 'Type: pave login' }
  return { what, how: 'well', says: `${me.name}, until ${clock(me.until)}` }
}

/** The first version number that a program says about itself. */
function versionOf(program: string, ...args: string[]): string | undefined {
  const { error, status, stdout, stderr } = spawnSync(program, args, { encoding: 'utf8', timeout: 10_000, windowsHide: true })
  return error || status !== 0 ? undefined : /\d+(\.\d+)*/.exec(stdout + stderr)?.[0] ?? '?'
}

function tool(what: string, wanted: number | undefined, found: string | undefined, get: string, why: string): Finding {
  const good = found && (!wanted || Number.parseInt(found) >= wanted)
  if (good) return { what, how: 'well', says: found }
  return { what, how: 'ill', says: `${found ? `${found}, and ${why} needs ${wanted}` : `not found, and ${why} needs it`}`, do: get }
}

function theTools(): Finding[] {
  const found = [tool('git', undefined, versionOf('git', '--version'), 'https://git-scm.com/downloads', 'every repository')]
  const folder = appFolder()
  if (!folder) return found
  const has = (file: string) => existsSync(join(folder, file)), text = (file: string) => readFileSync(join(folder, file), 'utf8')
  if (has('package.json')) {
    let wants: { engines?: { node?: string } } | null = null
    try { wants = JSON.parse(text('package.json')) } catch (error) { found.push({ what: 'package.json', how: 'ill', says: `is not JSON: ${(error as Error).message}`, do: `Mend it in ${join(folder, 'package.json')}. npm can't read it either.` }) }
    const wanted = Number(/\d+/.exec(String(wants?.engines?.node ?? '26'))?.[0] ?? 26)
    found.push(tool('Node', wanted, versionOf('node', '--version'), 'https://nodejs.org/en/download', 'this app'))
  }
  if (has('pom.xml')) {
    const wanted = Number(/<(?:maven\.compiler\.release|java\.version)>(\d+)</.exec(text('pom.xml'))?.[1] ?? 25)
    found.push(tool('Java', wanted, versionOf(javaHome('java'), '--version'), 'https://adoptium.net', 'this app'), tool('Maven', 3, versionOf('mvn', '--version'), 'https://maven.apache.org/download.cgi', 'this app'))
  }
  let app: App | undefined
  try { app = readApp(text('app.yaml')) } catch { /* pave app check names the line */ }
  if (Object.keys(app?.resources ?? {}).length) found.push(tool('Docker', undefined, versionOf('docker', 'version', '--format', '{{.Server.Version}}'), 'Start it, or get it: https://docs.docker.com/get-started/get-docker/', 'pave app run'))
  return found
}

async function answers(what: string, address: string): Promise<{ finding: Finding, body?: any, text?: string, closed?: boolean }> {
  try {
    const { status, body, text } = await send(address, { wait: 8_000 })
    return status === 200 ? { finding: { what, how: 'well', says: 'answers' }, body, text } : { finding: { what, how: 'ill', says: `answers with ${status}`, do: `${what} does not answer. It is not you.`, ours: true } }
  } catch (error) {
    return { finding: { what, how: 'ill', says: 'does not answer', do: `${what} does not answer. It is not you.`, ours: true }, closed: error instanceof Silent && error.closed }
  }
}

async function thePlatform(): Promise<{ found: Finding[], refs?: string }> {
  const [signIn, pave, git] = await Promise.all([
    answers('Sign-in', `${addressOf('login')}/realms/pavedroads/.well-known/openid-configuration`), answers('Pave', `${addressOf('api')}/v1/heartbeat`), answers('GitHub', `${github}/platform-pave/info/refs?service=git-upload-pack`),
  ])
  if (pave.closed && isHere) {
    const port = new URL(addressOf('api')).port
    return { refs: git.text, found: [{
      what: 'the way', how: 'ill', says: `nothing answers at ${addressOf('api')}`,
      do: `The platform is reached through SSH. Open the way in another terminal, and leave it open:\n  ssh -N -L ${port}:127.0.0.1:${port} <the machine of the platform>\nWhich machine, and may you? Your team lead knows.`,
    }, git.finding] }
  }
  return { refs: git.text, found: [signIn.finding, pave.finding, ...heartbeat(pave.body), git.finding] }
}

/** Each part of Pave says when it last did its work. Older than five minutes means that it stands still. */
function heartbeat(beats: Record<string, string> | undefined): Finding[] {
  const known: Record<string, string> = { releases: 'Clusters', github: "Pave's way to GitHub", steps: "Pave's steps", database: "Pave's records" }
  return Object.entries(known).flatMap(([part, what]): Finding[] => {
    const last = beats?.[part]
    if (!last || Date.now() - Date.parse(last) < 300_000) return last && part === 'releases' ? [{ what, how: 'well', says: 'answer' }] : []
    return [{ what, how: 'ill', says: `silent since ${clock(last)}`, do: `Silent since ${clock(last)}. It is not you. What runs goes on running.`, ours: true }]
  })
}
