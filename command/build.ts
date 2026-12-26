// Makes the command `pave` one file for each system: Node itself, with our code and its few packages inside. Nothing is installed with it.
//   node command/build.ts [--version v1.0.0] [linux-x64 macos-arm64 …]     without a system: the one of this computer
// It runs on Linux, macOS and Windows. A file for a Mac that was not made on a Mac has no signature yet: the line in docs/install.md adds one.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'

const here = import.meta.dirname, root = join(here, '..'), dist = join(root, 'dist')
const systems: Record<string, string> = { 'linux-x64': 'linux-x64', 'linux-arm64': 'linux-arm64', 'macos-x64': 'darwin-x64', 'macos-arm64': 'darwin-arm64', 'windows-x64': 'win-x64', 'windows-arm64': 'win-arm64' }
const mine = Object.keys(systems).find(name => systems[name] === `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`)

const words = process.argv.slice(2), at = words.indexOf('--version'), told = at < 0 ? undefined : words.splice(at, 2)[1]
const wanted = words.length ? words : [mine ?? '']
for (const name of wanted) if (!systems[name]) throw new Error(`${name || 'This computer'} is none of ${Object.keys(systems).join(', ')}`)
/** Pave starts the build of a version and says which one. By hand nobody knows it yet, and then the commit leads to it. */
const version = told ?? (process.env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).client_payload?.version : undefined) ?? ''
if (version && !/^v\d+\.\d+\.\d+$/.test(version)) throw new Error('--version looks like v1.0.0')
const commit = process.env.GITHUB_SHA ?? execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()

/** The packages that the command needs, with theirs: from package-lock.json, so the same on every computer. */
function packages(): string[] {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages, found = new Set<string>(), open = ['@pavedroads/specs', 'yaml']
  for (let name = open.pop(); name; name = open.pop()) if (!found.has(name)) { found.add(name); open.push(...Object.keys(lock[`node_modules/${name}`].dependencies ?? {})) }
  return [...found].sort()
}

const files = (folder: string) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))
/** Path inside the file -> path on this computer. */
function parts(work: string): Record<string, string> {
  const inside = (path: string) => path.slice(root.length + 1).replaceAll('\\', '/')
  const code = files(here).filter(path => !/[\\/]test[\\/]|build\.ts$/.test(path) && /\.(ts|pub)$/.test(path))
  const start = join(root, 'node_modules', '@pavedroads', 'golden-paths')
  // What pave app add writes, how Pave counts a price, and what an app and its repository are called.
  const more = [...files(join(start, 'start')).filter(path => /[\\/]start[\\/](make\.js$|\w+[\\/]types[\\/])/.test(path)), join(start, 'package.json'), join(start, 'LICENSE'), ...['apps.ts', 'cell.ts', 'costs.ts', 'prices.yaml'].map(name => join(root, 'api', name))]
  const theirs = packages().flatMap(name => files(join(root, 'node_modules', name))).filter(path => /\.(c|m)?js$|\.json$|\.yaml$|LICEN[CS]E/i.test(path) && !/[\\/](test|company|browser|openspec|\.github)[\\/]/.test(path))
  writeFileSync(join(work, 'version.txt'), version)
  writeFileSync(join(work, 'commit.txt'), commit)
  writeFileSync(join(work, 'LICENSE'), readFileSync(join(root, 'LICENSE')))
  return { ...Object.fromEntries([...code, ...theirs, ...more].map(path => [inside(path), path])), 'command/version.txt': join(work, 'version.txt'), 'command/commit.txt': join(work, 'commit.txt'), LICENSE: join(work, 'LICENSE') }
}

