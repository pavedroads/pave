import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { readCompany } from '@pavedroads/specs'
import { readApp } from '../app-file.ts'
import { compared } from '../do/check.ts'
import { platform } from './help.ts'

// The example company of specs: the same apps and teams as on our slides.
const company: Record<string, string> = readCompany(join(import.meta.dirname, '../../node_modules/@pavedroads/specs/company'))
const refunds = company['refunds/app.yaml']
const check = (text: string, main: Record<string, string> | undefined = company) => compared({ folder: '/nowhere', file: '', text, app: readApp(text) }, main)

test('A typing mistake', () => {
  const line = refunds.split('\n').findIndex(text => /openTo:/.test(text)) + 1
  const { exit, lines } = check(refunds.replace('openTo:', 'openFor:'))
  assert.equal(exit, 3)
  assert.deepEqual(lines.slice(0, 2), [`app.yaml line ${line}: openFor is not a key.`, 'Did you mean openTo?'])
  assert.equal(lines.at(-1), 'Nothing was changed.')
})

test('No rule says no', () => {
  const { exit, lines } = check(refunds)
  assert.equal(exit, 0, lines.join('\n'))
  assert.equal(lines[0], 'No rule says no. The pull request runs the same check.')
  assert.match(lines.at(-1)!, /^Nothing changes, compared with main\.$/)
})

test('What will change', () => {
  const { exit, lines } = check(refunds.replace(/REFUND_WINDOW_DAYS: \S+?([,}\s])/, 'REFUND_WINDOW_DAYS: 150$1'))
  assert.equal(exit, 0, lines.join('\n'))
  assert.match(lines.join('\n'), /What will change, compared with main:\n~ api: REFUND_WINDOW_DAYS \d+ to 150/)
})

test('Without GitHub the file alone is looked at, and the command says so', () => {
  const { exit, lines } = compared({ folder: '/nowhere', file: '', text: refunds, app: readApp(refunds) }, undefined)
  assert.equal(exit, 0, lines.join('\n'))
  assert.match(lines.at(-1)!, /^GitHub did not answer, so we looked at this file alone/)
})

test('No app.yaml in this folder', async t => {
  const { pave } = await platform(t)
  const ran = await pave('app check')
  assert.deepEqual([ran.exit, ran.err], [3, 'There is no app.yaml in this folder.\nGo into the folder of your app first, or begin one: pave app create'])
})
