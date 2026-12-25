// All commands on one page. Help, completion and the page in docs/ are made from this list, so a command that is not here does not exist.

/** many: it can stand there more than once. */
export type Flag = { name: string, value?: string, words?: readonly string[], what: string, many?: true }
export type Arg = { name: string, what: string, optional?: true, next?: 'apps' | 'agents' | 'records' }
export type Input = {
  args: Record<string, string | undefined>
  flags: Record<string, string | undefined>
  /** Only say what would happen. */
  plan: boolean
  /** Wait until it is ready. */
  wait: boolean
  /** For a script: ask nothing, print the answer as it came. */
  json: boolean
  /** May we ask the person something? */
  asks: boolean
  /** Prints a line now, while the command still works. Silent with --json. */
  say: (line: string) => void
}
/** What a command ends with: the answer for a script, and the same in words for a person. */
export type Output = { body: unknown, lines: string[], exit?: 0 | 3 | 6 | 9 | 10 }
export type Who = 'everybody' | 'everybody of ours' | 'approvers' | 'engineers and approvers' | 'whoever is on call too' | 'Security too'
export type Command = {
  words: string
  args?: Arg[]
  flags?: Flag[]
  /** One line, as on the page of all commands. */
  says: string
  /** What somebody has to know who does it for the first time. */
  more?: string
  example: string
  /** 'pave': asks Pave for a change. 'here': changes a file in this folder. */
  changes?: 'pave' | 'here'
  who?: Who
  /** Pave has no call for it yet. The command asks all the same, and its help and its page say so. */
  notYet?: true
  run: () => Promise<(input: Input) => Promise<Output>>
}

export const places = ['development', 'staging', 'production'] as const
const app: Arg = { name: 'app', what: 'the app. Leave it out in its own folder', optional: true, next: 'apps' }
const env = (what: string): Flag => ({ name: 'env', value: 'PLACE', words: places, what })
const team = (what: string): Flag => ({ name: 'team', value: 'TEAM', what })
const type: Flag = { name: 'type', value: 'TYPE', words: ['api', 'web', 'worker', 'job', 'custom'], what: 'who starts the work: another program (api), a person in a browser (web), a message (worker), the clock or one of us (job)' }

const you = () => import('./do/you.ts')
const apps = () => import('./do/app.ts')
const teams = () => import('./do/team.ts')
const releases = () => import('./do/release.ts')
const people = () => import('./do/decide.ts')
const secrets = () => import('./do/secret.ts')
const agents = () => import('./do/agent.ts')

