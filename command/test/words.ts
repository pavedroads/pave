import { read } from '../read.ts'

/** Does this line name a command of ours, with flags that it knows? */
export function helpOf(line: string): boolean {
  const typed = line.replace(/^.*\| /, '').replace(/ > .*$/, '')
  const words = [...typed.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2])
  return words[0] === 'pave' && !!read(words.slice(1)).command
}
