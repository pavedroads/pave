// Makes yarn.lock: OpenRiti's own list of packages, what our package needs, and a mended version of everything that has a serious known flaw.
// `./try list` runs it in OpenRiti's template with our patch. Yarn asks npm which flaws are known, so there is no list of them to fetch or to keep.
// Whatever has no such flaw stays at the version that OpenRiti chose, apart from what the mended ones need themselves.
// At the end it names what is left. That is for Security and for no public text: see README.md.
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const semver = createRequire('/usr/local/lib/node_modules/npm/')('semver')      // npm's own, it comes with Node
// No version that is younger than a week: a bad one is mostly found by then. OpenRiti's own packages are as old as the OpenRiti that we take.
const env = { ...process.env, YARN_NPM_MINIMAL_AGE_GATE: '7d', YARN_NPM_PREAPPROVED_PACKAGES: '@openriti/*' }
const yarn = (...words) => spawnSync(`.yarn/releases/${readdirSync('.yarn/releases')[0]}`, words, { env, encoding: 'utf8', maxBuffer: 1e9 })

const list = () => readFileSync('yarn.lock', 'utf8')
const parts = () => list().trimEnd().split(/\n\n(?=["?])/)
/** An entry is one version of a package: every way in which somebody asks for it (`"semver@npm:^7.3.5, semver@npm:^7.5.3":`), then its lines. */
const read = () => parts().slice(1).map(entry => {
  const [, asks, lines] = entry.match(/^(?:\? )?"(.+)"\n?:\n([^]+)$/), [, id] = lines.match(/^  resolution: "(.+)"$/m)
  const [, name, version] = id.match(/^(@?[^@]+)@npm:([^:]+)$/) ?? []
  return { id, name, version, asks: asks.split(', '), lines }
})
const write = entries => writeFileSync('yarn.lock', [parts()[0], ...entries.filter(one => one.asks.length).map(one => `"${one.asks.join(', ')}":\n${one.lines}`)].join('\n\n') + '\n')

function install() {
  const { status, stdout, stderr } = yarn('install', '--mode=update-lockfile')
  if (status !== 0) throw new Error(`Yarn could not make the list:\n${stdout.slice(-3000)}${stderr}`)
}

/** Each serious flaw that npm knows in what stands in the list now. Yarn ends with 1 when there are any, and also when npm did not answer: that is not the same as no flaw. */
function flaws() {
  const { status, stdout, stderr } = yarn('npm', 'audit', '--all', '--recursive', '--severity=high', '--no-deprecations', '--json')
  const found = stdout.split('\n').filter(line => line.startsWith('{"value"')).map(line => JSON.parse(line)).map(({ value, children }) => ({ name: value, versions: children['Tree Versions'], range: children['Vulnerable Versions'] }))
  if (status !== (found.length ? 1 : 0)) throw new Error(`npm did not say which flaws are known:\n${stdout.slice(-3000)}${stderr}`)
  return found
}

const theirs = read(), flawed = new Set()
install()
const first = flaws()
let left = first, before
do {
  before = list()
  for (const { name, versions } of left) for (const version of versions) flawed.add(`${name}@npm:${version}`)
  // Yarn fills each gap with the newest version that those who ask allow.
  write(read().filter(one => !flawed.has(one.id)))
  install()
  // If one that OpenRiti chose fits as well, then rather that: otherwise many packages would come in a second time. And nothing gets older than it was.
  const entries = new Map([...theirs, ...read()].map(one => [one.id, { ...one, asks: [] }]))
  for (const one of read()) {
    const chosen = !one.name || theirs.some(old => old.id === one.id) ? [] : theirs.filter(old => old.name === one.name && (!flawed.has(old.id) || semver.gt(old.version, one.version)))
    for (const ask of one.asks) {
      const version = semver.maxSatisfying(chosen.map(old => old.version), ask.split('@npm:')[1])
      entries.get(version ? `${one.name}@npm:${version}` : one.id).asks.push(ask)
    }
  }
  write([...entries.values()])
  install()
  left = flaws()
} while (list() !== before)

const now = read(), names = found => [...new Set(found.map(one => one.name))].sort()
const versions = (entries, name) => [...new Set(entries.filter(one => one.name === name).map(one => one.version))].sort(semver.compare).join(', ') || 'gone'
for (const name of names(first)) if (versions(theirs, name) !== versions(now, name)) console.error(`mended  ${name}: ${versions(theirs, name)} -> ${versions(now, name)}`)
for (const name of names(left)) {
  const found = left.filter(one => one.name === name), key = name.startsWith('@') ? `"${name}"` : name
  for (const one of now.filter(one => found.some(flaw => flaw.name === one.name && flaw.versions.includes(one.version)))) {
    const by = now.filter(other => one.asks.some(ask => other.lines.includes(`\n    ${key}: "${ask.slice(name.length + 1)}"`)))
    console.error(`left    ${name} ${one.version}: flaws in ${[...new Set(found.filter(flaw => flaw.versions.includes(one.version)).map(flaw => flaw.range))].join(' and ')}. Asked for as ${one.asks.map(ask => ask.split('@npm:')[1]).join(' and ')} by ${by.map(other => `${other.name ?? other.id.split('@workspace')[0]} ${other.version ?? ''}`.trim()).join(', ')}`)
  }
}
process.stdout.write(list())
