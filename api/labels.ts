// How big a change is stands as a label on its pull request. The next version reads it (`draft/notes.ts` in `platform-workflows`), and without one a change is a patch.
// GitHub gives a new repository ten labels of its own and none of these three, so Pave makes them.
import { Refused } from './github.ts'
import type { Pave } from './pave.ts'

const SIZES = [
  { name: 'patch', color: 'c5def5', description: 'Nothing new for whoever uses it. The same as no label' },
  { name: 'minor', color: '0e8a16', description: 'Something new, and what worked before still works' },
  { name: 'major', color: 'd93f0b', description: 'Whoever uses it has to change something. The first lines of the text say what' },
]

/** Makes those that are missing. One that is there stays as somebody made it. */
export async function sizeLabels(pave: Pave, repository: string): Promise<void> {
  const repo = pave.github.with(repository, { issues: 'write' }), there = (await repo.get('/labels?per_page=100') as { name: string }[] ?? []).map(label => label.name.toLowerCase())
  for (const label of SIZES) {
    if (there.includes(label.name)) continue
    try { await repo.post('/labels', label) } catch (error) { if (!(error instanceof Refused && error.status === 422)) throw error }      // somebody made it a moment ago
  }
}
