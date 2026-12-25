// pave app add: one new block in app.yaml and the starter code for it, on this laptop. Nobody else is asked.
import { readFileSync, writeFileSync } from 'node:fs'
import { addBlock, appHere, readApp } from '../app-file.ts'
import { inWords, nextInWords } from '../clock.ts'
import type { Input, Output } from '../commands.ts'
import { costLine } from '../cost.ts'
import { no, yours } from '../ends.ts'
import { choose, line, need } from '../questions.ts'
import { list } from '../say.ts'
import { starterCode, writeAll } from '../starter-code.ts'

const starts = { 'another program': 'api', 'a person in a browser': 'web', 'a message': 'worker', 'the clock': 'job', 'one of us': 'job' }
const kept = ['database', 'files']
const asYaml = (value: unknown): string => Array.isArray(value) ? `[${value.map(asYaml).join(', ')}]`
  : typeof value === 'object' && value ? `{${Object.entries(value).map(([key, one]) => `${key}: ${asYaml(one)}`).join(', ')}}` : quoted(String(value))
const blockOf = (name: string, about: Record<string, unknown>) => [`${name}:`, ...Object.entries(about).map(([key, value]) => `  ${key}: ${asYaml(value)}`)]
const quoted = (text: string) => /[:#{}[\],&*?|<>=!%@`"'\\]|^\s|\s$|^-|^$/.test(text) ? JSON.stringify(text) : text

/** Who starts the work? One question tells the four types apart. */
export async function whichType(input: Input): Promise<string> {
  if (input.flags.type) return input.flags.type
  if (!input.asks) throw yours('--type is missing. Who starts the work?', 'Another program: api. A person in a browser: web. A message: worker. The clock or one of us: job.')
  return starts[await choose('Who starts the work?', Object.keys(starts)) as keyof typeof starts]
}

export async function add(input: Input): Promise<Output> {
  const { folder, file, text, app } = appHere()
  const type = await whichType(input)
  const name = input.args.name ?? (input.asks ? await line('What is its name?') : undefined)
  if (!name) throw yours('What is its name?', 'For example: pave app add db --type database')
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name) || name.length > 20) throw yours(`${name}: use lower case, digits and hyphens, at most 20.`, undefined, no('name-does-not-fit'))
  if (app.components?.[name] || app.resources?.[name]) throw yours(`${name} stands in app.yaml already.`, 'Take another name, or change it there.', no('name-is-taken'))

  if (type === 'topic') return written(input, { name, resources: { [name]: { type } }, next: `Now add ${name} to uses of the component that needs it. Then: pave app check` })
  if (kept.includes(type)) {
    const about = { type, purpose: await need(input, 'purpose', 'Why does it exist?'), keep: await need(input, 'keep', 'How long do we keep what is in it?') }
    return written(input, { name, resources: { [name]: about }, next: `Now add ${name} to uses of the component that needs it. Then: pave app check` })
  }
  const schedule = type === 'job' ? await need(input, 'schedule', 'When does it run? Five fields of cron, or: by hand') : undefined
  const when = schedule === 'by hand' ? ['It runs when somebody starts it: pave app start'] : schedule ? [`${inWords(schedule)}. Next run: ${nextInWords(schedule)}`] : []
  const start = starterCode(folder, app, type, name, type === 'worker' ? await topicFor(input, app.resources ?? {}) : undefined)
  return written(input, {
    name, ...start, component: { ...start.component, ...(schedule ? { schedule } : {}) }, said: when,
    next: start.files.size ? 'Now make it do its work, and run its tests. Then: pave app check' : `Now write its code. It starts with: ${name}. Then: pave app check`,
  })
}

type New = { name: string, component?: Record<string, unknown>, resources: Record<string, Record<string, unknown>>, files?: Map<string, string>, said?: string[], next: string }

/** Writes it, or shows it with --plan. */
function written(input: Input, { name, component, resources, files = new Map(), said = [], next }: New): Output {
  const { folder, file, text, app } = appHere(), paths = [...files.keys()]
  const mine = component ? blockOf(name, component) : [], stores = Object.entries(resources).map(([one, about]) => blockOf(one, about))
  let after = mine.length ? addBlock(text, 'components', mine) : text
  for (const store of stores) after = addBlock(after, 'resources', store)
  const cost = costLine(app, readApp(after)), body = { file, part: mine.length ? 'components' : 'resources', name, block: [...mine, ...stores.flat()].join('\n'), files: paths, written: !input.plan }
  if (input.plan) return { body, lines: [...said, 'This would come into app.yaml:', ...body.block.split('\n').map(l => `+   ${l}`), ...(paths.length ? [`And these files: ${paths.join(', ')}`] : []), ...cost, 'Nothing was changed.'] }

  writeFileSync(file, after)
  writeAll(folder, files)
  const line = after.split('\n').findIndex(l => l.trimStart().startsWith(`${name}:`)) + 1, others = Object.keys(resources).filter(one => one !== name)
  return { body, lines: [...said, `Written into app.yaml, line ${line}${others.length ? `, with ${list(others)} below resources` : ''}.`, ...(paths.length ? [`Its starter code: ${paths.join(', ')}`] : []), ...cost, next] }
}

async function topicFor(input: Input, resources: Record<string, { type: string }>): Promise<string> {
  const topics = Object.keys(resources).filter(name => resources[name].type === 'topic')
  if (input.flags.topic) return input.flags.topic
  if (topics.length === 1) return topics[0]
  if (!topics.length) throw yours('A worker waits for messages, and this app has no topic yet.', 'Add one first, called after what happened: pave app add refund-asked --type topic')
  if (!input.asks) throw yours(`--topic is missing. Which messages start its work: ${list(topics, 'or')}?`)
  return await choose('Which messages start its work?', topics)
}