/** Node for another system, from nodejs.org, checked against the list of its makers. It stays in node_modules/.cache for the next time. */
async function nodeFor(system: string): Promise<string> {
  if (system === mine) return process.execPath
  const windows = system.startsWith('windows'), name = `node-${process.version}-${systems[system]}`, kept = join(root, 'node_modules', '.cache', name, windows ? 'node.exe' : 'node')
  if (existsSync(kept)) return kept
  const from = `https://nodejs.org/dist/${process.version}`, path = windows ? `${systems[system]}/node.exe` : `${name}.tar.gz`
  const get = async (address: string) => { const answer = await fetch(address); if (!answer.ok) throw new Error(`${address} answered ${answer.status}`); return Buffer.from(await answer.arrayBuffer()) }
  const [list, packed] = await Promise.all([get(`${from}/SHASUMS256.txt`), get(`${from}/${path}`)])
  if (!list.toString().split('\n').includes(`${createHash('sha256').update(packed).digest('hex')}  ${path}`)) throw new Error(`${path} is not the file that its makers name`)
  mkdirSync(dirname(kept), { recursive: true })
  if (windows) writeFileSync(kept, packed)
  else execFileSync('tar', ['-xz', '-C', dirname(kept), '--strip-components=2', `${name}/bin/node`], { input: packed })
  return kept
}

/** Node and our packages belong to others, and each of them asks that its licence goes along. So all of them stand in one file beside ours. */
async function licences(): Promise<string> {
  const beside = join(dirname(process.execPath), '..', 'LICENSE')
  const node = existsSync(beside) ? readFileSync(beside, 'utf8') : await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`).then(answer => answer.ok ? answer.text() : '')
  if (!node.startsWith('Node.js is licensed')) throw new Error(`The licence of Node ${process.version} was not found`)
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages
  const of = (folder: string) => {
    const file = readdirSync(folder).find(name => /^licen[cs]e(\.\w+)?$/i.test(name))
    if (!file) throw new Error(`${folder} has no licence`)
    return readFileSync(join(folder, file), 'utf8')
  }
  const inside = packages().map(name => [name.startsWith('@pavedroads/') ? name : `${name} ${lock[`node_modules/${name}`].version}`, of(join(root, 'node_modules', name))])
  const all = [['pave', of(root)], ['@pavedroads/golden-paths', of(join(root, 'node_modules', '@pavedroads', 'golden-paths'))], ...inside, [`Node.js ${process.version}`, node]]
  return `pave is one file with all of this inside. The licence of each stands below its name.\n${all.map(([name, text]) => `\n${'='.repeat(80)}\n${name}\n${'='.repeat(80)}\n\n${text!.trim()}\n`).join('')}`
}

const work = mkdtempSync(join(tmpdir(), 'pave-build-'))
try {
  mkdirSync(dist, { recursive: true })
  writeFileSync(join(work, 'main.mjs'), "await import('./command/main.ts')\n")
  const assets = parts(work)
  writeFileSync(join(dist, 'pave-licences.txt'), await licences())
  for (const system of wanted) {
    const file = join(dist, `pave-${system}${system.startsWith('windows') ? '.exe' : ''}`)
    writeFileSync(join(work, 'sea.json'), JSON.stringify({ main: join(work, 'main.mjs'), mainFormat: 'module', executable: await nodeFor(system), output: file, disableExperimentalSEAWarning: true, useVfs: true, execArgvExtension: 'none', assets }))
    execFileSync(process.execPath, ['--build-sea', join(work, 'sea.json')], { stdio: ['ignore', 'ignore', 'inherit'] })
    chmodSync(file, 0o755)
    if (system.startsWith('macos') && process.platform === 'darwin') execFileSync('codesign', ['--force', '--sign', '-', file])
    // Packed it is a third of the size. Everybody has gunzip, and Windows unpacks nothing by itself, so it gets the file as it is.
    if (!system.startsWith('windows')) writeFileSync(`${file}.gz`, gzipSync(readFileSync(file), { level: 9 }))
    console.log(`${file.slice(root.length + 1)}  ${Math.round(readFileSync(file).length / 1e6)} MB`)
  }
} finally { rmSync(work, { recursive: true, force: true }) }
