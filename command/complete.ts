// What may come next when somebody presses Tab. The lines for the shells only ask this program, so they never get old.
import { commands, nouns, type Input, type Output } from './commands.ts'
import { yours } from './ends.ts'
import { common } from './read.ts'
import { seen } from './seen.ts'

/** Tab never waits for the network: names come from what this computer saw last. `words`: all after `pave`, the last one is the one that is being typed. */
export function next(words: string[]): string[] {
  const [now = ''] = words.slice(-1), before = words.slice(0, -1), last = before.at(-1) ?? ''
  const fits = (list: readonly string[]) => list.filter(word => word.startsWith(now))
  const plain = before.filter(word => !word.startsWith('-'))
  const command = commands.find(c => c.words === plain[0]) ?? commands.find(c => c.words === plain.slice(0, 2).join(' '))
  if (!command) {
    if (!plain.length) return fits([...nouns, ...commands.filter(c => !c.words.includes(' ')).map(c => c.words)])
    return fits(commands.filter(c => c.words.startsWith(`${plain[0]} `)).map(c => c.words.split(' ')[1]))
  }
  const flags = [...(command.flags ?? []), ...common(command)]
  const flag = flags.find(f => `--${f.name}` === last)
  if (flag?.value) return fits(flag.words ?? [])
  if (now.startsWith('-')) return fits([...new Set([...flags.map(f => `--${f.name}`), '--help'])].filter(name => !before.includes(name)))
  // Values of flags are no names.
  const names = before.filter((word, k) => !word.startsWith('-') && !flags.some(f => f.value && `--${f.name}` === before[k - 1])).length - command.words.split(' ').length
  const arg = command.args?.[names]
  if (command.words === 'completion' && names === 0) return fits(['bash', 'zsh', 'fish'])
  return arg?.next ? fits(seen(arg.next)) : []
}

const shells: Record<string, string> = {
  bash: `# pave for bash
_pave() {
  local -a typed
  typed=("\${COMP_WORDS[@]:1:COMP_CWORD}")
  local IFS=$'\\n'
  COMPREPLY=($(pave __next -- "\${typed[@]}" 2> /dev/null))
}
complete -o default -F _pave pave`,
  zsh: `#compdef pave
# pave for zsh
_pave() {
  local -a found
  found=("\${(@f)$(pave __next -- "\${(@)words[2,CURRENT]}" 2> /dev/null)}")
  if [[ -n "\${found[*]}" ]]; then compadd -- $found; else _files; fi
}
if [[ "$funcstack[1]" == _pave ]]; then _pave "$@"; else compdef _pave pave; fi`,
  fish: `# pave for fish
complete -c pave -f -a '(pave __next -- (commandline -opc)[2..] (commandline -ct) 2> /dev/null)'`,
}

export async function completion({ args }: Input): Promise<Output> {
  const text = shells[args.shell ?? '']
  if (!text) throw yours(args.shell ? `We have no lines for ${args.shell}.` : 'For which shell?', 'Type: pave completion bash, zsh or fish')
  return { body: { shell: args.shell, lines: text }, lines: [text] }
}
