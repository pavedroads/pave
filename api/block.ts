// An image that somebody says they never asked for: one line in `security-guardrails/blocked.yaml`, and nothing starts it any more.
import { request } from './halt.ts'
import type { Pave } from './pave.ts'
import type { Handler } from './steps.ts'
import { called } from './rights.ts'

export function blockSteps(pave: Pave): Record<string, Handler> {
  return {
    block: async job => {
      const { image, gone, hurry, people } = job.input, turn = await request(pave, job, {
        repository: 'security-guardrails', title: `${gone ? 'Take the block from' : 'Block'} an image of ${job.row.app ?? 'ours'}`, waits: 'Security', text: [hurry ? `Decided on the approval page${!gone ? ', in a hurry' : people > 1 ? ', by two people' : ''}. Who and why stands in the run record.` : `${called(job.row.person)} says a release with it was not theirs. It stays blocked until Security has read it.`],
        files: async main => { if (gone) return { 'blocked.yaml': (await main('blocked.yaml') ?? '').split('\n').filter(line => !line.includes(image)).join('\n') }; const text = (await main('blocked.yaml') ?? '').replace(/^\[\]\s*$/m, ''); return { 'blocked.yaml': text.includes(image) ? text : `${text.trimEnd()}${text.trim() ? '\n' : ''}- ${image} # ${job.record}\n` } },
      })
      if ('done' in turn && gone) job.say('pave', 'unblocked', { image })
      else if ('done' in turn) job.say('pave', 'blocked', { image })
      return turn
    },
  }
}
