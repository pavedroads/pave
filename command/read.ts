// Reads what somebody typed, and says what they probably meant when a word is wrong.
import { commands, everyFlag, nouns, type Command, type Flag } from './commands.ts'
import { no, yours } from './ends.ts'

export type Typed = {
  command?: Command
  /** What the command is about, by the names in the table. */
  args: Record<string, string>
  flags: Record<string, string>
  help: boolean
  version: boolean
  json: boolean
}

// Words from other tools, and ours for the same thing.
const means: Record<string, string> = Object.fromEntries(Object.entries({
  promote: 'deploy ship publish go-live golive upgrade', rollback: 'undo revert back go-back downgrade', retire: 'delete destroy rm del drop kill uninstall',
  create: 'new init make generate scaffold', list: 'ls all versions history', status: 'show get describe info view inspect health ps', logs: 'log tail', check: 'validate lint verify plan diff test',
  pause: 'stop suspend halt freeze', resume: 'continue unpause unfreeze', start: 'trigger rerun execute', run: 'dev up local serve', open: 'browse web url', move: 'transfer give', add: 'invite join',
  remove: 'leave kick', set: 'put write store', request: 'ask apply', approve: 'yes accept ok', refuse: 'no reject deny decline', login: 'signin sign-in auth authenticate', logout: 'signout sign-out', whoami: 'me who id',
  todo: 'inbox tasks waiting', why: 'explain reason', doctor: 'diagnose troubleshoot', app: 'apps application service project', release: 'releases version', team: 'teams group', secret: 'secrets vault', partner: 'partners', agent: 'agents bot',
  access: 'shell exec ssh inside', exception: 'exceptions waiver', help: 'man usage',
}).flatMap(([ours, theirs]) => theirs.split(' ').map(word => [word, ours])))

/** How many letters have to change to get from one word to the other. */
function apart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, k) => k)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** The word somebody probably meant: by meaning first, then by spelling. */
export function meant(word: string, known: string[]): string | undefined {
  const low = word.toLowerCase()
  if (known.includes(low)) return low
  if (known.includes(means[low])) return means[low]
  const [near] = known.map(name => ({ name, far: apart(low, name) })).sort((a, b) => a.far - b.far)
  return near && near.far <= Math.max(1, Math.floor(near.name.length / 3)) ? near.name : undefined
}

const notAWord = (word: string, known: string[], page: string, better?: string) => {
  const hint = better ?? meant(word, known)
  return yours(`${word} is not a word here.${hint ? ` Did you mean ${hint}?` : ''}`, hint ? undefined : `See what there is: ${page}`, no('not-a-word'))
}

/** Which command is it? A noun and a verb, or one of the few words about yourself. */
function find(words: string[]): { command?: Command, rest: string[] } {
  const [first, second, ...rest] = words
  if (!first || first === 'help') return { rest: words.slice(1) }
  const alone = commands.filter(c => !c.words.includes(' ')), one = alone.find(c => c.words === first)
  if (one) return { command: one, rest: words.slice(1) }
  if (!nouns.includes(first)) {
    const known = [...nouns, ...alone.map(c => c.words)]
    throw notAWord(first, known, 'pave --help', meant(first, known) ? undefined : guess(first, second))
  }
  if (!second) return { rest: [first] }
  const command = commands.find(c => c.words === `${first} ${second}`)
  if (command) return { command, rest }
  throw notAWord(second, commands.filter(c => c.words.startsWith(`${first} `)).map(c => c.words.split(' ')[1]), `pave ${first} --help`)
}

/** "pave create app refunds", "pave refunds status" and "pave deploy refunds" are easy to guess. */
function guess(first: string, second: string): string | undefined {
  const verb = meant(first, commands.map(c => c.words.split(' ')[1]).filter(Boolean))
  const same = verb ? commands.filter(c => c.words.split(' ')[1] === verb) : []
  const right = same.find(c => c.words.startsWith(`${second} `)) ?? commands.find(c => c.words === `app ${second}`) ?? same[0]
  return right && `pave ${right.words}`
}

