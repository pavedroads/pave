// The version of this file. The build writes it in: the tag is the version, and nobody writes it into the code.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

let written: string | undefined
try { written = readFileSync(join(import.meta.dirname, 'version.txt'), 'utf8').trim() } catch { /* run from the code, not from the one file */ }
export const version = written || 'from the code, without a version'
