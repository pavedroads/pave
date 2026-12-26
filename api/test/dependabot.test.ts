import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import { cellOf, cellText, readApp } from '../cell.ts'
import { COPY, Copies, copyFor, same } from '../dependabot.ts'
import { VERSIONS, appFile } from './company.ts'
import { world, type World } from './world.ts'

const OURS = `# What Dependabot looks at, and when. This is the only place that says it.
#
# A version of somebody else's waits seven days.
version: 2
updates:
  - package-ecosystem: docker          # our own base images, so nothing to wait for
    directory: /
    schedule: {interval: daily}
    cooldown: {default-days: 0}
  - package-ecosystem: npm             # web packages
    directory: /
    schedule: {interval: weekly}
    cooldown: {default-days: 7}
    groups: {small: {update-types: [minor, patch]}}
  - package-ecosystem: github-actions  # our pipeline
    directory: /
    schedule: {interval: weekly}
    cooldown: {default-days: 7, exclude: ["pavedroads/*"]}
  - package-ecosystem: github-actions  # and the actions that we make ourselves
    directories: [/, /image/make]
    schedule: {interval: weekly}
    cooldown: {default-days: 7}
`
const JAVA = `  - package-ecosystem: maven           # Java packages
    directory: /
    schedule: {interval: weekly}
    cooldown: {default-days: 7}
`
const DIGEST = (digit: string) => `sha256:${digit.repeat(64)}`
const kinds = (text: string | undefined) => text && parse(text).updates.map((block: any) => block['package-ecosystem'])
const CI = { '.github/workflows/ci.yml': 'jobs: {}\n' }

/** refunds in Java and payments in Node run in production, and nothing of them waits. */
async function scene(t: TestContext) {
  const w = await world(t), { pave, news } = w.pave(), java = { ...CI, 'app.yaml': appFile(), 'pom.xml': '<project/>', Dockerfile: `FROM ghcr.io/pavedroads/images/java-25:2026.12.20@${DIGEST('a')}\n` }, node = { ...CI, 'app.yaml': appFile('payments'), 'package.json': '{}', Dockerfile: `FROM ghcr.io/pavedroads/images/node-26:2026.12.20@${DIGEST('b')}\n` }
  w.github.commit('company-org', { ...CI, 'settings/dependabot.yml': OURS, 'repositories.yaml': 'company-org: platform\nplatform-deployments: platform\nproduct-api-payments: checkout\nproduct-api-refunds: checkout\nproduct-api-old-app: {team: checkout, retired: 2026-11-01}\n' })
  w.github.addRepo('product-api-refunds', java); w.github.addRepo('product-api-payments', node); w.github.commit('platform-deployments', CI)
  for (const app of ['refunds', 'payments']) for (const environment of ['staging', 'production']) w.github.commit('platform-deployments', { [`apps/${app}/${environment}.yaml`]: cellText(cellOf({ app: readApp(appFile(app)), environment, version: 'v1.0.0', image: DIGEST('1'), record: 'R-900', versions: parse(VERSIONS)['v1.3.0'] })) })
  const requests = (repository: string) => w.github.repo(repository).pulls.filter(pull => pull.head.startsWith('pave/')).map(pull => `${pull.title}${pull.merged ? '' : pull.state === 'open' ? ', open' : ', closed'}`), copies = new Copies(pave), asks = async () => (await pave.records.sql`select 1 from records where ask = 'dependabot'`).length
  return {
    w, pave, news, requests, asks, look: () => copies.look(),
    /** Looks until nothing new comes, and everything that follows from it. pave-approval lets each copy in without a person. */
    round: async () => {
      for (let had = -1; had !== await asks();) {
        had = await asks(); await copies.look()
        await w.until('nothing is open', async () => (await pave.records.sql`select 1 from records where state = 'open' and ask = 'dependabot'`).length === 0, async () => { w.approve(); await pave.steps.look() })
      }
    },
  }
}
const TITLE = 'Say where Dependabot looks for new versions'

