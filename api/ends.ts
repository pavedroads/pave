// What ends is told before it ends: a card for whoever can do something about it, once, while there is still time.
// Only what stands on `main` counts. Who moves the day gets a new card before the new day, and nobody hears twice of the same one.
import { parse } from 'yaml'
import { card, type Card } from './card.ts'
import { isPractice, type Pave } from './pave.ts'
import { OtherAsk } from './records.ts'
import { day } from './server.ts'

const DAY = 24 * 3600_000
/** How many days before. A practice app has no last day: it is asked about when nobody changed it for so long. */
export const BEFORE = { base: 90, partner: 60, calendar: 30, often: 7, exception: 7, guest: 7 }, QUIET = 7
type Told = Omit<Card, 'key'>
type End = { key: string; card: Told }
type Home = { repository: string; team: string }

/** 2027-01-20, or a whole month such as 2027-09, which ends with its last day. */
const lastDay = (value: unknown): string => {
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value), [, year, month] = /^(\d{4})-(\d{2})$/.exec(text) ?? []
  return year ? new Date(Date.UTC(Number(year), Number(month), 0)).toISOString().slice(0, 10) : text
}
/** The day still counts itself: what ends on 20 January holds until midnight. */
const near = (last: string, days: number): boolean => { const left = Date.parse(last) + DAY - Date.now(); return left > 0 && left <= (days + 1) * DAY }
const over = (last: string): boolean => Date.parse(last) + DAY <= Date.now()
const long = (last: string): string => `${day(last)} ${last.slice(0, 4)}`

/** Platform's calendar of everything that ends and has no file of its own. Platform's cards stand beside it, Security's where the ones about guests stand. */
const CALENDAR = 'https://github.com/pavedroads/team-platform/blob/main/org/calendar.yaml', DESK = new Map([['platform', 'team-platform'], ['security', 'company-org']])
/** 30 days before. What comes back sooner than every two months would always be near then, so for that it is 7. */
const calendarDays = (every: unknown): number => {
  const [, many, unit] = /^(\d+) (day|week|month)s?$/.exec(String(every)) ?? []
  return unit && Number(many) * { day: 1, week: 7, month: 30 }[unit]! < 60 ? BEFORE.often : BEFORE.calendar
}
/** One line of the calendar: a card before its day, and one more when the day has passed and nobody moved it. An error when nobody can read the line. */
function fromCalendar(text: string, home: (who: string) => Home | undefined): End | undefined {
  const [name, line] = Object.entries<any>(parse(text) ?? {})[0] ?? [], { what, every, who, page = 'calendar.md', source } = line ?? {}, last = lastDay(line?.day), to = home(DESK.get(who) ?? '')
  if (typeof what !== 'string' || new Date(last).toJSON()?.slice(0, 10) !== last || !to) throw new Error('A line needs what, day (2027-01-20) and who (platform or security)')
  const late = over(last)
  if (!late && !near(last, calendarDays(every))) return undefined
  return { key: `calendar ${name} ${last} ${who}${late ? ' late' : ''}`, card: { ...to, title: `${late ? 'Late, it was due on' : 'Due on'} ${long(last)}: ${what.split('. ')[0]}`, text: [
    `${what}.`, `The day is ${long(last)}${late ? '. It has passed, and nobody moved it' : ''}.${source ? ` Where it comes from: ${source}` : ''}`, `What to do: ${new URL(page, CALENDAR)}`,
    `When it is done, or can wait, write the next day into the line \`${name}\` of [the calendar](${CALENDAR}) and close this card. If it is over, take the line out.`,
  ] } }
}

