// pave app add: one new block in app.yaml, on this laptop. Nobody else is asked.
import { readFileSync, writeFileSync } from 'node:fs'
import { addBlock, appHere } from '../app-file.ts'
import { inWords, nextInWords } from '../clock.ts'
import type { Input, Output } from '../commands.ts'
import { yours } from '../ends.ts'
import { choose, line, need } from '../questions.ts'
import { list } from '../say.ts'

const starts = { 'another program': 'api', 'a person in a browser': 'web', 'a message': 'worker', 'the clock': 'job', 'one of us': 'job' }
const kept = ['database', 'files']
const quoted = (text: string) => /[:#{}[\],&*?|<>=!%@`"'\\]|^\s|\s$|^-|^$/.test(text) ? JSON.stringify(text) : text

/** Who starts the work? One question tells the four types apart. */
export async function whichType(input: Input): Promise<string> {
  if (input.flags.type) return input.flags.type
  if (!input.asks) throw yours('--type is missing. Who starts the work?', 'Another program: api. A person in a browser: web. A message: worker. The clock or one of us: job.')
  return starts[await choose('Who starts the work?', Object.keys(starts)) as keyof typeof starts]
}

export async function add(input: Input): Promise<Output> {
  const { file, text, app } = appHere()
  const type = await whichType(input)
  const name = input.args.name ?? (input.asks ? await line('What is its name?') : undefined)
  if (!name) throw yours('What is its name?', 'For example: pave app add db --type database')
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name) || name.length > 20) throw yours(`${name}: use lower case, digits and hyphens, at most 20.`, undefined, { page: 'https://pavedroads.dev/no/name-does-not-fit/' })
  if (app.components?.[name] || app.resources?.[name]) throw yours(`${name} stands in app.yaml already.`, 'Take another name, or change it there.')

  const said: string[] = [], part = [...kept, 'topic'].includes(type) ? 'resources' : 'components'
  const block = [`${name}:`, `  type: ${type}`]
  if (type === 'job') {
    const schedule = await need(input, 'schedule', 'When does it run? Five fields of cron, or: by hand')
    if (schedule === 'by hand') said.push('It runs when somebody starts it: pave app start')
    else said.push(`${inWords(schedule)}. Next run: ${nextInWords(schedule)}`)
    block.push(`  schedule: ${schedule === 'by hand' ? schedule : JSON.stringify(schedule)}`)
  }
  if (type === 'worker') block.push(`  uses: [${await topicFor(input, app.resources ?? {})}]`)
  if (kept.includes(type)) {
    block.push(`  purpose: ${quoted(await need(input, 'purpose', 'Why does it exist?'))}`)
    block.push(`  keep: ${await need(input, 'keep', 'How long do we keep what is in it?')}`)
  }

  const after = addBlock(text, part, block)
  if (!input.plan) writeFileSync(file, after)
  const next = part === 'resources' ? `Now add ${name} to uses of the component that needs it.` : `Now write its code. It starts with: ${name}`
  return {
    body: { file, part, name, block: block.join('\n'), written: !input.plan },
    lines: [...said, ...(input.plan ? ['This would come into app.yaml:', ...block.map(l => `+   ${l}`), 'Nothing was changed.'] : [`Written into app.yaml, line ${lineOf(readFileSync(file, 'utf8'), name)}.`, `${next} Then: pave app check`])],
  }
}

async function topicFor(input: Input, resources: Record<string, { type: string }>): Promise<string> {
  const topics = Object.keys(resources).filter(name => resources[name].type === 'topic')
  if (input.flags.topic) return input.flags.topic
  if (topics.length === 1) return topics[0]
  if (!topics.length) throw yours('A worker waits for messages, and this app has no topic yet.', 'Add one first, called after what happened: pave app add refund-asked --type topic')
  if (!input.asks) throw yours(`--topic is missing. Which messages start its work: ${list(topics, 'or')}?`)
  return await choose('Which messages start its work?', topics)
}

const lineOf = (text: string, name: string) => text.split('\n').findIndex(l => l.trimStart().startsWith(`${name}:`)) + 1
