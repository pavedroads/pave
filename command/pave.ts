// Asks Pave. Every command goes through here: the pass of whoever types, one key for each ask, and one way to say no.
import { randomUUID } from 'node:crypto'
import { addressOf, isHere, issuer } from './address.ts'
import { End, ours, type Exit, type Refusal } from './ends.ts'
import { send, Silent, type Answer } from './http.ts'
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
export const nobodyIsThere = () => { alone = true }

async function call(method: string, path: string, body?: object): Promise<Answer> {
  // The same key on every try: when an answer gets lost, asking again does nothing twice.
  const key = method === 'POST' ? { 'idempotency-key': randomUUID(), 'content-type': 'application/json' } : undefined
  const once = async () => patiently(async () => send(addressOf('api') + path, { method, body: body && JSON.stringify(body), headers: { authorization: `Bearer ${await pass()}`, ...key } }))
  let answer = await once()
  if (answer.status === 401 && answer.body?.again && !alone) {
    console.error(answer.body.message)
    await login(issuer, { again: true })
    answer = await once()
  }
  if (answer.status < 300) return answer
  throw new End(exitOf[answer.status] ?? (answer.status < 500 ? 3 : 9), refusal(answer))
}

function refusal({ status, body }: Answer): Refusal {
  if (typeof body?.message === 'string') return status === 401 ? { hint: body.again ? 'A person has to do that. Type it again without --json.' : 'Type: pave login', ...body } : body
  if (status === 401) return { message: 'Your sign-in does not count here.', hint: 'Type: pave login' }
  return { message: `Pave answered with ${status}, and without a reason. It is not you.`, hint: 'Look what is wrong: pave doctor' }
}

/** A short break on the line is nobody's business. After four tries it is. */
async function patiently(question: () => Promise<Answer>): Promise<Answer> {
  for (const wait of [300, 1000, 3000]) {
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
