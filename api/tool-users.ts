// Who hears of a new version of a tool. Dependabot tells everybody who names a version in their own files. Three places need more than that, and Pave opens a pull request there:
// the list of builds that count, in `security-guardrails`, the types that an app gets with a build, in `platform-archetypes`, and the digests of our own programs, in `platform-clusters`. Each has its own record and its own yes.
// The approval machine is not among them. It holds the only key that production trusts, so it never takes its own program from Pave (decision 149).
import { bring, type Change } from './changes.ts'
import type { Pave } from './pave.ts'
import { called } from './rights.ts'
import type { Handler } from './steps.ts'

export type Thing = { name: string; digest: string }
type Use = { repository: string; says: string }
/** What the step `take-version` needs to write its pull request. */
export type NewVersion = { tool: string; version: string; repository: string; images: Thing[]; because: string }

const LIST = 'build-versions.yaml', TYPES = 'versions.yaml', STORE = '\\b(?:ghcr\\.io|store\\.pavedroads\\.internal)/pavedroads/', DIGEST = 'sha256:[0-9a-f]{64}'
/** Every place in `platform-clusters` where an image of ours stands with its digest: programs/, sign-in/ and rules/. A tag before the digest says nothing, so it goes. */
const named = (name: string): RegExp => new RegExp(`(${STORE}${name})(?::[\\w.-]+)?@${DIGEST}`, 'g')
/** The portal comes with OpenRiti's chart, and that one wants the address in one line and the digest in the next. It also wants a word before the @: there stands the version. */
const inTwoLines = (name: string): RegExp => new RegExp(`(\\brepository: *${STORE}${name} *\\n *tag: *)[\\w.-]+@${DIGEST}`, 'g')
export const withImages = (text: string, images: Thing[], version: string): string => images.reduce((all, { name, digest }) => all.replace(named(name), `$1@${digest}`).replace(inTwoLines(name), `$1${version}@${digest}`), text)

/** One line for each shared file. A version stands there once, and none is taken away: what it signed may still run. */
export const withBuild = (text: string, version: string): string =>
  text.replace(/^(app|tool|repository): \[(.*)\]$/gm, (line, name: string, had: string) => (had.split(',').map(one => one.trim()).includes(version) ? line : `${name}: [${had.trim() ? `${had.trim()}, ` : ''}${version}]`))

/** An app gets its types by the version of the shared build that it names, and stops at its first image when that one has no line. So the new version begins with the types of the newest line. */
export const withTypes = (text: string, version: string): string => {
  const lines = [...text.matchAll(/^(v\d+\.\d+\.\d+): (\{.*\})$/gm)], last = lines.at(-1)
  return !last || lines.some(line => line[1] === version) ? text : text.replace(last[0], () => `${last[0]}\n${version}: ${last[2]}`)
}

/** What the page of the yes says about it, and where a pull request follows. */
export async function usersOf(pave: Pave, tool: string, version: string, images: Thing[]): Promise<Use[]> {
  if (tool === 'platform-workflows') return [{ repository: 'security-guardrails', says: `Apps and tools may build with ${version} once Security adds it to ${LIST} in security-guardrails. Pave opens that pull request` }, { repository: 'platform-archetypes', says: `Apps that take ${version} keep their types. Pave opens a pull request in platform-archetypes with that line` }]
  const { files } = await pave.ours.main('platform-clusters').catch(error => { if (error.status === 404 || error.status === 422) return { files: new Map<string, string>() }; throw error })
  const run = images.filter(({ name }) => [...files].some(([path, text]) => /\.(ya?ml|json)$/.test(path) && (named(name).test(text) || inTwoLines(name).test(text))))
  return run.length > 0 ? [{ repository: 'platform-clusters', says: `Our clusters run ${run.map(one => one.name).join(', ')}. Pave opens a pull request in platform-clusters with the new digest` }] : []
}
/** The words for everybody else. */
export const others = (tool: string): string => (tool === 'security-guardrails' ? 'The approval machine does not take it by itself. A person brings it in at its own console' : `Everybody who names a version of ${tool} gets a pull request from Dependabot`)

function changeOf(pave: Pave, person: string, { tool, version, repository, images, because }: NewVersion): Change {
  const text = [`${tool} ${version} is out. ${called(person)} asked for it, and its yes stands in ${because}.`], waits = 'the check of pave-approval'
  if (repository === 'security-guardrails') return {
    repository, title: `Let ${tool} ${version} count`, waits, text: [...text, 'From this merge on, what this version of the shared build signs or checks is ours. Please compare its commit with main first.'],
    files: async main => ({ [LIST]: withBuild(await main(LIST) ?? '', version) }),
  }
  if (repository === 'platform-archetypes') return {
    repository, title: `Give apps their types with ${tool} ${version}`, waits, text: [...text, 'An app that takes this version of the shared build stops at its first image when it has no line here. The line holds the types of the version before. When yours are newer, change it in this pull request.'],
    files: async main => ({ [TYPES]: withTypes(await main(TYPES) ?? '', version) }),
  }
  return {
    repository, title: `Take ${tool} ${version}`, waits, text: [...text, ...images.map(({ name, digest }) => `- ${name}: ${digest}`), ...(images.some(({ name }) => name === 'look') ? ['The approval machine names the image `look` too: `lookTool` in `approval/settings.json` of `security-guardrails`. Pave never touches that machine. Until a person has brought the same digest there, every look into an app is refused.'] : [])],
    files: async main => {
      const { files } = await pave.ours.main(repository), found: Record<string, string> = {}
      for (const [path, old] of files) {
        if (!/\.(ya?ml|json)$/.test(path) || withImages(old, images, version) === old) continue
        const now = await main(path)
        if (now !== undefined) found[path] = withImages(now, images, version)
      }
      return found
    },
  }
}

export const userSteps = (pave: Pave): Record<string, Handler> => ({
  'take-version': async job => {
    const turn = await bring(pave.github, job, changeOf(pave, job.row.person, job.input))
    if ('done' in turn) job.say('pave', 'merged', turn.done)
    return turn
  },
})
