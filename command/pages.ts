// Writes docs/commands.md from the table of commands: node command/pages.ts. A test says when it is old.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commands } from './commands.ts'
import { exits } from './ends.ts'
import { notYet } from './help.ts'
import { common } from './read.ts'

const headings: [string, string][] = [
  ['app', "Your team's apps"], ['release', 'To customers'], ['partner exception access approve refuse', 'A person decides'],
  ['team', 'Your people, board and wiki'], ['secret', 'Secrets'], ['agent', 'Agents'], ['login logout whoami doctor todo why completion', 'You'],
]
const safe = (text: string) => text.replaceAll('|', '\\|').replaceAll('<', '&lt;')

export const page = (): string => [
  '# Every command', '',
  '`pave` is the one command for everything a team does with the platform. A thing, then what to do: if you can guess one, you can guess the next. `pave --help` shows what your role can do, and `pave app create --help` tells more about one command.', '',
  '<!-- Made by command/pages.ts from command/commands.ts. Change it there. -->', '',
  '| At the end | Meaning |', '|---|---|', ...Object.entries(exits).map(([number, what]) => `| ${number} | ${what} |`), '',
  'Every command knows `--json`, for scripts: it prints the answer as it came and asks nothing. `--output json` is the same. Every command that asks the platform for a change also knows:', '',
  ...common(commands[0]).filter(flag => !['json', 'output'].includes(flag.name)).map(flag => `- \`--${flag.name}${flag.value ? ` ${flag.value}` : ''}\` ${flag.what}`), '',
  ...headings.flatMap(([words, heading]) => [`## ${heading}`, '', ...commands.filter(c => words.split(' ').includes(c.words.split(' ')[0])).flatMap(c => [
    `### pave ${c.words}`, '', `${c.says[0].toUpperCase()}${c.says.slice(1)}${/[.?!]$/.test(c.says) ? '' : '.'}${c.notYet ? ` **${notYet}**` : ''}${c.more ? ` ${c.more.replaceAll('<', '&lt;')}` : ''}${c.who && c.who !== 'everybody' ? ` For ${c.who}.` : ''}`, '',
    '```sh', ...c.example.split('\n'), '```', '',
    ...(c.args?.length || c.flags?.length ? [
      '| | |', '|---|---|',
      ...(c.args ?? []).map(arg => `| \`${arg.name}\` | ${safe(arg.what)} |`),
      ...(c.flags ?? []).map(flag => `| \`--${flag.name}${flag.value ? ` ${flag.value}` : ''}\` | ${safe(flag.what)}${flag.words ? `. One of: ${flag.words.join(', ')}` : ''} |`), '',
    ] : []),
  ])]),
].join('\n').trimEnd() + '\n'

export const place = join(import.meta.dirname, '../docs/commands.md')
if (import.meta.main) writeFileSync(place, page())