/** Every end that is near today, with its cards. A file that nobody can read holds up no other. */
export async function* nearEnds(pave: Pave): AsyncGenerator<End> {
  const org = await pave.org(), { files } = await pave.guardrails(), apps = [...org.owned].filter(([, line]) => !line.retired)
  const read = (path: string, text: string): any => { try { return parse(text) ?? {} } catch (error: any) { pave.log({ level: 'warn', file: path, text: error.message }); return {} } }
  /** An agent has no repository of its own. Its team works in `platform-agents`. */
  const home = (who: string): Home | undefined => { const repository = who.startsWith('agent/') ? 'platform-agents' : who, team = org.owned.get(repository)?.team; return team && !org.owned.get(repository)?.retired ? { repository, team } : undefined }

  /** A repository that is not there yet holds up no other. When GitHub is silent, the whole look comes again a minute later. */
  const dockerfile = async (app: string): Promise<string | undefined> => { try { return await pave.appFile(app, 'main') && await pave.github.with(app, { contents: 'read' }).file('Dockerfile', 'main') } catch (error: any) { if (error.status === 503) throw error; pave.log({ level: 'warn', repository: app, text: error.message }) } }

  for (const [path, text] of files) {
    if (path.startsWith('exceptions/') && path.endsWith('.yaml')) {
      const { app, rule, ends, record } = read(path, text), last = lastDay(ends), to = app && home(app)
      if (to && near(last, BEFORE.exception)) yield { key: `exception ${rule} ${app} ${last}`, card: { ...to, title: `The exception from ${rule} ends on ${long(last)}`, text: [`${app} may wait with ${rule} until then${record ? ` (${record})` : ''}. From the next day the rule holds again by itself, and it stops the next release that breaks it.`, `Mend it before that day. If that does not work out, ask again: \`pave exception request ${rule} --app ${app}\`.`] } }
    }
    if (path.startsWith('partners/') && path.endsWith('.yaml')) {
      const { name, openTo } = read(path, text)
      for (const [who, way] of Object.entries<any>(openTo ?? {})) {
        const last = lastDay(way?.ends), to = home(who)
        if (to && near(last, BEFORE.partner)) yield { key: `partner ${name} ${who} ${last}`, card: { ...to, title: `The way from ${who} to partner/${name} ends on ${long(last)}`, text: [`${who} may call partner/${name} until then${way.record ? ` (${way.record})` : ''}. From the next day the call does not leave us any more.`, `Do you still need it? Ask in time, because Security has to agree: \`pave partner request ${name}${who.startsWith('agent/') ? '' : ` --app ${who}`}\`.`] } }
      }
    }
  }
  for (const [guest, { until }] of org.guests) if (near(until, BEFORE.guest)) yield { key: `guest ${guest} ${until}`, card: { team: org.owned.get('company-org')?.team ?? 'security', repository: 'company-org', title: `The visit of ${guest} ends on ${long(until)}`, text: [`From the next day ${guest} can read nothing of ours any more, and nobody has to do anything for that.`, 'If the visit goes on, change the day in `guests.yaml`. One person from Security agrees.'] } }

  for (const [path, text] of (await pave.ours.main('platform-images')).files) {
    if (path.includes('/') || !path.endsWith('.yaml')) continue
    const { kind, name, use, ends } = read(path, text), last = lastDay(ends)
    if (kind !== 'Image' || !near(last, BEFORE.base)) continue
    const key = `base ${name} ${last}`, title = `${name} ends on ${long(last)}`
    yield { key, card: { team: org.owned.get('platform-images')?.team ?? 'platform', repository: 'platform-images', title, text: [`Its maker brings no more fixes for ${name} after that day.`, use === 'base' ? `Bring the next one, so that the apps on ${name} can move in time. Each of them has a card too.` : 'Bring the next one, or say in its file how long this one still gets fixes.'] } }
    if (use === 'base') for (const [app, { team }] of apps) {
      const made = await dockerfile(app)
      if (made && new RegExp(`^FROM\\s+\\S*/images/${name}[:@]`, 'mi').test(made)) yield { key: `${key} ${app}`, card: { team, repository: app, title, text: [`${app} stands on ${name}. After that day nothing new ships on it, because nobody brings fixes for it any more.`, 'Move to the next one before then: change the line `FROM` in the `Dockerfile`, and the tests say whether it holds.'] } }
    }
  }
  for (const [app, { team }] of apps) if (isPractice(app)) {
    const [last] = await pave.records.sql<{ at: Date | null }[]>`select max(asked_at) as at from records where app = ${app}`
    if (last?.at && Date.now() - last.at.getTime() >= QUIET * DAY) yield { key: `practice ${app} ${last.at.toISOString().slice(0, 10)}`, card: { team, repository: app, title: `Does anybody still need ${app}?`, text: [`It is there to try things, and nobody has changed it for ${QUIET} days. It takes room in development that others could use.`, `If nobody needs it any more, end it: \`pave app retire ${app}\`. If somebody does, close this card.`] } }
  }
  // The last one, so that a silent `team-platform` holds up no other. Each line is read by itself, so a broken one doesn't either.
  const file = 'team-platform/org/calendar.yaml', calendar = (await pave.ours.main('team-platform')).files.get('org/calendar.yaml')
  if (!calendar) pave.log({ level: 'warn', file, text: 'It is not there, so nobody hears of its days' })
  for (const line of calendar?.split(/^(?=[^\s#])/m) ?? []) {
    if (/^[\s#]/.test(line)) continue
    try { const end = fromCalendar(line, home); if (end) yield end } catch (error: any) { pave.log({ level: 'warn', file, line: line.split('\n', 1)[0], text: error.message }) }
  }
}

/** Once a day. Gives how many ends are near, and how many cards are new. */
export async function tellEnds(pave: Pave): Promise<{ near: number; told: number }> {
  let near = 0, told = 0
  for await (const one of nearEnds(pave)) {
    near++
    // Told already, while the app was with another team. The card is an issue of the app, so it went along.
    const { joined } = await card(pave, { key: one.key, ...one.card }).catch(error => { if (error instanceof OtherAsk) return { joined: true }; throw error })
    if (!joined) told++
  }
  pave.log({ level: 'info', text: `looked at every day that ends: ${near} near, ${told} told` })
  return { near, told }
}
