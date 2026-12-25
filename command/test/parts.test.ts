import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readApp } from '../app-file.ts'
import { changes } from '../changes.ts'
import { inWords, nextInWords } from '../clock.ts'
import { checkDockerfile } from '../dockerfile.ts'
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
