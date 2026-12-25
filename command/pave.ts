// Asks Pave. Every command goes through here: the pass of whoever types, one key for each ask, and one way to say no.
import { randomUUID } from 'node:crypto'
import { addressOf, isHere } from './address.ts'
import { End, ours, type Exit } from './ends.ts'
import { asItCame, send, Silent, type Answer } from './http.ts'
import { login, pass } from './sign-in.ts'

const exitOf: Record<number, Exit> = { 400: 3, 404: 3, 409: 3, 401: 4, 403: 5, 422: 6, 503: 9 }
const pause = (ms: number) => new Promise(done => setTimeout(done, ms))

/** What a 202 says. */
export type Accepted = { record: string, page?: string, waitsFor?: string, usually?: string, [more: string]: any }

export const get = async <T>(path: string): Promise<T> => (await call('GET', path)).body as T

/** Asks for a change. `plan`: only say what would happen. */
export async function change<T = Accepted>(path: string, body: object, { plan = false } = {}): Promise<{ ready: boolean, body: T }> {
  const { status, body: said } = await call('POST', plan ? `${path}?plan=yes` : path, body)
  return { ready: status !== 202, body: said as T }
}

/** A script can't show a second factor, and no window opens for it. */
let alone = !!process.env.PAVE_PASS
export const nobodyIsThere = () => { alone = true; asItCame() }

/** How long a look may take. A change may take three times as long, because it is never sent away half done. */
const patience = Number(process.env.PAVE_WAIT ?? 10_000)

async function call(method: string, path: string, body?: object): Promise<Answer> {
  // The same key on every try: when an answer gets lost, asking again does nothing twice.
  const key = method === 'POST' ? { 'idempotency-key': randomUUID(), 'content-type': 'application/json' } : undefined
  const once = async () => patiently(async () => send(addressOf('api') + path, { method, body: body && JSON.stringify(body), wait: key ? 3 * patience : patience, headers: { authorization: `Bearer ${await pass()}`, ...key } }))
  let answer = await once()
  if (answer.status === 401 && answer.body?.again && !alone) {
    console.error(answer.body.message)
    await login({ again: true })
    answer = await once()
  }
  if (answer.status >= 300) throw refusal(answer)
  if (typeof answer.body !== 'object' || !answer.body) throw ours(`Something else than Pave answers at ${addressOf('api')}. It is not you.`, 'Look what is wrong: pave doctor. PAVE_ADDRESS says where the platform is.')
  return answer
}

function refusal({ status, body }: Answer): End {
  // Pave always says why. A number alone comes from something on the way to it.
  if (typeof body?.message !== 'string') return status === 401 ? new End(4, { message: 'Your sign-in does not count here.', hint: 'Type: pave login' })
    : status === 429 ? ours('Too many calls came from here in one minute.', 'Wait a minute, then type the same again.')
    : ours(`Pave itself did not answer. Only the number ${status} came back, without a reason. It is not you.`, 'Look what is wrong: pave doctor')
  // The command can be newer than the Pave that answers.
  if (status === 404 && body.message.startsWith(noSuchCall)) return ours("Pave can't do this yet. It is not you.", 'Nothing was changed. Ask Platform to do it, or when it comes.')
  return new End(exitOf[status] ?? (status < 500 ? 3 : 9), status === 401 ? { hint: body.again ? 'A person has to do that. Type it again without --json.' : 'Type: pave login', ...body } : body)
}
/** What Pave says about a call that it does not have. */
export const noSuchCall = 'There is no such address'

/** Nobody sits before a silent terminal: when an answer takes long, it says so once. */
let told = false
async function patiently(question: () => Promise<Answer>): Promise<Answer> {
  const long = setTimeout(() => { if (!told) console.error('Pave has not answered yet. I go on asking.'); told = true }, patience / 2)
  try { return await fourTimes(question) } finally { clearTimeout(long) }
}

/** A short break on the line is nobody's business. After four tries it is. */
async function fourTimes(question: () => Promise<Answer>): Promise<Answer> {
  for (const wait of [0.03 * patience, 0.1 * patience, 0.3 * patience]) {
    try {
      const answer = await question()
      if (answer.status !== 502 && answer.status !== 504) return answer
    } catch (error) {
      if (!(error instanceof Silent)) throw error
      if (error.closed && isHere) throw closed()
    }
    await pause(wait)
  }
  try { return await question() } catch (error) {
    throw error instanceof Silent ? ours('Pave does not answer. It is not you, and what runs goes on running.', 'Look what is wrong: pave doctor') : error
  }
}

/** Nothing listens on this computer, so the way to the platform is not open. */
export const closed = () => ours(`Nothing answers at ${addressOf('api')}.`, 'Is the way to the platform open? pave doctor tells you how to open it.')
