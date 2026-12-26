// Every answer that a test gets is held against the contract in `company-specs`: the form it names for this call and this status.
import { createRequire } from 'node:module'
import { callFor, follow, formOf, nameOfForm } from '@pavedroads/specs/api'

const theirs = createRequire(import.meta.resolve('@pavedroads/specs/package.json')), Ajv = theirs('ajv/dist/2020.js').default
const ajv = new Ajv({ strict: false, allErrors: true, validateFormats: false }), ready = new Map<string, any>()
ajv.addSchema(theirs('./contracts/common/v1/common.schema.json'))
const checkOf = (name: string): any => {
  if (!ready.has(name)) ready.set(name, ajv.compile(name === 'record' ? theirs('./contracts/run-record/v1/record.schema.json') : formOf(name)))
  return ready.get(name)
}

/** What does not fit, as sentences. Nothing: the command and the portal can read it. */
export function wrongWithAnswer(method: string, path: string, status: number, body: unknown): string[] {
  const found = callFor(method, new URL(path, 'http://pave').pathname)
  if (!found) return [`the contract has no call ${method} ${path}`]
  const answer = found.call.operation.responses[String(status)], name = answer && nameOfForm(follow(answer).content['application/json'].schema)
  if (!answer) return [`the contract has no ${status} for ${method} ${found.call.path}`]
  if (!name) return []
  const check = checkOf(name)
  return check(body) ? [] : check.errors.map((one: any) => `${one.instancePath || 'the answer'} ${one.message}${one.params?.additionalProperty ? `: ${one.params.additionalProperty}` : ''}`)
}