export const commands: Command[] = [
  // ---- your team's apps
  {
    words: 'app create', says: 'a new app, running in development in about ten minutes', changes: 'pave', who: 'engineers and approvers',
    args: [{ name: 'name', what: 'lower case, digits and hyphens, at most 20. It is for good', optional: true }],
    flags: [type, { name: 'language', value: 'LANGUAGE', words: ['node', 'java'], what: 'the language of the starter code. Without it: node' }, team('who owns it. Needed only when you are in several teams'),
      { name: 'purpose', value: 'TEXT', what: 'what it is for, in one sentence' }, { name: 'tier', value: 'TIER', words: ['critical', 'standard', 'low'], what: 'how long it may be down: 4 hours, 1 working day or 3 days' },
      { name: 'data', value: 'DATA', words: ['confidential', 'internal', 'public'], what: 'who may look inside: its team, all of us, or anybody' }],
    more: 'It asks what you leave out, shows the plan and waits for your yes. Its repository, and the folder that you get here, have product- and the type in front of the name, such as product-api-refunds. Everywhere else the app is called as you say.',
    example: 'pave app create refunds --type api\npave app create refunds --type api --plan', run: async () => (await apps()).create,
  },
  {
    words: 'app add', says: 'a component, a database, a topic or files', changes: 'here', who: 'everybody',
    args: [{ name: 'name', what: 'the name of the new part', optional: true }],
    flags: [{ name: 'type', value: 'TYPE', words: ['api', 'web', 'worker', 'job', 'custom', 'database', 'topic', 'files'], what: 'leave it out, and pave asks you who starts the work' },
      { name: 'schedule', value: 'TIMES', what: 'for a job: the five fields of cron in quotes, London time, or: by hand' }, { name: 'topic', value: 'TOPIC', what: 'for a worker: the topic whose messages start its work' },
      { name: 'purpose', value: 'TEXT', what: 'for a database or files: why it exists' }, { name: 'keep', value: 'TIME', what: 'for a database or files: how long to keep what is in it, such as 5 years' }],
    more: 'It writes one block into app.yaml. A component also gets starter code, with a test beside it. What is there already stays as it is.',
    example: 'pave app add db --type database --purpose "Remembers every refund" --keep "5 years"\npave app add payout-file --type job --schedule "30 2 * * 1-5"', run: async () => (await import('./do/add.ts')).add,
  },
  {
    words: 'app run', says: 'the app on your laptop, with test data', who: 'everybody',
    flags: [{ name: 'component', value: 'NAME', what: 'start only this one' }, { name: 'fresh', what: 'forget the data of last time' }, { name: 'stop', what: 'stop the database that still runs, and end' }],
    more: 'It starts a small database of its own in Docker and keeps the data for the next time. Nothing leaves your laptop: tests/stand-ins/<name>.json plays each app and partner that it calls, and each secret gets a made-up value. For each app that may call yours it prints a ready call.',
    example: 'pave app run', run: async () => (await import('./do/run.ts')).run,
  },
  {
    words: 'app check', says: 'will it pass, and what will change?', who: 'everybody',
    flags: [], more: 'It reads app.yaml in this folder by the same rules as the pull request, and changes nothing. The pull request also reads the other files: stand-ins, tests, links, and whether something private is in them.',
    example: 'pave app check', run: async () => (await import('./do/check.ts')).check,
  },
  { words: 'app list', says: 'every app, and who owns it', who: 'everybody', flags: [team('only the apps of this team')], example: 'pave app list\npave app list --team checkout', run: async () => (await apps()).list },
  {
    words: 'app status', says: 'versions, health and cost', who: 'everybody', args: [app], flags: [{ name: 'wait', what: 'wait until everything is ready' }],
    example: 'pave app status refunds\npave app status refunds --wait', run: async () => (await apps()).status,
  },
  {
    words: 'app logs', says: 'lines of one app, with names hidden', who: 'whoever is on call too', args: [{ name: 'app', what: 'the app, or one part of it: payouts/payout-file', next: 'apps' }],
    flags: [env('which place. Without it: production, or the last place where it runs'), { name: 'component', value: 'NAME', what: 'only this one' }, { name: 'since', value: 'TIME', what: 'such as 15m, 2h or 1d. Without it: the last hour' }, { name: 'text', value: 'WORD', what: 'only lines with this word' }],
    example: 'pave app logs payouts\npave app logs refunds --env staging --since 15m --text error', run: async () => (await apps()).logs,
  },
  { words: 'app open', says: 'its page in the portal, or its address', who: 'everybody', args: [app], flags: [env('open the app itself in this place')], example: 'pave app open refunds\npave app open refunds --env development', run: async () => (await apps()).open },
  {
    words: 'app start', says: 'one run of a job, by hand', changes: 'pave', who: 'whoever is on call too', args: [{ name: 'app', what: 'the app and its job: payouts/payout-file', next: 'apps' }],
    flags: [env('which place. Without it: production')], more: 'What somebody stopped goes on with resume.',
    example: 'pave app start payouts/payout-file --reason "The bank asked for it again"\npave app start payouts/payout-file --env staging', run: async () => (await apps()).start,
  },
  {
    words: 'app pause', says: 'stop a job or an app, and keep it all', changes: 'pave', who: 'Security too', args: [{ name: 'app', what: 'the app, or one part of it: payouts/payout-file', next: 'apps' }],
    flags: [env('which place. Without it: production')],
    more: 'One person alone may do it. It stays stopped, also in a new version, until a person types resume.', example: 'pave app pause payouts/payout-file --reason "The bank asks us to wait"', run: async () => (await apps()).pause,
  },
  { words: 'app resume', says: 'go on after a pause', changes: 'pave', who: 'whoever is on call too', args: [{ name: 'app', what: 'the app, or the part that was paused', next: 'apps' }], flags: [env('which place. Without it: production')], example: 'pave app resume payouts/payout-file', run: async () => (await apps()).resume },
  { words: 'app move', says: 'to another team. Both teams agree', changes: 'pave', who: 'engineers and approvers', args: [{ name: 'app', what: 'the app', next: 'apps' }], flags: [team('who gets it')], example: 'pave app move reports --team checkout --reason "They work on it already"', run: async () => (await apps()).move },
  {
    words: 'app retire', says: 'end it, once nobody calls it', changes: 'pave', who: 'engineers and approvers', args: [{ name: 'app', what: 'the app', next: 'apps' }],
    more: 'It lists what would be lost first. The data stays, locked, for as long as its file asks for.', example: 'pave app retire fees --plan\npave app retire fees', run: async () => (await apps()).retire,
  },

  // ---- to customers
  {
    words: 'release promote', says: 'put it live, or ask for it', changes: 'pave', who: 'engineers and approvers', args: [app], flags: [{ name: 'few-calls', what: 'let the release that waits for calls go on without them' }],
    more: 'It freezes the image and all that will change in production, then tells the people who may say yes. A new version gets more calls only after 200 of them went well. When an app has so few that this takes too long, another approver of your team can let it go on. A tool of ours goes by the name of its repository, such as platform-pave.',
    example: 'pave release promote refunds\npave release promote refunds --few-calls --reason "A quiet Sunday"', run: async () => (await releases()).promote,
  },
  { words: 'release status', says: 'how far is it, and what does it wait for?', who: 'everybody', args: [app], flags: [{ name: 'wait', what: 'wait until customers have it' }], example: 'pave release status refunds', run: async () => (await releases()).status },
  { words: 'release list', says: 'what ran, and when', who: 'everybody', args: [app], example: 'pave release list refunds', run: async () => (await releases()).list },
  {
    words: 'release rollback', says: 'go back, no questions', changes: 'pave', who: 'whoever is on call too', args: [app, { name: 'version', what: 'one of the last two that ran healthy. Without it: the one before', optional: true }],
    more: 'One person alone may do it. It asks for your second factor once more. The database stays as it is.', example: 'pave release rollback refunds\npave release rollback refunds v1.1.0 --reason INC-209', run: async () => (await releases()).rollback,
  },

  // ---- a person decides
  {
    words: 'partner request', says: 'may our app call them?', changes: 'pave', who: 'engineers and approvers', args: [{ name: 'partner', what: 'the company, such as identity-check' }],
    flags: [{ name: 'app', value: 'APP', what: 'which app will call them. Leave it out in its own folder' }, { name: 'sends', value: 'DATA', what: 'what data leaves us, with commas between' }, { name: 'answers', what: 'they may call our app back, such as to say how a payment ended' },
      { name: 'purpose', value: 'TEXT', what: 'only for a new partner: what they do for us' }, { name: 'address', value: 'PLACE=NAME', many: true, what: 'only for a new partner: where we reach them, once for each place' }],
    more: 'Security agrees first. A partner that nobody of ours calls yet needs two things more: what they do for us, and their addresses.',
    example: 'pave partner request identity-check --app merchant-app --reason "Check a business is real" --sends "name, address, company number"\npave partner request new-bank --app payouts --reason "A second bank for the day when one is down" --sends "business name, account, amount" --purpose "Pays businesses out" --address staging=test.bank.example --address production=api.bank.example', run: async () => (await people()).partner,
  },
  {
    words: 'exception request', says: 'may we wait with this rule?', changes: 'pave', who: 'engineers and approvers', args: [{ name: 'rule', what: 'the rule, such as SEC-04' }],
    flags: [{ name: 'app', value: 'APP', what: 'which app. Leave it out in its own folder' }, { name: 'protects', value: 'TEXT', what: 'what protects us meanwhile' }, { name: 'until', value: 'DAY', what: 'the last day, such as 2027-01-20' }],
    example: 'pave exception request SEC-04 --app payouts --reason "The new library breaks our file" --protects "Nobody can call the job" --until 2027-01-20', run: async () => (await people()).exception,
  },
  {
    words: 'access request', says: 'may I look inside for an hour?', changes: 'pave', who: 'whoever is on call too', args: [app],
    flags: [env('Without it: production'), { name: 'minutes', value: 'MINUTES', what: '5 to 60. Without it: 60' }],
    more: 'In production somebody else has to agree. Every word that you type inside is recorded, and it closes by itself.', example: 'pave access request refunds --reason "INC-209, stuck refunds"', run: async () => (await people()).access,
  },
  { words: 'approve', says: 'yes, to anything that waits', who: 'everybody of ours', args: [{ name: 'record', what: 'the number of the ask, such as R-1077', next: 'records' }], more: 'It opens the page where you read all that changes and touch your key. No command can say yes for you.', example: 'pave approve R-1077', run: async () => (await people()).approve },
  {
    words: 'refuse', says: 'no, with a reason', who: 'everybody of ours', args: [{ name: 'record', what: 'the number of the ask, such as R-1077', next: 'records' }],
    flags: [{ name: 'take-back', what: 'you asked for it, and you don\'t want it any more' }, { name: 'not-me', what: 'it names you, and you did not do it. It stops at once, and Security is told' }], example: 'pave refuse R-1077\npave refuse R-1077 --take-back\npave refuse R-1077 --not-me', run: async () => (await people()).refuse,
  },

  // ---- your people, board and wiki
  {
    words: 'team create', says: 'a new team, from one file. You lead it', changes: 'pave', who: 'everybody of ours', args: [{ name: 'team', what: 'its name: lower case, digits and hyphens' }],
    flags: [{ name: 'buddy', value: 'TEAM', what: 'the team that reads for you while you are alone' }, { name: 'purpose', value: 'TEXT', what: 'what the team is for, in one sentence' }],
    example: 'pave team create merchants --buddy checkout', run: async () => (await teams()).create,
  },
  {
    words: 'team add', says: 'a person, by GitHub name', changes: 'pave', who: 'approvers', args: [{ name: 'person', what: 'their name on GitHub' }],
    flags: [team('Needed only when you are in several teams'), { name: 'role', value: 'ROLE', words: ['engineer', 'approver', 'product', 'platform', 'security'], what: 'what they do in the team. Without it: engineer' }],
    example: 'pave team add owen-price --role engineer', run: async () => (await teams()).add,
  },
  { words: 'team move', says: 'a person to another team', changes: 'pave', who: 'engineers and approvers', args: [{ name: 'person', what: 'their name on GitHub' }], flags: [team('where they go')], example: 'pave team move owen-price --team settlement', run: async () => (await teams()).move },
  { words: 'team remove', says: 'somebody leaves us for good', changes: 'pave', who: 'engineers and approvers', args: [{ name: 'person', what: 'their name on GitHub' }], flags: [team('Needed only when you are in several teams')], more: 'Their account goes too, and every door is closed within five minutes. To another team they go with pave team move.', example: 'pave team remove owen-price', run: async () => (await teams()).remove },
  {
    words: 'team away', says: 'somebody is away, or back again', changes: 'pave', who: 'everybody', args: [{ name: 'person', what: 'their name on GitHub. Without it: you', optional: true }],
    flags: [{ name: 'until', value: 'DAY', what: 'the first day back, such as 2027-01-04' }, { name: 'back', what: 'here again' }, team('Needed only when you are in several teams')],
    more: 'Every door is closed while they are away, and their place in the team is kept. Everybody can say it for themselves. For somebody else a second person has to agree.',
    example: 'pave team away --until 2027-01-04\npave team away --back', run: async () => (await teams()).away,
  },
  { words: 'team status', says: 'who is in, and who has not accepted yet', who: 'everybody', args: [{ name: 'team', what: 'the team. Without it: yours', optional: true }], example: 'pave team status checkout', run: async () => (await teams()).status },
  { words: 'team open', says: 'the board, or the wiki', who: 'everybody', args: [{ name: 'team', what: 'the team. Without it: yours', optional: true }], flags: [{ name: 'wiki', what: 'the wiki, not the board' }], example: 'pave team open\npave team open checkout --wiki', run: async () => (await teams()).open },
  { words: 'team retire', says: 'end it, once it has no apps', changes: 'pave', who: 'engineers and approvers', args: [{ name: 'team', what: 'the team' }], example: 'pave team retire merchants', run: async () => (await teams()).retire },

  // ---- secrets and agents
  {
    words: 'secret set', says: 'store a value. Nobody sees it again', changes: 'pave', who: 'engineers and approvers', args: [{ name: 'secret', what: 'the app and the name from app.yaml: refunds/CARD_PROCESSOR_KEY' }],
    flags: [env('which place'), { name: 'component', value: 'NAME', what: 'needed only when several components list this name' }],
    more: 'You type the value and see nothing. It is sealed on this computer, and only the place it goes to can open it. A script gives the value through standard input, never on the command line. In production somebody else has to agree.',
    example: 'pave secret set refunds/CARD_PROCESSOR_KEY --env staging\nprintf %s "$KEY" | pave secret set refunds/CARD_PROCESSOR_KEY --env staging', run: async () => (await secrets()).set,
  },
  { words: 'secret list', says: 'names only: where each is set, and since when', who: 'engineers and approvers', args: [app], example: 'pave secret list refunds', run: async () => (await secrets()).list },
  { words: 'agent list', says: 'which team has one, and what it may do', who: 'everybody', example: 'pave agent list', run: async () => (await agents()).list },
  { words: 'agent pause', says: 'stop an agent at once, or all of them', changes: 'pave', who: 'everybody of ours', args: [{ name: 'agent', what: 'its name, or all', next: 'agents' }],
    flags: [{ name: 'serious', what: 'it made a serious mistake: in no team it does this kind of work alone any more' }],
    more: 'One person alone may do it. Only a team that uses the agent, and Security, may say --serious.',
    example: 'pave agent pause upkeep --reason "Too many pull requests"\npave agent pause all --reason INC-231\npave agent pause upkeep --serious --reason "It merged a change that nobody asked for"', run: async () => (await agents()).pause },
  { words: 'agent resume', says: 'let it go on, after a yes from a second person', changes: 'pave', who: 'everybody of ours', args: [{ name: 'agent', what: 'its name, or all', next: 'agents' }], example: 'pave agent resume upkeep', run: async () => (await agents()).resume },

  // ---- you
  {
    words: 'login', says: 'sign in with the browser, once a day', who: 'everybody',
    flags: [{ name: 'code', what: 'show a code for a browser on another computer. Over SSH it does so by itself' }, { name: 'github', what: 'go straight to GitHub' }], example: 'pave login\npave login --code', run: async () => (await you()).login,
  },
  { words: 'logout', says: 'sign out on this computer', who: 'everybody', example: 'pave logout', run: async () => (await you()).logout },
  { words: 'whoami', says: 'my team, my roles, until when', who: 'everybody', example: 'pave whoami', run: async () => (await you()).whoami },
  { words: 'doctor', says: 'is this laptop ready?', who: 'everybody', more: 'It looks at your side: the command, your sign-in, the tools that this repository needs, and whether the platform answers. It changes nothing.', example: 'pave doctor', run: async () => (await import('./do/doctor.ts')).doctor },
  { words: 'todo', says: 'what waits for me?', who: 'everybody', example: 'pave todo', run: async () => (await you()).todo },
  {
    words: 'why', says: 'who asked, who agreed, what it costs', who: 'everybody', args: [{ name: 'thing', what: 'an app, a part of it or a run record: refunds, refunds/db, R-1077', next: 'apps' }], flags: [env('Without it: production')],
    example: 'pave why refunds/db\npave why R-1077', run: async () => (await you()).why,
  },
  { words: 'completion', says: 'the Tab key knows every command', who: 'everybody', args: [{ name: 'shell', what: 'bash, zsh or fish' }], more: 'It prints a few lines for your shell. The page of each shell says where they go.', example: 'pave completion zsh > ~/.zfunc/_pave\npave completion bash > ~/.local/share/bash-completion/completions/pave\npave completion fish > ~/.config/fish/completions/pave.fish', run: async () => (await import('./complete.ts')).completion },
]

/** The words that need a second word: app, release, partner and so on. */
export const nouns = [...new Set(commands.filter(c => c.words.includes(' ')).map(c => c.words.split(' ')[0]))]

const always: Flag[] = [{ name: 'output', value: 'FORMAT', what: '' }, { name: 'reason', value: 'TEXT', what: '' }]
/** Does any command know this flag, and does it take a value? */
export const everyFlag = (name: string) => [...always, ...commands.flatMap(c => c.flags ?? [])].find(f => f.name === name)
