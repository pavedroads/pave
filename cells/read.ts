// Reads a cell file. What may stand in it says the contract in `company-specs`, with the same sentences as on a pull request.
import { checkFile } from '@pavedroads/specs/check'
import { parse } from 'yaml'
import type { Cell } from './cells.ts'

/** A file that we don't understand completely is refused as a whole. */
export function read(file: string, text: string): Cell {
  const { ok, problems } = checkFile(file, text)
  if (!ok) throw new Error(problems.map(({ line, message }) => `line ${line}: ${message}`).join(' '))
  return parse(text) as Cell
}
