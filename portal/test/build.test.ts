// When GitHub makes the portal, and that the image starts it the way OpenRiti's chart asks for.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { needed } from '../build.ts'

const portal = join(import.meta.dirname, '..')
const folder = mkdtempSync(join(tmpdir(), 'portal-'))
after(() => rmSync(folder, { recursive: true, force: true }))

test('The portal is always made before something is signed', () => {
  const nothing = () => false
  for (const event of ['repository_dispatch', 'workflow_dispatch', undefined]) assert.equal(needed(event, nothing), true, String(event))
  for (const event of ['pull_request', 'push']) {
    assert.equal(needed(event, nothing), false, event)
    assert.equal(needed(event, () => true), true, event)
  }
})

test('The image starts OpenRiti\'s server with the words of its chart', () => {
  cpSync(join(portal, 'start.mjs'), join(folder, 'start.mjs'))
  mkdirSync(join(folder, 'packages/backend'), { recursive: true })
  writeFileSync(join(folder, 'packages/backend/package.json'), '{"main": "main.js"}')
  writeFileSync(join(folder, 'packages/backend/main.js'), 'console.log(JSON.stringify({ words: process.argv.slice(1), at: process.cwd(), env: process.env.NODE_ENV }))')
  const { NODE_ENV, ...env } = process.env
  const said = JSON.parse(execFileSync(process.execPath, [join(folder, 'start.mjs'), 'node', 'packages/backend', '--config', 'app-config.yaml', '--config', 'app-config.ci.yaml'], { cwd: '/', env, encoding: 'utf8' }))
  assert.deepEqual(said, { words: [join(folder, 'packages/backend'), '--config', 'app-config.yaml', '--config', 'app-config.ci.yaml'], at: folder, env: 'production' })
})

test('Whatever make.Dockerfile leaves, the image copies', () => {
  const made = readFileSync(join(portal, 'make.Dockerfile'), 'utf8'), image = readFileSync(join(portal, 'Dockerfile'), 'utf8')
  for (const name of ['node_modules', 'packages', 'templates', 'catalog-entities', 'package.json', 'backstage.json', 'app-config.yaml', 'start.mjs']) assert.match(image, new RegExp(`^COPY build/${name.replace('.', '\\.')} /app/`, 'm'), name)
  assert.match(made, /AS files\n/)
  // One Node for the tools and for the image: programs in C are compiled for exactly this one.
  assert.match(made, /node:26-trixie@sha256:/)
  assert.match(image, /^FROM ghcr\.io\/pavedroads\/images\/node-26:/)
})
