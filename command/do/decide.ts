// Asks that a person has to decide, and the answers to them.
import { addressOf } from '../address.ts'
import { appName } from '../app-file.ts'
import type { Input, Output } from '../commands.ts'
import { yours } from '../ends.ts'
import { change, type Accepted } from '../pave.ts'
import { need } from '../questions.ts'
import { asked, planned, show } from './app.ts'
import { lookInside } from './look.ts'

const recordForm = /^(R|P|E|INC)-[1-9]\d*$/

const sent = (to: string) => (said: Accepted) => [`Sent to ${to} as ${said.record}.`]

export async function partner(input: Input): Promise<Output> {
  const partner = input.args.partner
  if (!partner) throw yours('Which company?', 'For example: pave partner request identity-check --app merchant-app')
  const app = input.flags.app ?? appName(undefined, `pave partner request ${partner} --app merchant-app`)
  const reason = await need(input, 'reason', 'Why do you need it?')
  const sends = (await need(input, 'sends', 'What data leaves us?')).split(',').map(word => word.trim().replaceAll(' ', '-')).filter(Boolean)
  return asked(input, '/v1/partners', { partner, app, reason, sends }, {
    again: 'pave todo', now: sent('Security'),
    done: () => [`Security said yes. Now add partner/${partner} to calls in app.yaml.`],
  })
}

export async function exception(input: Input): Promise<Output> {
  const rule = input.args.rule?.toUpperCase()
  if (!rule || !/^SEC-\d\d$/.test(rule)) throw yours(rule ? `${input.args.rule} is not a rule.` : 'Which rule?', 'For example: pave exception request SEC-04 --app payouts')
  const app = input.flags.app ?? appName(undefined, `pave exception request ${rule} --app payouts`)
  const reason = await need(input, 'reason', 'Why can the rule not be kept yet?')
  const protects = await need(input, 'protects', 'What protects us meanwhile?')
  const ends = await need(input, 'until', 'Until which day? Such as 2027-01-20')
  if (Number.isNaN(Date.parse(ends)) || !/^\d{4}-\d\d-\d\d$/.test(ends)) throw yours(`${ends} is not a day.`, 'Write year, month and day: 2027-01-20')
  return asked(input, '/v1/exceptions', { rule, app, reason, protects, ends }, { again: 'pave todo', now: sent('Security'), done: () => [`Security said yes. ${rule} waits for ${app} until ${ends}.`] })
}

export async function access(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave access request refunds')
  const minutes = Number(input.flags.minutes ?? 60)
  if (!(Number.isInteger(minutes) && minutes >= 5 && minutes <= 60)) throw yours(`--minutes ${input.flags.minutes}: a look lasts 5 to 60 minutes.`)
  const ask = { app, environment: input.flags.env ?? 'production', minutes, reason: await need(input, 'reason', 'Reason?') }
  return input.plan ? planned('/v1/access', ask) : lookInside(input, ask)
}

const numbered = (typed: string | undefined, verb: string): string => {
  const record = typed?.toUpperCase()
  if (!record || !recordForm.test(record)) throw yours(record ? `${typed} is not the number of an ask.` : 'Which ask?', `For example: pave ${verb} R-1077. What waits for you: pave todo`)
  return record
}

/** Pave can't take a yes. It says where the page is, and there a person touches their key. */
export async function approve(input: Input): Promise<Output> {
  const record = numbered(input.args.record, 'approve')
  const { body } = await change(`/v1/records/${record}/yes`, {})
  const page = body.page ?? `${addressOf('approve')}/requests/${record}`
  return { ...show(page), body, lines: ['Read what changes, then touch your key:', page] }
}

export async function refuse(input: Input): Promise<Output> {
  const record = numbered(input.args.record, 'refuse')
  if ('not-me' in input.flags) {
    const { body } = await change(`/v1/records/${record}/not-me`, {})
    return { body, lines: [`${record} stops. Security is told, and you are signed out everywhere.`, 'Somebody else may have your sign-in. Security calls you now.'] }
  }
  if ('take-back' in input.flags) {
    const { body } = await change(`/v1/records/${record}/take-back`, {})
    return { body, lines: [`${record} ends. Nobody has to answer it any more.`] }
  }
  const page = `${addressOf('approve')}/requests/${record}`
  return { ...show(page), lines: ['Say why, and touch your key:', page, 'It names you, and it was not you? Type: pave refuse ' + record + ' --not-me'] }
}