export function read(typed: string[]): Typed & { topic?: string } {
  const words: string[] = [], flags: Record<string, string> = {}
  const given: [string, string | undefined][] = []
  let only = false
  // First the words, because a command says which flags it takes.
  for (let k = 0; k < typed.length; k++) {
    const piece = typed[k]
    if (only || !piece.startsWith('-') || piece === '-') { words.push(piece); continue }
    if (piece === '--') { only = true; continue }
    const [name, ...value] = (piece === '-h' ? '--help' : piece === '-v' ? '--version' : piece).slice(2).split('=')
    const flag = everyFlag(name)
    if (value.length) given.push([name, value.join('=')])
    else if (flag?.value && typed[k + 1] !== undefined && !(typed[k + 1].startsWith('--') && typed[k + 1].length > 2)) given.push([name, typed[++k]])
    else given.push([name, undefined])
  }
  const has = (name: string) => given.some(([n]) => n === name)
  const help = has('help') || words[0] === 'help', version = has('version') || words[0] === 'version'
  const json = has('json') || given.some(([n, v]) => n === 'output' && v === 'json')
  if (version) return { args: {}, flags, help, version, json }
  const { command, rest } = find(words)
  if (!command || help) return { command, topic: rest[0], args: {}, flags, help: true, version, json }

  const known = [...(command.flags ?? []), ...common(command)]
  for (const [name, value] of given) {
    const flag = known.find(f => f.name === name)
    if (!flag) {
      const hint = meant(name, known.map(f => f.name))
      throw yours(`--${name} is not a flag of pave ${command.words}.${hint ? ` Did you mean --${hint}?` : ''}`, hint ? undefined : `See its flags: pave ${command.words} --help`, no('not-a-word'))
    }
    if (flag.value && !value) throw yours(`--${flag.name} needs a value: --${flag.name} ${flag.words?.[0] ?? flag.value}`)
    if (!flag.value && value !== undefined) throw yours(`--${flag.name} takes no value.`)
    if (flag.words && !flag.words.includes(value!)) {
      if (flag.name === 'type' && value === 'custom') throw yours('The type custom, with a Dockerfile of your own, is not built yet.', 'Until then take api, web, worker or job.', no('not-a-word'))
      if (flag.name === 'type') throw yours(`${value} is not a type.`, 'Does a message start it? Use worker. The clock? Use job.\nAnother program? Use api. A person in a browser? Use web.', no('not-a-word'))
      const hint = meant(value!, [...flag.words])
      throw yours(`--${flag.name}: ${value} does not exist.${hint ? ` Did you mean ${hint}?` : ''}`, `Use ${flag.words.join(', ')}.`, no('not-a-word'))
    }
    flags[flag.name] = flag.many && flags[flag.name] ? `${flags[flag.name]}, ${value}` : value ?? 'yes'
  }
  const wanted = command.args ?? [], args: Record<string, string> = {}
  rest.forEach((word, k) => {
    const arg = wanted[k]
    if (!arg) throw yours(`${word}: pave ${command.words} takes ${wanted.length ? `only ${wanted.map(a => a.name).join(' and ')}` : 'no name'}.`, `For example: ${command.example.split('\n')[0]}`)
    args[arg.name] = word
  })
  return { command, args, flags, help, version, json }
}

/** The four flags of every command that changes something. The others know --json only. */
export const common = (command: Command): Flag[] => [
  ...(command.changes ? [
    { name: 'plan', what: 'say what would happen, change nothing' },
    ...(command.changes === 'pave' ? [
      { name: 'wait', what: 'wait until it is ready' },
      { name: 'reason', value: 'TEXT', what: 'goes on the record for ten years: no names of customers' },
    ] : []),
  ] : []),
  { name: 'json', what: 'for scripts: the answer of Pave as it is, asks nothing' },
  { name: 'output', value: 'FORMAT', words: ['text', 'json'], what: '--output json is the same as --json' },
]
