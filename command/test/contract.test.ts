// Every command against the stand-in of `company-specs`, which refuses whatever Pave's API does not know.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { StandIn as Contract } from '@pavedroads/specs/stand-in'
import { agentRoutes } from '../../api/agents-join.ts'
import { reading } from '../../api/read.ts'
import { routes } from '../../api/calls.ts'
import { commands, type Command } from '../commands.ts'
import { platform } from './help.ts'
import { soon } from './words.ts'

/** Who types it, when it is not Leila. The stand-in knows who is in which team. */
const who = (typed: string) => /payouts/.test(typed) ? 'chloe-dubois' : /^agent/.test(typed) ? 'tom-okafor' : /^approve/.test(typed) ? 'sofia-marques' : /^team create|merchant/.test(typed) ? 'ines-carvalho' : 'leila-haddad'
/** What the examples leave out, because at a terminal the command asks for it. */
const more: Record<string, string> = {
  'app create': '--purpose "Tells people what is for lunch" --tier low --data internal', 'app move': '--reason "They work on it already"', 'app retire': '--reason "Nobody calls it"', 'release rollback': '--reason INC-209',
  'team create': '--purpose "Looks after our merchants"', 'team retire': '--reason "Its work goes to Checkout"', 'access request': '--reason "INC-209, stuck refunds"',
}
/** These are not about Pave, or the example company has no such app or team. */
const instead: Record<string, string> = { 'app create refunds --type api': 'app create lunch --type api', 'app move reports --team checkout': 'app move refunds --team settlement', 'app retire fees': 'app retire refunds', 'team create merchants --buddy checkout': 'team create loans --buddy checkout' }
const own = ['login', 'logout', 'completion', 'doctor', 'app add', 'app check', 'app run', 'app open', 'refuse']

/** Does the Pave of this repository have this call too? The stand-in knows the whole contract, also what nobody has built yet. */
const inPave = (method: string, path: string) => [...reading, ...routes, ...agentRoutes].some(([known, form]) => known === method && form.test(path))

const linesOf = (command: Command) => [...new Set(command.example.split('\n').map(line => {
  let typed = line.replace(/^.*\| (?=pave)/, '').replace(/^pave /, '')
  for (const [from, to] of Object.entries(instead)) typed = typed.replace(from, to)
  for (const [name, value] of Object.entries({ ...more })) if (command.words === name) for (const flag of value.match(/--\w+ ("[^"]*"|\S+)/g)!) if (!typed.includes(flag.split(' ')[0])) typed += ` ${flag}`
  return typed.replace(/20\d\d-\d\d-\d\d/, soon)
}))]

test('Every command asks as the contract says, and shows the answer', { concurrency: 8, timeout: 120_000 }, async t => {
  await Promise.all(commands.filter(c => !own.includes(c.words)).map(command => t.test(command.words, async t => {
    const { it, pave } = await platform(t)
    it.contract = new Contract()
    for (const typed of linesOf(command)) {
      it.person = who(typed)
      await pave('login')
      const said = await pave(typed, { input: 'made-up-value', more: { PAVE_LETTERS: undefined } })
      assert.ok([0, 10].includes(said.exit), `pave ${typed} ended with ${said.exit}: ${said.err}`)
      assert.doesNotMatch(said.out, /undefined|null|NaN|\[object/, `pave ${typed}`)
      assert.ok(it.contract.asked.length, `pave ${typed} asked nothing`)
      for (const { method, path } of it.contract.asked) assert.ok(command.notYet || inPave(method, path.split('?')[0]), `pave ${typed} asks ${method} ${path}, and api/ has no such call. Say so with notYet in command/commands.ts`)
      if (command.notYet && it.contract.asked.every(({ method, path }) => inPave(method, path.split('?')[0]))) t.diagnostic(`Pave can do it now: take notYet of ${command.words} out of command/commands.ts, and run node command/pages.ts`)

      const answer = await pave(`${typed} --json`, { input: 'made-up-value', more: { PAVE_LETTERS: undefined } })
      // A script can't show a second factor, so there it ends with 4 where Pave wants one.
      const again = /second factor/.test(said.err)
      assert.equal(answer.exit, again ? 4 : said.exit, `pave ${typed} --json`)
      assert.equal(JSON.parse(answer.out).again, again || undefined)
    }
  })))
})

test('With --plan nothing changes, for every command that changes something', { concurrency: 8, timeout: 120_000 }, async t => {
  await Promise.all(commands.filter(c => c.changes === 'pave' && !own.includes(c.words)).map(command => t.test(command.words, async t => {
    const { it, pave } = await platform(t)
    it.contract = new Contract()
    for (const typed of linesOf(command).filter(typed => !typed.includes('--plan'))) {
      it.person = who(typed)
      await pave('login')
      const said = await pave(`${typed} --plan`, { input: 'made-up-value', more: { PAVE_LETTERS: undefined } })
      assert.equal(said.exit, 0, `pave ${typed} --plan: ${said.err}`)
      assert.match(said.out, /^\+ .+[\s\S]*Nothing was (changed|made)\.$/m, `pave ${typed} --plan`)
      assert.deepEqual(it.contract.asked.filter(ask => ask.method !== 'GET' && !ask.path.includes('plan=yes')).map(ask => ask.path), [], `pave ${typed} --plan`)
    }
  })))
})
