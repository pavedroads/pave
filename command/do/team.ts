// Your people, board and wiki. Each change is one pull request in org.
import { addressOf, github, issuer } from '../address.ts'
import type { Input, Output } from '../commands.ts'
import { yours } from '../ends.ts'
import { get } from '../pave.ts'
import { need } from '../questions.ts'
import { bold, columns, dim, pounds, title, yellow } from '../say.ts'
import { login, signedIn } from '../sign-in.ts'
import { asked, myTeam, show } from './app.ts'

const again = (team: string) => `pave team status ${team}`

export async function create(input: Input): Promise<Output> {
  const team = input.args.team
  if (!team) throw yours('What is its name?', 'For example: pave team create merchants --buddy checkout')
  const buddy = await need(input, 'buddy', 'Which team reads for you while you are alone?')
  const purpose = await need(input, 'purpose', 'What is the team for?')
  return asked(input, '/v1/teams', { name: team, buddy, purpose, reason: input.flags.reason }, {
    again: again(team), now: said => (said.would ?? []).map((step: string) => `+ ${step}`),
    done: () => [`${title(team)} is ready. You lead it.`, `Its board: pave team open ${team}. Its wiki: pave team open ${team} --wiki`],
  })
}

/** One line in the file of a team: in, out, or another role. */
async function person(input: Input, body: object, team: string, done: string): Promise<Output> {
  return asked(input, `/v1/teams/${team}/people`, { person: whom(input), ...body, reason: input.flags.reason }, { again: again(team), done: () => [done] })
}
function whom({ args }: Input): string {
  if (!args.person) throw yours('Who? Type their name on GitHub.', 'For example: pave team add owen-price --role engineer')
  return args.person.replace(/^@/, '')
}

export async function add(input: Input): Promise<Output> {
  const team = await myTeam(input), role = input.flags.role ?? 'engineer', who = whom(input)
  return person(input, { role }, team, `${who} is in ${title(team)} now, as ${role}.`)
}
export async function move(input: Input): Promise<Output> {
  const from = await myTeam({ ...input, flags: {} }), to = await need(input, 'team', 'Which team do they go to?')
  return person(input, { to }, from, `${whom(input)} is in ${title(to)} now.`)
}
export async function remove(input: Input): Promise<Output> {
  return person(input, { leaves: true }, await myTeam(input), `${whom(input)} has left us. Every door is closed within five minutes.`)
}
export async function away(input: Input): Promise<Output> {
  const person = input.args.person?.replace(/^@/, '') ?? (signedIn() ?? await login(issuer, { say: input.say })).account, team = await myTeam(input)
  const until = 'back' in input.flags ? undefined : await need(input, 'until', 'Until when? The first day back, such as 2027-01-04:')
  if (until !== undefined && !/^\d{4}-\d\d-\d\d$/.test(until)) throw yours(`${until} is not a day.`, 'Write year, month and day: 2027-01-04')
  return asked(input, `/v1/teams/${team}/people`, { person, away: until ?? false, reason: input.flags.reason }, {
    again: again(team), done: () => [until ? `${person} is away until ${until}. Every door is closed until then, and the place is kept.` : `${person} is back.`],
  })
}
export async function retire(input: Input): Promise<Output> {
  const team = input.args.team
  if (!team) throw yours('Which team?', 'For example: pave team retire merchants')
  return asked(input, `/v1/teams/${team}/retire`, { reason: input.flags.reason }, { again: again(team), done: () => [`${title(team)} has ended. Its board and wiki can still be read.`] })
}

type Team = {
  name: string, purpose: string, buddy?: string, people: { name: string, role: string, lead?: boolean, onCall?: boolean, accepted?: boolean }[]
  budget?: { used?: number, limit?: number }, apps?: { name: string, version?: string, healthy?: boolean }[], links?: { board?: string, wiki?: string }
}
const which = async (input: Input) => input.args.team ?? await myTeam(input)

export async function status(input: Input): Promise<Output> {
  const team = await get<Team>(`/v1/teams/${await which(input)}`)
  const waiting = team.people.filter(p => p.accepted === false)
  return {
    body: team,
    lines: [
      `${bold(title(team.name))}: ${team.purpose}`,
      ...columns(team.people.map(p => [p.name, p.role, [p.lead ? 'lead' : '', p.onCall ? 'on call' : '', p.accepted === false ? yellow('has not accepted yet') : ''].filter(Boolean).join(', ')]), '  '),
      ...(team.buddy ? [`buddy ${title(team.buddy)}`] : []),
      ...(team.budget?.limit ? [`budget ${pounds(team.budget.used ?? 0)} of ${pounds(team.budget.limit)} a month`] : []),
      ...(team.apps?.length ? [`apps ${team.apps.map(app => app.name).join(', ')}`] : []),
      ...(waiting.length ? [dim('Whoever has not accepted finds a mail from GitHub, or a line on github.com/pavedroads.')] : []),
    ],
  }
}

export async function open(input: Input): Promise<Output> {
  const name = await which(input), { links } = await get<Team>(`/v1/teams/${name}`)
  return show('wiki' in input.flags ? links?.wiki ?? `${github}/team-${name}` : links?.board ?? `${addressOf('portal')}/teams/${name}`)
}
