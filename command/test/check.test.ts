import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { readCompany } from '@pavedroads/specs'
import { parse } from 'yaml'
import { compared } from '../do/check.ts'
import { platform } from './help.ts'

// The example company of specs: the same apps and teams as on our slides.
const company: Record<string, string> = readCompany(join(import.meta.dirname, '../../node_modules/@pavedroads/specs/company'))
const refunds = company['refunds/app.yaml']
const check = (text: string, main: Record<string, string> | undefined = company) => compared({ folder: '/nowhere/refunds', text }, main)

test('A typing mistake', () => {
  const line = refunds.split('\n').findIndex(text => /openTo:/.test(text)) + 1
  const { exit, lines } = check(refunds.replace('openTo:', 'openFor:'))
  assert.equal(exit, 3)
  assert.deepEqual(lines.slice(0, 2), [`app.yaml line ${line}: openFor is not a key.`, 'Did you mean openTo?'])
  assert.equal(lines.at(-1), 'Nothing was changed.')
})

type Mistake = { what: string, file: string, from: string, to: string, says?: string[] }
const mistakes: Mistake[] = parse(readFileSync(join(import.meta.dirname, '../../node_modules/@pavedroads/specs/contracts/app-file/v1/mistakes.yaml'), 'utf8'))

test('The example lines of specs get the same answer here as on a pull request', () => {
  assert.ok(mistakes.length >= 47)
  for (const { what, file, from, to, says = [] } of mistakes) {
    assert.ok(company[file].includes(from), what)
    const { exit, lines } = compared({ folder: `/nowhere/${file.split('/')[0]}`, text: company[file].replace(from, () => to) }, company)
    // Here the first sentence and the rest stand on lines of their own, because a person reads them.
    const said = lines.filter(line => !line.startsWith('More: ')).join(' ')
    for (const line of says) assert.ok(said.includes(`app.yaml ${line}`), `${what}\nspecs:   ${line}\nhere:    ${said}`)
    assert.equal(exit, says.length ? 3 : 0, `${what}: ${said}`)
  }
})

test('A file that nobody can read', async t => {
  const { pave, write } = await platform(t)
  write('app.yaml', 'name: refunds\n  owner: checkout\n')
  const ran = await pave('app check')
  assert.equal(ran.exit, 3)
  assert.match(ran.out, /^app\.yaml line \d+: /)
})

test('No rule says no', () => {
  const { exit, lines } = check(refunds)
  assert.equal(exit, 0, lines.join('\n'))
  assert.equal(lines[0], 'No rule says no. The pull request asks the same of app.yaml, and reads the other files too.')
  assert.match(lines.at(-1)!, /^Nothing changes, compared with main\.$/)
})

test('What will change', () => {
  const { exit, lines } = check(refunds.replace(/REFUND_WINDOW_DAYS: \S+?([,}\s])/, 'REFUND_WINDOW_DAYS: 150$1'))
  assert.equal(exit, 0, lines.join('\n'))
  assert.match(lines.join('\n'), /What will change, compared with main:\n~ api: REFUND_WINDOW_DAYS \d+ to 150/)
})

test('Leila asks for a bigger database', () => {
  const { exit, lines } = check(refunds.replace(/production: \{size: medium\}/, 'production: {size: large}'))
  assert.equal(exit, 0, lines.join('\n'))
  assert.match(lines.at(-1)!, /^About £9 a month more, once it runs in production\.$/)
})

test('Without GitHub the file alone is looked at, and the command says so', () => {
  const { exit, lines } = compared({ folder: '/nowhere/refunds', text: refunds }, undefined)
  assert.equal(exit, 0, lines.join('\n'))
  assert.match(lines.at(-1)!, /^GitHub did not answer, so we looked at this file alone/)
})

test('The command compares with main as GitHub says it is now, and in a test it asks nobody else', async t => {
  const { pave, write } = await platform(t)
  write('app.yaml', refunds)
  assert.match((await pave('app check')).out, /^No rule says no\./)
  assert.ok(!(await pave('app check')).out.includes('GitHub did not answer'), 'every address of GitHub leads to the stand-in here')
})

test('No app.yaml in this folder', async t => {
  const { pave } = await platform(t)
  const ran = await pave('app check')
  assert.deepEqual([ran.exit, ran.err], [3, 'There is no app.yaml in this folder.\nGo into the folder of your app first, or begin one: pave app create'])
})
