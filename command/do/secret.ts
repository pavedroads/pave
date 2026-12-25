// Secrets. A value is sealed here, for one place. Pave carries it and can't read it, and nobody sees it again.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ownName } from '../../api/apps.ts'
import { appName } from '../app-file.ts'
import { places, type Input, type Output } from '../commands.ts'
import { no, ours, yours } from '../ends.ts'
import { get } from '../pave.ts'
import { hidden, need } from '../questions.ts'
import { meant } from '../read.ts'
import { bold, columns, day, dim, list as listed } from '../say.ts'
import { digestOf, seal } from '../seal.ts'
import { asked, planned } from './app.ts'

/** Every name that app.yaml on main lists, and since when each place has a value. */
type Secrets = { secrets: { component: string, name: string, places?: Record<string, string> }[] }

/** The public key of a place. It is built into the command, so nobody on the way can put in another one. */
function keyOf(place: string): string {
  const file = join(process.env.PAVE_LETTERS ?? join(import.meta.dirname, '../letters'), `${place}.pub`)
  if (!existsSync(file)) throw ours(`This version of pave has no key for ${place} yet, so it can't seal a value for it.`, 'Take the newest version: pave doctor tells you how.')
  return readFileSync(file, 'utf8')
}

export async function set(input: Input): Promise<Output> {
  const [first = '', second] = (input.args.secret ?? '').split('/')
  // The value is sealed for the app under its own name, also when somebody types the name of its repository.
  const [app, name] = second === undefined ? [appName(undefined, 'pave secret set refunds/CARD_PROCESSOR_KEY'), first] : [ownName(first), second]
  if (!name) throw yours('Which secret?', 'The app and the name from app.yaml: pave secret set refunds/CARD_PROCESSOR_KEY --env staging')
  const environment = await need(input, 'env', 'Which place?', places)
  const { secrets } = await get<Secrets>(`/v1/secrets?app=${app}`)
  const names = [...new Set(secrets.map(s => s.name))], who = secrets.filter(s => s.name === name).map(s => s.component)
  if (!who.length) {
    const near = names.find(known => known.toLowerCase() === name.toLowerCase()) ?? names.find(known => known.endsWith(name.slice(name.lastIndexOf('_')))) ?? meant(name.toLowerCase(), names.map(known => known.toLowerCase()))?.toUpperCase()
    throw yours(`${app} has no secret called ${name}.${near ? ` Did you mean ${near}?` : ''}`, near ? undefined : names.length ? `It has ${listed(names)}.` : `Write the name into app.yaml first, under secrets of the component that needs it, and merge it.`, no('not-found'))
  }
  const component = input.flags.component ?? (who.length === 1 ? who[0] : undefined)
  if (!component || !who.includes(component)) throw yours(component ? `${component} has no secret called ${name}.` : `${listed(who)} both list ${name}.`, `Say which one: --component ${who.join(' or --component ')}`, no('not-found'))

  const body = { app, component, name, environment, reason: input.flags.reason }, key = keyOf(environment), place = { environment, app, component, name }
  // Nobody has to type a value to see a plan. An invented one is sealed in its place.
  if (input.plan) return planned('/v1/secrets', { ...body, sealed: seal('only a plan', key, place) }, step => !/\bseal\b/.test(step))
  const file = `pave secret set ${app}/${name} --env ${environment}${input.flags.component ? ` --component ${component}` : ''} < key.pem`
  const value = await hidden(`Value of ${name} for ${environment}, you will not see it:`, file)
  if (!value) throw yours('That was empty. Nothing was changed.')
  if (/^-----BEGIN /.test(value) && !/-----END [A-Z0-9 ]+-----/.test(value)) throw yours('This is only the beginning of a key: the line -----END is missing. Nothing was changed.', `Give it from its file: ${file}`)
  // Nobody sees it again, so this is the one moment to notice that something is missing.
  const letters = [...value].length, lines = value.split('\n').length
  input.say(dim(`Taken: ${letters.toLocaleString('en-GB')} ${letters === 1 ? 'letter' : 'letters'}${lines > 1 ? ` in ${lines} lines` : ''}.`))
  const sealed = seal(value, key, place)
  if (environment === 'production') input.say(`Whoever says yes sees these 16 letters too. Compare them: ${digestOf(sealed).slice(7, 23)}`)
  const ended = await asked(input, '/v1/secrets', { ...body, sealed }, {
    again: `pave secret list ${app}`,
    done: () => [`${environment} has ${name}. ${app}/${component} gets it at its next start.`],
  })
  // Each component keeps a value of its own, also when it is the same key. Whoever forgets the other one finds out at the first call that needs it.
  const others = secrets.filter(one => one.name === name && one.component !== component)
  return { ...ended, lines: [...ended.lines, ...others.flatMap(one => [
    `${one.component} names ${name} too, and ${one.places?.[environment] ? 'keeps the value that it has' : `has no value for it in ${environment} yet`}. Is it the same key? Then give it there as well:`,
    `  pave secret set ${app}/${name} --env ${environment} --component ${one.component} < key.pem`,
  ])] }
}

export async function list(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave secret list refunds')
  const said = await get<Secrets>(`/v1/secrets?app=${app}`)
  const where = (at: Record<string, string> = {}) => places.filter(place => at[place]).map(place => `${place} since ${day(at[place])}`).join(', ')
  return { body: said, lines: said.secrets.length ? columns(said.secrets.map(s => [bold(s.name), s.component, where(s.places) || dim('not set anywhere')])) : [`${app} has no secrets.`] }
}