test('A change for all: a new block for Java packages is merged in company-org, and each repository with Java packages gets one request from Pave, which goes in without another yes', async t => {
  const { w, requests, round, look, asks } = await scene(t)
  await look()
  assert.equal(await asks(), 1, 'one look asks for one copy, so the other checks get through')
  await round()
  assert.deepEqual(['product-api-refunds', 'product-api-payments', 'company-org', 'platform-deployments'].map(name => kinds(w.github.file(name, COPY))), [['docker', 'github-actions'], ['docker', 'npm', 'github-actions'], ['github-actions'], ['github-actions']])
  assert.match(w.github.file('product-api-payments', COPY)!, /^# A copy of the blocks in company-org\/settings\/dependabot\.yml that fit this repository\. Pave makes it, so change it there\.\n+version: 2\nupdates:\n  - package-ecosystem: docker +# our own base images/)
  await round()
  assert.deepEqual(['product-api-refunds', 'product-api-payments', 'company-org', 'platform-deployments'].map(name => requests(name).length), [1, 1, 1, 1], 'nothing differs, so nobody is asked')

  w.github.commit('company-org', { 'settings/dependabot.yml': OURS + JAVA })
  await round()
  assert.deepEqual([requests('product-api-refunds'), requests('product-api-payments'), requests('company-org')], [[TITLE, TITLE], [TITLE], [TITLE]])
  assert.deepEqual(parse(w.github.file('product-api-refunds', COPY)!).updates.at(-1), parse(OURS + JAVA).updates.at(-1))
})

test('Somebody changes a copy: Pave puts it right. Somebody closes the request: that is an answer, and Pave does not ask the same again', async t => {
  const { w, look, pave, requests, round } = await scene(t)
  await round()
  w.github.commit('product-api-payments', { [COPY]: w.github.file('product-api-payments', COPY)!.replace('interval: daily', 'interval: monthly') })
  await round()
  assert.equal(parse(w.github.file('product-api-payments', COPY)!).updates[0].schedule.interval, 'daily')
  w.github.commit('product-api-payments', { [COPY]: w.github.file('product-api-payments', COPY)!.replace('interval: daily', 'interval: monthly') })
  await round()
  assert.deepEqual([requests('product-api-payments').length, parse(w.github.file('product-api-payments', COPY)!).updates[0].schedule.interval], [3, 'daily'], 'the same change a second time is put right a second time')

  w.github.commit('product-api-payments', { [COPY]: 'version: 2\nupdates: []\n' })
  await look()
  await w.until('the request', () => requests('product-api-payments').at(-1) === `${TITLE}, open`, () => pave.steps.look())
  w.github.repo('product-api-payments').pulls.at(-1)!.state = 'closed'
  await round(); await round()
  assert.deepEqual([requests('product-api-payments').length, requests('product-api-payments').at(-1)], [4, `${TITLE}, closed`])
})

test('A version of refunds waits in staging: its copy comes later, because a merge there would begin the 30 minutes anew', async t => {
  const { w, look, requests, round } = await scene(t), staging = w.github.file('platform-deployments', 'apps/refunds/staging.yaml')!
  w.github.commit('platform-deployments', { 'apps/refunds/staging.yaml': staging.replace(DIGEST('1'), DIGEST('2')) })
  await round()
  assert.deepEqual([requests('product-api-refunds'), requests('product-api-payments')], [[], [TITLE]])
  w.github.commit('platform-deployments', { 'apps/refunds/production.yaml': w.github.file('platform-deployments', 'apps/refunds/production.yaml')!.replace(DIGEST('1'), DIGEST('2')) })
  await look(); await round()
  assert.deepEqual(requests('product-api-refunds'), [TITLE])
})

test('Somebody adds the block for images to platform-deployments: Dependabot never touches what runs, and Pave takes it out', async t => {
  const { w, round } = await scene(t)
  w.github.commit('platform-deployments', { 'Dockerfile': 'FROM scratch\n', [COPY]: OURS })
  await round()
  assert.deepEqual(kinds(w.github.file('platform-deployments', COPY)), ['github-actions'])
})

test('Each repository gets the blocks that find something there', () => {
  const paths = (...more: string[]) => ['README.md', '.github/workflows/ci.yml', ...more]
  assert.deepEqual(kinds(copyFor(OURS, 'platform-images', paths('node-26.yaml', 'package.json'))), ['docker', 'npm', 'github-actions'], 'each card names an image')
  assert.deepEqual(kinds(copyFor(OURS, 'security-guardrails', paths('rules.yaml', 'approval/package.json'))), ['github-actions'], 'a yaml file elsewhere is no card, and a block for / does not read a folder')
  const wide = parse(copyFor(OURS, 'platform-workflows', paths('image/make/action.yml'))!).updates
  assert.deepEqual(wide.map((block: any) => block.directories), [['/', '/image/make']], 'the block that reads more')
  assert.equal(copyFor(OURS, 'company-handbook', ['README.md']), undefined)
  assert.ok(same(OURS, OURS.replace(/#.*$/gm, '')) && !same(OURS, OURS.replace('daily', 'weekly')))
})

test('A new app has its copy from its first commit on, so no second build follows', async t => {
  const w = await world(t)
  w.github.commit('company-org', { 'settings/dependabot.yml': OURS }); w.github.commit('security-guardrails', CI)
  const program = await w.start(), { body } = await w.call(program, 'leila-haddad', 'POST', '/v1/apps', { name: 'refunds', team: 'checkout', type: 'api', language: 'node', purpose: 'Gives a customer their money back', tier: 'low', data: 'internal' })
  await w.until('the first files', () => w.github.repos.has('product-api-refunds') && w.github.file('product-api-refunds', 'app.yaml'), () => { w.approve(); w.people() })
  assert.deepEqual([kinds(w.github.file('product-api-refunds', COPY)), w.github.main('product-api-refunds').message.split('\n')[0]], [['npm', 'github-actions'], 'Start refunds'], body.record)
  await w.until('Pave looks at every repository by itself', () => kinds(w.github.file('security-guardrails', COPY))?.length === 1, () => w.approve())
})

/** A run of `copy.yml` on main that names these copies. */
const copied = (w: World, conclusion: string, images: { name: string; digest: string }[]) => Object.assign(w.github.run('platform-images', { path: '.github/workflows/copy.yml', shared: [], artifacts: { 'pave-request': { 'pave-request.json': JSON.stringify({ apiVersion: 'pavedroads.dev/v1', kind: 'Request', ask: 'copy', images }) } } } as any), { conclusion })
const asked = (w: World) => ['product-api-refunds', 'product-api-payments', 'company-org'].map(name => w.github.repo(name).events.filter(event => event.type === 'dependabot').length)

test('Twenty minutes past six: both bases are mended, and Dependabot looks at once in each app that stands on one, once for each copy, also when a third image could not be copied', async t => {
  const { w, news, round } = await scene(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}platform-images: platform\n` }); w.github.addRepo('platform-images', CI)
  await round()
  const both = [{ name: 'java-25', digest: DIGEST('c') }, { name: 'node-26', digest: DIGEST('d') }], look = async () => { news.next.clear(); await news.look() }
  copied(w, 'failure', both); await look()
  assert.deepEqual(asked(w), [1, 1, 0])
  assert.deepEqual(w.github.repo('product-api-refunds').events.at(-1)!.payload, { package_ecosystem: 'docker', directory: '/' })
  copied(w, 'success', both); await look()
  assert.deepEqual(asked(w), [1, 1, 0], 'the next run names the same copies again')
  copied(w, 'success', [{ name: 'node-26', digest: DIGEST('e') }, { name: 'java-25', digest: DIGEST('a') }]); await look()
  assert.deepEqual(asked(w), [1, 2, 0], 'refunds stands on this copy already')
})
