// An image that somebody says they never asked for: one line in `guardrails/blocked.yaml`, and nothing starts it any more.
import { request } from './halt.ts'
import type { Pave } from './pave.ts'
import type { Handler } from './steps.ts'
import { called } from './rights.ts'

export function blockSteps(pave: Pave): Record<string, Handler> {
  return {
    block: async job => {
      const { image } = job.input, turn = await request(pave, job, {
        repository: 'guardrails', title: `Block an image of ${job.row.app ?? 'ours'}`, waits: 'Security', text: [`${called(job.row.person)} says a release with it was not theirs. It stays blocked until Security has read it.`],
        files: async main => { const text = (await main('blocked.yaml') ?? '').replace(/^\[\]\s*$/m, ''); return { 'blocked.yaml': text.includes(image) ? text : `${text.trimEnd()}${text.trim() ? '\n' : ''}- ${image} # ${job.record}\n` } },
      })
      if ('done' in turn) await job.say('pave', 'blocked', { image })
      return turn
    },
  }
}
