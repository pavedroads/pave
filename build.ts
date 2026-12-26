// `npm run build`: puts what the image holds into build/, and the files of a version into release/.
// The Dockerfile only copies. So everything that is fetched or left out stands here, and can be read and tried without Docker.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'

const root = import.meta.dirname, build = join(root, 'build'), release = join(root, 'release')
// GitHub's own command. It checks the signed proofs of an image, also without the internet (api/proofs.ts).
const GH = { version: '2.108.0', sha256: '09e70fd99387e52be0194131aafbac111d3404970ccc0a936f77654bba5f691e' }
const SYSTEMS = ['linux-x64', 'linux-arm64', 'macos-arm64', 'macos-x64', 'windows-x64']      // whoever has a Mac signs the file there, with one line of docs/install.md

const fresh = (folder: string) => { rmSync(folder, { recursive: true, force: true }); mkdirSync(folder, { recursive: true }) }
const noTests = (from: string) => !from.split(sep).includes('test')

fresh(build)
for (const name of ['main.ts', 'package.json', 'api', 'cells', 'releases', 'tables']) cpSync(join(root, name), join(build, name), { recursive: true, filter: noTests })

// Only the packages that run. The lock file marks the others.
const { packages } = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as { packages: Record<string, { dev?: boolean }> }
for (const [path, { dev }] of Object.entries(packages)) if (path && !dev) cpSync(join(root, path), join(build, path), { recursive: true })

const name = `gh_${GH.version}_linux_amd64`, kept = join(root, 'node_modules', '.cache', `${name}.tar.gz`)
if (!existsSync(kept)) {
  const answer = await fetch(`https://github.com/cli/cli/releases/download/v${GH.version}/${name}.tar.gz`)
  if (!answer.ok) throw new Error(`gh could not be fetched: GitHub answered ${answer.status}`)
  mkdirSync(dirname(kept), { recursive: true })
  writeFileSync(kept, Buffer.from(await answer.arrayBuffer()))
}
if (createHash('sha256').update(readFileSync(kept)).digest('hex') !== GH.sha256) { rmSync(kept); throw new Error(`gh ${GH.version} is not the file that we know. Nothing was built`) }
mkdirSync(join(build, 'gh'))
execFileSync('tar', ['-xzf', kept, '--no-same-owner', '-C', join(build, 'gh'), '--strip-components=2', `${name}/bin/gh`])
execFileSync('tar', ['-xzf', kept, '--no-same-owner', '-C', join(build, 'gh'), '--strip-components=1', `${name}/LICENSE`])

// The command `pave`, one file for each system. `images` alone is for whoever only wants to try the programs of the cluster.
if (process.argv[2] !== 'images') {
  fresh(release)
  execFileSync(process.execPath, [join(root, 'command', 'build.ts'), ...SYSTEMS], { stdio: 'inherit' })
  for (const file of [...SYSTEMS.map(system => `pave-${system}${system.startsWith('windows') ? '.exe' : '.gz'}`), 'pave-licences.txt']) cpSync(join(root, 'dist', file), join(release, file))
}
