// Fills portal/build/ with what the image of the portal holds. `npm run build` at the top calls it.
// That takes minutes and two thirds of a gigabyte. So for a change that does not touch this folder GitHub leaves it out:
// from a pull request or a merge nothing is signed. Before something is signed it is always made, whatever changed.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const here = import.meta.dirname
const git = (...words: string[]) => execFileSync('git', words, { cwd: here, encoding: 'utf8' })

/** `event` is GitHub's word for what started the run. On a laptop there is none. */
export function needed(event: string | undefined, changed: () => boolean): boolean {
  return (event !== 'pull_request' && event !== 'push') || changed()
}

/** Did the newest commit change this folder? GitHub brings that commit alone, so the one before it has to be fetched. */
export function touched(commit: string): boolean {
  try {
    git('fetch', '--quiet', '--depth=2', 'origin', commit)
    return git('diff', '--name-only', `${commit}^1`, commit, '--', '.').trim() !== ''
  } catch (error) {
    console.log(`Git could not compare, so the portal is made: ${(error as Error).message.split('\n')[0]}`)
    return true
  }
}

if (import.meta.main) {
  if (needed(process.env.GITHUB_EVENT_NAME, () => touched(process.env.GITHUB_SHA ?? 'HEAD'))) execFileSync(join(here, 'try'), ['files'], { stdio: 'inherit' })
  else {
    rmSync(join(here, 'build'), { recursive: true, force: true })
    mkdirSync(join(here, 'build'))
    writeFileSync(join(here, 'build', 'not-made.txt'), 'Nothing in portal/ changed, so this run did not make the portal. No image can be made from this folder.\n')
    console.log('Nothing in portal/ changed: the portal is not made in this run')
  }
}
