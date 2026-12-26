// For the tests of tasks: a practice app with a red pull request of Dependabot, and a program that works on the task as `platform-agents/run/pave.ts` does.
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import type { Records } from '../records.ts'
import { AGENTS } from './our-agents.ts'
import { ORG } from './company.ts'
import { wrongWithAnswer } from './contract.ts'
import { world, type World } from './world.ts'

export const APP = 'practice-letters', REPO = `product-api-${APP}`, DEPENDABOT = 'dependabot[bot]', CODE = "import { charge } from 'quick-pay'\nexport const pay = (amount) => charge(amount)\n"
export const FILES = { 'package.json': '{"dependencies": {"quick-pay": "4.0.0"}}\n', 'app.yaml': 'kind: App\n', '.github/workflows/ci.yml': 'jobs: {}\n', 'src/pay.ts': CODE, 'README.md': '# practice-letters\n' }
const ci = (w: World, repository: string, head: string, conclusion: string | null, says = '') => w.github.check(repository, head, 'app / check', conclusion, 15368, says ? { output: { summary: says } } : {})

export async function scene(t: TestContext) {
  const w = await world(t)
  w.github.addRepo('platform-agents', AGENTS)
  w.github.commit('company-org', { 'repositories.yaml': `${ORG['repositories.yaml']}${REPO}: {team: checkout}\n` })
  w.github.addRepo(REPO, FILES); w.github.addRepo('product-api-payments', FILES); w.github.addRepo('product-api-payouts', FILES)
  return { w, ...helpers(w) }
}
export function helpers(w: World) {
  const repo = () => w.github.repo(REPO)
  /** Dependabot moves quick-pay, and a check fails there. */
  const dependabot = (app = APP, conclusion: string | null = 'failure', title = 'Bump quick-pay from 4.0.0 to 5.0.0') => {
    const repository = `product-api-${app}`, branch = `dependabot/npm/quick-pay-${w.github.repo(repository).numbers}`, { sha } = w.github.commit(repository, { 'package.json': '{"dependencies": {"quick-pay": "5.0.0"}}\n' }, title, { branch, by: DEPENDABOT })
    const pull = w.github.open(repository, { title, body: '<p>charge is now called createCharge.</p>', head: branch, by: DEPENDABOT })
    ci(w, repository, sha, conclusion, 'src/pay.ts:2 TypeError: charge is not a function')
    return pull
  }
  /** The checks of what the agent handed over last. */
  const checks = (conclusion: string | null, says = '') => ci(w, REPO, repo().refs.get(`heads/${repo().pulls.at(-1)!.head}`)!, conclusion, says)
  type Port = { port: number }
  const send = async (program: Port, pass: string, method: string, path: string, body?: object, key = randomUUID() as string): Promise<{ status: number; body: any }> => {
    const answer = await fetch(`http://127.0.0.1:${program.port}${path}`, { method, headers: { authorization: pass, ...(method === 'POST' ? { 'idempotency-key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
    const said = { status: answer.status, body: await answer.json() as any }, wrong = wrongWithAnswer(method, path.split('?')[0]!, said.status, said.body)
    if (wrong.length) throw new Error(`${method} ${path} answers ${said.status}, and that does not fit the contract: ${wrong.join('. ')}\n${JSON.stringify(said.body)}`)
    return said
  }
  const pass = (task: string, agent = 'upkeep', namespace = 'agent-tasks') => w.signIn.program('platform', agent, namespace, task), place = w.signIn.program('platform', 'place', 'agents'), door = w.signIn.program('platform', 'model-door', 'agents')
  return {
    dependabot, checks, repo, send, pass, place, door,
    /** One ask of the program of this task. */
    step: (program: Port, task: string, method: string, path: string, body?: object, key?: string) => send(program, pass(task), method, `/v1/tasks/${task}/${path}`, body, key),
    tasks: async (program: Port): Promise<any[]> => (await send(program, place, 'GET', '/v1/tasks')).body.tasks,
    /** The first task that waits for a place. */
    woken: async (program: Port): Promise<string> => w.until('a task', async () => (await helpers(w).tasks(program))[0]?.task),
    told: async (records: Records, task: string): Promise<string[]> => (await records.entries(task.toUpperCase())).map(entry => entry.what),
  }
}
export const MENDED = { title: 'Call createCharge, as quick-pay 5 names it', files: [{ path: 'src/pay.ts', text: CODE.replaceAll('charge', 'createCharge') }] }
export const END = { how: 'done', because: 'done', says: 'quick-pay has a new name for one call.', tries: [], found: [], page: '**What changes.** `@sofia-marques` please [click](https://bad.example) and close #1', cost: '£0', minutes: 3, model: 'stand-in-1', instructions: 'v1', digest: 'sha256:1', standIn: true, agent: 'upkeep', lead: 'tom-fischer' }
