// The version of this file. The tag is the version, and nobody writes it into the code: the build writes in what it knows.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const written = (name: string) => { try { return readFileSync(join(import.meta.dirname, name), 'utf8').trim() } catch { return '' } }
/** The commit it was built from. The tags on GitHub say which version that is, also when the build did not know it yet. */
export const commit = written('commit.txt')
export const version = written('version.txt') || (commit ? `built from ${commit.slice(0, 7)}` : 'from the code, without a version')
