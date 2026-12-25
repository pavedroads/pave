import { equal, throws } from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { read } from '../read.ts'

const file = 'platform-deployments/apps/refunds/production.yaml'
// The example of the contract itself.
const good = readFileSync(fileURLToPath(import.meta.resolve(`@pavedroads/specs/company/${file}`)), 'utf8')
const changed = (from: string, to: string) => { if (!good.includes(from)) throw new Error(`the example has no "${from}"`); return good.replace(from, to) }

test('A tag in production', () => {
  equal(read(file, good).app, 'refunds')
  throws(() => read(file, good.replace(/^image: .*$/m, 'image: refunds:latest')), /^Error: line 6: image: name it with its digest, or somebody else can change what runs\.$/)
})

test('A word that nobody knows is refused, also inside a component or a resource', () => {
  throws(() => read(file, changed('tier: critical', 'tier: critical\nimages: {}')), /line 10: images is not a key/)
  throws(() => read(file, changed('    copies: 2', '    copies: 2\n    pause: R-1101')), /pause is not a key/)
  throws(() => read(file, changed('    keep: 5 years', '    keep: 5 years\n    public: true')), /public is not a key/)
  throws(() => read(file, changed('within: 5 minutes', 'witin: 5 minutes')), /witin is not a key/)
})

test('A line "paused" names the run record that stopped it', () => {
  for (const paused of ['true', 'none', '""']) throws(() => read(file, changed('tier: critical', `paused: ${paused}\ntier: critical`)), /paused/)
  equal(read(file, changed('tier: critical', 'paused: R-1101\ntier: critical')).paused, 'R-1101')
})

test('A file in the wrong folder is refused', () => {
  throws(() => read('platform-deployments/apps/payouts/production.yaml', good), /this file lies in the folder of payouts/)
  throws(() => read('platform-deployments/apps/refunds/staging.yaml', good), /this file is called staging/)
})
