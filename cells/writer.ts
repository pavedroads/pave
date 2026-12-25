// Writes an object when it is new or different. After four minutes it writes it once more, so a change by hand is gone within five.
import type { Thing } from './cells.ts'
import { mark } from './names.ts'

const AGAIN = 4 * 60_000

export function writer(write: (thing: Thing) => Promise<unknown>, clock: () => number = Date.now) {
  const last = new Map<string, { mark: string; at: number }>()
  return {
    async put(thing: Thing): Promise<void> {
      const key = `${thing.kind}/${thing.metadata.name}`, now = mark(thing), before = last.get(key)
      if (before?.mark === now && clock() - before.at < AGAIN) return
      await write(thing)
      last.set(key, { mark: now, at: clock() })
    },
    /** What was taken away has to be written again when it comes back. */
    forget(...parts: string[]): void {
      for (const key of last.keys()) if (parts.some(part => key.includes(part))) last.delete(key)
    }
  }
}
