// The pages of help, made from the table of commands.
import { commands, nouns, type Command } from './commands.ts'
import { exits } from './ends.ts'
import { common } from './read.ts'
import { bold, columns, dim, yellow } from './say.ts'
import { rolesOf, signedIn } from './sign-in.ts'

const headings: [string, string][] = [
  ['app', "your team's apps"], ['release', 'to customers'], ['partner exception access approve refuse', 'a person decides'],
  ['team', 'your people, board and wiki'], ['secret', 'values that nobody sees again'], ['agent', 'helpers that work for a named person'], ['login logout whoami doctor todo why completion', 'you'],
]
const typedArgs = (command: Command) => (command.args ?? []).map(arg => arg.optional ? `[${arg.name}]` : `<${arg.name}>`).join(' ')

export const notYet = "Pave can't do this yet. Until it can, ask Platform."

/** What somebody's role can do. Nobody signed in, or a role we don't know: everything. The API decides, not this list. */
function forMe(): Command[] {
  const me = signedIn()
  const roles = Object.values(rolesOf(me?.groups ?? []))
  if (!me || !roles.length && !me.groups.length) return commands
  const works = roles.some(role => role !== 'product'), security = roles.includes('security')
  return commands.filter(({ who = 'everybody' }) => who === 'everybody'
    || (who === 'everybody of ours' && roles.length > 0)
    || (who === 'approvers' && roles.some(role => role !== 'product' && role !== 'engineer'))
    || (who === 'engineers and approvers' && works)
    || (who === 'whoever is on call too' && (works || me.groups.includes('on-call')))
    || (who === 'Security too' && (works || security || me.groups.includes('on-call'))))
}

/** Everything on one page. */
function everything(): string[] {
  const mine = forMe()
  const blocks = headings.map(([words, heading]) => ({ heading, rows: mine.filter(c => words.split(' ').includes(c.words.split(' ')[0])).map(c => [`pave ${c.words}`, c.says]) })).filter(block => block.rows.length)
  const wide = Math.max(...blocks.flatMap(block => block.rows.map(row => row[0].length)))
  return [
    `${bold('pave')} is the one command for everything a team does with the platform.`,
    'A thing, then what to do: if you can guess one, you can guess the next.',
    ...blocks.flatMap(block => ['', bold(block.heading), ...columns(block.rows.map(([a, b]) => [a.padEnd(wide), b]), '  ')]),
    '', bold('on every command that changes something'),
    ...columns([['--plan', 'show, change nothing'], ['--wait', 'until it is ready'], ['--reason', 'goes on the record for ten years: no names of customers']], '  '),
    '', bold('on every command'),
    ...columns([['--json', 'for scripts, asks nothing'], ['--help', 'more about it, with an example']], '  '),
    '', bold('how it ends'),
    ...columns(Object.entries(exits).map(([number, what]) => [number.padStart(2), what]), '  '),
    '', mine.length < commands.length ? dim('You see what your role can do.') : dim('New here? Start with: pave login'),
  ]
}

const aboutNoun = (noun: string): string[] => [
  `${bold(`pave ${noun}`)}: ${headings.find(([words]) => words.split(' ').includes(noun))![1]}`, '',
  ...columns(commands.filter(c => c.words.startsWith(`${noun} `)).map(c => [`pave ${c.words} ${typedArgs(c)}`, c.says]), '  '),
  '', dim(`More about one of them: pave ${commands.find(c => c.words.startsWith(`${noun} `))!.words} --help`),
]

function aboutOne(command: Command): string[] {
  const flags = [...(command.flags ?? []), ...common(command).filter(flag => !command.flags?.some(f => f.name === flag.name))]
  return [
    `${bold(`pave ${command.words}`)}: ${command.says}`,
    ...(command.notYet ? ['', yellow(notYet)] : []),
    ...(command.more ? ['', ...wrap(command.more)] : []),
    '', bold('type'), `  pave ${[command.words, typedArgs(command)].filter(Boolean).join(' ')} [flags]`,
    ...(command.args?.length ? ['', ...columns(command.args.map(arg => [arg.name, arg.what]), '  ')] : []),
    '', bold('flags'), ...columns(flags.map(flag => [`--${flag.name}${flag.value ? ` ${flag.value}` : ''}`, flag.words && flag.name !== 'type' && flag.name !== 'output' ? `${flag.what} (${flag.words.join(', ')})` : flag.what]), '  '),
    '', bold('for example'), ...command.example.split('\n').map(line => `  ${line}`),
    ...(command.who && command.who !== 'everybody' ? ['', dim(`For ${command.who}.`)] : []),
  ]
}

/** Lines of at most 100 letters. */
const wrap = (text: string) => text.split(' ').reduce<string[]>((lines, word) => {
  const last = lines[lines.length - 1]
  return last !== undefined && last.length + word.length < 100 ? [...lines.slice(0, -1), `${last} ${word}`] : [...lines, word]
}, [])

export const help = (command?: Command, noun?: string): string[] => command ? aboutOne(command) : noun && nouns.includes(noun) ? aboutNoun(noun) : everything()
