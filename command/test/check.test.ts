import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readCompany } from '@pavedroads/specs'
import { parse } from 'yaml'
import { compared } from '../do/check.ts'
import { platform } from './help.ts'

// The example company of `company-specs`: the same apps and teams as on our slides.
const company: Record<string, string> = readCompany(join(import.meta.dirname, '../../node_modules/@pavedroads/specs/company'))
const refunds = company['product-api-refunds/app.yaml']
const check = (text: string, main: Record<string, string> | undefined = company) => compared({ folder: '/nowhere/product-api-refunds', text }, main)

test('A typing mistake', () => {
  const line = refunds.split('\n').findIndex(text => /openTo:/.test(text)) + 1
  const { exit, lines } = check(refunds.replace('openTo:', 'openFor:'))
  assert.equal(exit, 3)
  assert.deepEqual(lines.slice(0, 2), [`app.yaml line ${line}: openFor is not a key.`, 'Did you mean openTo?'])
  assert.equal(lines.at(-1), 'Nothing was changed.')
})

type Mistake = { what: string, file: string, from: string, to: string, says?: string[] }
const mistakes: Mistake[] = parse(readFileSync(join(import.meta.dirname, '../../node_modules/@pavedroads/specs/contracts/app-file/v1/mistakes.yaml'), 'utf8'))

test('The example lines of company-specs get the same answer here as on a pull request', () => {
  assert.ok(mistakes.length >= 47)
  for (const { what, file, from, to, says = [] } of mistakes) {
    assert.ok(company[file].includes(from), what)
    const { exit, lines } = compared({ folder: `/nowhere/${file.split('/')[0]}`, text: company[file].replace(from, () => to) }, company)
    // Here the first sentence and the rest stand on lines of their own, because a person reads them.
    const said = lines.filter(line => !line.startsWith('More: ')).join(' ')
    for (const line of says) assert.ok(said.includes(`app.yaml ${line}`), `${what}\ncompany-specs: ${line}\nhere:          ${said}`)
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

test('Two lines for one app: the file is still read, and the wrong one of the two hears it', () => {
  const two = { ...company, 'company-org/repositories.yaml': company['company-org/repositories.yaml'].replace('product-api-refunds: checkout', 'product-api-refunds: checkout\napp-web-refunds: settlement') }
  assert.notEqual(two['company-org/repositories.yaml'], company['company-org/repositories.yaml'])
  assert.equal(check(refunds, two).exit, 0)
  assert.match(check(refunds.replace('openTo:', 'openFor:'), two).lines[0], /openFor is not a key/)
  assert.match(compared({ folder: '/nowhere/product-web-refunds', text: refunds }, two).lines[0], /: company-org says refunds lives in product-api-refunds, and this repository is called product-web-refunds\./)
})

test('No rule says no', () => {
  const { exit, lines } = check(refunds)
  assert.equal(exit, 0, lines.join('\n'))
  assert.equal(lines[0], 'No rule says no. The pull request asks the same of app.yaml, and reads the other files too.')
  assert.match(lines.at(-1)!, /^Nothing changes, compared with main\.$/)
})

test('The Dockerfile stands on something that is no base of ours: the bases are those of platform-images on main', t => {
  const folder = join(mkdtempSync(join(tmpdir(), 'pave-check-')), 'product-api-refunds'), on = (base: string) => {
    writeFileSync(join(folder, 'Dockerfile'), `FROM ghcr.io/pavedroads/images/${base}:2026.12.25@sha256:${'a'.repeat(64)}\nCOPY build/app /app/\nENTRYPOINT ["/nodejs/bin/node", "/app/main.js"]\n`)
    return compared({ folder, text: refunds }, company)
  }
  t.after(() => rmSync(join(folder, '..'), { recursive: true }))
  mkdirSync(folder)
  assert.equal(on('node-26').exit, 0, on('node-26').lines.join('\n'))
  assert.deepEqual([on('postgres-18').exit, on('postgres-18').lines[0]], [3, 'Dockerfile line 1: postgres-18 is not one of our bases.'])
})

test('A Dockerfile of a team of its own, below the type custom: the no comes here, and not only in the pull request', t => {
  const folder = join(mkdtempSync(join(tmpdir(), 'pave-check-')), 'product-api-refunds')
  t.after(() => rmSync(join(folder, '..'), { recursive: true }))
  mkdirSync(folder)
  writeFileSync(join(folder, 'Dockerfile'), `FROM ghcr.io/pavedroads/images/node-26:2026.12.25@sha256:${'a'.repeat(64)}\nRUN apt-get install -y clamav\nENTRYPOINT ["/nodejs/bin/node", "/app/main.js"]\n`)
  const { exit, lines } = compared({ folder, text: refunds.replace(/type: api/, 'type: custom') }, company), said = lines.join('\n')
  assert.equal(exit, 3, said)
  assert.match(said, /Dockerfile line 2: RUN has no place here\./)
  assert.match(said, /The type custom, with a Dockerfile of your own, is not built yet\./)
})

test('What will change', () => {
  const { exit, lines } = check(refunds.replace(/REFUND_WINDOW_DAYS: \S+?([,}\s])/, 'REFUND_WINDOW_DAYS: 150$1'))
  assert.equal(exit, 0, lines.join('\n'))
  assert.match(lines.join('\n'), /What will change, compared with main:\n~ api: REFUND_WINDOW_DAYS \d+ to 150/)
})

test('refunds gets its new repository name: the check compares with what main has of refunds, under whichever of the two names it lies there', () => {
  const { 'product-api-refunds/app.yaml': file, 'company-org/repositories.yaml': lines, ...others } = company, bigger = file.replace(/production: \{size: medium\}/, 'production: {size: large}')
  const line = { before: 'refunds: checkout', after: 'product-api-refunds: {team: checkout, was: refunds}' }, moments: Record<string, Record<string, string>> = {
    'before': { 'refunds/app.yaml': file, 'company-org/repositories.yaml': lines.replace('product-api-refunds: checkout', line.before) },
    'company-org says it, and GitHub not yet': { 'refunds/app.yaml': file, 'company-org/repositories.yaml': lines.replace('product-api-refunds: checkout', line.after) },
    'after': { 'product-api-refunds/app.yaml': file, 'company-org/repositories.yaml': lines.replace('product-api-refunds: checkout', line.after) },
  }
  for (const [when, files] of Object.entries(moments)) {
    assert.ok(files['company-org/repositories.yaml'].includes('refunds: '), when)
    assert.deepEqual(check(file, { ...others, ...files }).lines.slice(1), ['Nothing changes, compared with main.'], when)
    const { exit, lines: said } = check(bigger, { ...others, ...files })
    assert.equal(exit, 0, `${when}: ${said.join('\n')}`)
    assert.match(said.join('\n'), /What will change, compared with main:[\s\S]*About £9 a month more/, when)
  }
})

test('Leila asks for a bigger database', () => {
  const { exit, lines } = check(refunds.replace(/production: \{size: medium\}/, 'production: {size: large}'))
  assert.equal(exit, 0, lines.join('\n'))
  assert.match(lines.at(-1)!, /^About £9 a month more, once it runs in production\.$/)
})

test('Without GitHub the file alone is looked at, and the command says so', () => {
  const { exit, lines } = compared({ folder: '/nowhere/product-api-refunds', text: refunds }, undefined)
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
