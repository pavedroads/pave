// The page of images: what we may use, who stands on it, and what was turned down.
import assert from 'node:assert/strict'
import test from 'node:test'
import { cellOf, cellText, readApp } from '../cell.ts'
import { appFile, world } from './world.ts'

const card = (name: string, purpose: string, use: string, ends: string, more = '') => `apiVersion: pavedroads.dev/v1\nkind: Image\nname: ${name}\nowner: platform\npurpose: ${purpose}\nuse: ${use}\nimage: somewhere/${name}@sha256:${'c'.repeat(64)}\nsigner: somebody\n${more}ends: ${ends}\n`
const LIST = '# The images we may use\n\n| Name | What for |\n|---|---|\n| [`java-25`](java-25.yaml) | Runs a program |\n\n## Turned down, and why\n\nAs we saw it.\n\n| Image | Why not | Take instead | We look again |\n|---|---|---|---|\n| Python, from Google (`gcr.io/python3`) | Old open flaws | A component of type `custom`. **It is not built yet** | March 2027 |\n| Python, from [Red Hat](https://example.com) | Our scanner can\'t read it | The same | |\n\n## Something else\n\n| No | line | of | this |\n|---|---|---|---|\n| a | b | c | d |\n'
const docker = (base: string) => ({ Dockerfile: `FROM ghcr.io/pavedroads/images/${base}:2026.12.25@sha256:${'d'.repeat(64)}\nCOPY . /app\n` })

test('The page of images names each app and team on java-25, who looks after it and until when, and what was turned down', async t => {
  const w = await world(t), file = appFile('payments', 'checkout', 'resources:\n  db: {type: database, purpose: What was paid}\n')
  w.github.addRepo('platform-images', { 'java-25.yaml': card('java-25', 'Runs a program written in Java 25', 'base', '2027-09', '# The month is a guess, because its maker names none.\n'), 'node-26.yaml': card('node-26', 'Runs a program written for Node 26', 'base', '2029-04'), 'postgres-18.yaml': card('postgres-18', 'The database behind the word database', 'as-is', '2027-06'), 'package.json': '{}', 'other.yaml': 'kind: Something\n', 'LIST.md': LIST })
  w.github.commit('platform-golden-paths', { 'types/database-1.6.2.yaml': 'imageName: store.pavedroads.internal/pavedroads/images/postgres-18:18.7@sha256:ab\n' })
  w.github.addRepo('product-api-payments', docker('java-25')); w.github.addRepo('product-api-payouts', docker('java-25')); w.github.addRepo('security-scanning-results', {})
  const image = `ghcr.io/pavedroads/payments@sha256:${'a'.repeat(64)}`, cell = cellOf({ app: readApp(file), environment: 'staging', version: 'v1.0.0', image, record: 'R-1', versions: { api: '3.1.0', database: '1.6.2' } })
  w.github.commit('platform-deployments', { 'apps/payments/staging.yaml': cellText(cell) })
  const finding = { kind: 'flaw', what: null, id: 'CVE-2026-9538', package: 'openssl', serious: true, attacked: false, fix: null, lastDay: '2027-01-08', holds: [], images: { [`images/java-25@${'c'.repeat(12)}`]: { version: null, holds: false, exception: null } } }
  w.github.issue('security-scanning-results', { title: 'A flaw', labels: ['finding'], by: 'pavedroads-porthos[bot]', body: `<!-- for programs -->\n\`\`\`json\n${JSON.stringify(finding)}\n\`\`\`` })
  const program = await w.start(), get = async (who: string) => { const { status, body } = await w.call(program, who, 'GET', '/v1/images'); assert.equal(status, 200, JSON.stringify(body)); return body }

  const { images, turnedDown, wish } = await get('leila-haddad')
  assert.deepEqual(images.map((one: any) => [one.name, one.use, one.owner, one.ends, one.guess, one.on]), [
    ['java-25', 'base', 'platform', '2027-09', true, [{ app: 'payments', team: 'checkout' }, { app: 'payouts', team: 'settlement' }]],
    ['node-26', 'base', 'platform', '2029-04', undefined, []],
    ['postgres-18', 'as-is', 'platform', '2027-06', undefined, [{ app: 'payments', team: 'checkout' }]],
  ])
  assert.deepEqual(turnedDown, [
    { name: 'Python, from Google (gcr.io/python3)', why: 'Old open flaws', instead: 'A component of type custom. It is not built yet', lookAgain: 'March 2027' },
    { name: 'Python, from Red Hat', why: "Our scanner can't read it", instead: 'A component of type custom. It is not built yet' },
  ])
  assert.equal(wish, 'https://github.com/pavedroads/platform-images/issues/new/choose')
  assert.deepEqual(images[0].found, { no: 'What Porthos found in java-25 is for Platform and Security' })
  for (const who of ['tom-fischer', 'amara-nwosu']) assert.deepEqual((await get(who)).images[0].found, { list: [{ what: 'CVE-2026-9538 in openssl, a serious flaw', lastDay: '2027-01-08' }] }, who)
})
