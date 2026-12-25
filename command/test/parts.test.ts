import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addBlock, readApp } from '../app-file.ts'
import { changes } from '../changes.ts'
import { inWords, nextInWords } from '../clock.ts'
import { checkDockerfile } from '../dockerfile.ts'
import { addressesIn } from '../do/decide.ts'
import { dayToCome } from '../questions.ts'
import { startCommand } from '../run/program.ts'

const digest = `sha256:${'a'.repeat(64)}`

test('The clock of a job, in words', () => {
  const thursday = Temporal.ZonedDateTime.from('2026-12-24T10:00[Europe/London]')
  for (const [cron, words] of [['30 2 * * 1-5', '02:30, Monday to Friday, London time'], ['0 6 * * *', '06:00, every day, London time']])
    assert.equal(inWords(cron), words)
  assert.equal(nextInWords('30 2 * * 1-5', thursday), 'tomorrow')
})

test('A Dockerfile has three kinds of lines', () => {
  const good = `FROM ghcr.io/pavedroads/images/node-26:2026.12.25@${digest}\nCOPY build/app /app/\nENTRYPOINT ["/nodejs/bin/node", "/app/main.ts"]\n`
  assert.deepEqual(checkDockerfile(good, ['node-26', 'java-25']), [])
  const [wrong] = checkDockerfile('FROM node:26\nCOPY build/app /app/\nENTRYPOINT ["/nodejs/bin/node", "/app/main.ts"]\n', ['node-26', 'java-25'])
  assert.deepEqual([wrong.line, wrong.message], [1, 'node:26 is not one of our bases.'])
  assert.match(wrong.hint!, /^Use node-26\./)
  assert.deepEqual(checkDockerfile(good.replace('COPY build/app /app/', 'RUN npm install\nCOPY build/app /app/'), []).map(w => [w.line, w.message]), [[2, 'RUN has no place here.']])
  assert.match(checkDockerfile('FROM eclipse-temurin:25\nCOPY build/app /app/\nENTRYPOINT ["java"]', ['node-26', 'java-25'])[0].hint!, /^Use java-25\./)
})

test('Git for Windows ends lines with two letters, and a right file stays right', () => {
  const good = `FROM ghcr.io/pavedroads/images/node-26:2026.12.25@${digest}\nCOPY build/app /app/\nENTRYPOINT ["/nodejs/bin/node", "/app/main.ts"]\n`.replaceAll('\n', '\r\n')
  assert.deepEqual(checkDockerfile(good, ['node-26', 'java-25']), [])
  assert.deepEqual(startCommand(good), ['node', 'build/app/main.ts'])
  assert.deepEqual(checkDockerfile(good.replace('COPY', 'RUN x\r\nCOPY'), []).map(w => w.line), [2])
  const app = 'name: refunds\r\ncomponents:\r\n  api:\r\n    type: api\r\n', more = addBlock(app, 'components', ['sender:', '  type: worker'])
  assert.equal(more, `${app}  sender:\r\n    type: worker\r\n`)
})

test('A day that somebody types is in the calendar, and still to come', () => {
  assert.equal(dayToCome('2099-01-04'), '2099-01-04')
  for (const wrong of ['2027-13-45', '2027-02-30', 'tomorrow', '04.01.2027']) assert.throws(() => dayToCome(wrong), { message: `${wrong} is not a day.` })
  for (const over of ['2020-01-01', Temporal.Now.plainDateISO('Europe/London').toString()]) assert.throws(() => dayToCome(over), ({ message }) => message.startsWith(`${over} is not a day to come. Today is `))
})

test('Where we reach a new partner, for each place', () => {
  assert.deepEqual(addressesIn('staging=test.bank.example, production=https://api.bank.example/ production=api2.bank.example'), { staging: ['test.bank.example'], production: ['api.bank.example', 'api2.bank.example'] })
  for (const wrong of ['test.bank.example', 'live=api.bank.example', 'staging=', 'staging=bank']) assert.throws(() => addressesIn(wrong), { message: `${wrong} is not a place with an address.` })
})

test('The start command of the image, on a laptop', () => {
  const file = (copy: string, entry: string) => `FROM x\n${copy}\nENTRYPOINT ${entry}\n`
  assert.deepEqual(startCommand(file('COPY build/app /app/', '["/nodejs/bin/node", "/app/main.ts"]')), ['node', 'build/app/main.ts'])
  assert.deepEqual(startCommand(file('COPY build/app.jar /app/', '["/usr/bin/java", "-jar", "/app/app.jar"]')), ['java', '-jar', 'build/app.jar'])
  assert.deepEqual(startCommand(file('COPY build/app.jar /app/app.jar', '["/usr/bin/java", "-jar", "/app/app.jar"]')), ['java', '-jar', 'build/app.jar'])
})

test('What a change means, in words', () => {
  const before = readApp('name: refunds\nowner: checkout\ncomponents:\n  api:\n    type: api\n    calls: [payments]\n    settings: {REFUND_WINDOW_DAYS: 90}\n    environments: {production: {copies: 2}}\nresources:\n  db: {type: database, keep: 5 years}\n')
  const after = readApp('name: refunds\nowner: checkout\ncomponents:\n  api:\n    type: api\n    calls: [payments, ledger]\n    settings: {REFUND_WINDOW_DAYS: 120}\n    environments: {production: {copies: 3}}\n  sender: {type: worker, uses: [db]}\n')
  assert.deepEqual(changes(before, after), ['~ api: REFUND_WINDOW_DAYS 90 to 120', '~ api in production: copies 2 to 3', '~ api: calls ledger', '+ sender, a worker', '- db, with everything in it'])
  assert.deepEqual(changes(before, before), [])
})
