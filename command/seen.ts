// Names of apps, agents and asks that this computer saw last, for the Tab key. Nothing else uses them, and they are no secret.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { home, writeAlone } from './kept.ts'

type Kind = 'apps' | 'agents' | 'records'
const file = () => join(home(), 'seen.json')
const all = (): Partial<Record<Kind, string[]>> => { try { return JSON.parse(readFileSync(file(), 'utf8')) } catch { return {} } }

export const seen = (kind: Kind): string[] => all()[kind] ?? []
export function remember(kind: Kind, names: string[]): void {
  // A full disk or a folder that is closed to us only costs the Tab key its names.
  try { writeAlone(file(), JSON.stringify({ ...all(), [kind]: names })) } catch { /* see above */ }
}
