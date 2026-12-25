# Every command

`pave` is the one command for everything a team does with the platform. A thing, then what to do: if you can guess one, you can guess the next. `pave --help` shows what your role can do, and `pave app create --help` tells more about one command.

<!-- Made by command/pages.ts from command/commands.ts. Change it there. -->

| At the end | Meaning |
|---|---|
| 0 | done |
| 3 | fix your input |
| 4 | sign in again |
| 5 | not your role |
| 6 | a rule or a limit says no |
| 9 | the platform failed, it is not you |
| 10 | accepted, not ready yet |

Every command knows `--json`, for scripts: it prints the answer as it came and asks nothing. `--output json` is the same. Every command that asks the platform for a change also knows:

- `--plan` say what would happen, change nothing
- `--wait` wait until it is ready
- `--reason TEXT` goes on the record for ten years: no names of customers

## Your team's apps

### pave app create

A new app, running in development in about ten minutes. It asks what you leave out, shows the plan and waits for your yes. Its repository, and the folder that you get here, have product- and the type in front of the name, such as product-api-refunds. Everywhere else the app is called as you say. For engineers and approvers.

```sh
pave app create refunds --type api
pave app create refunds --type api --plan
```

| | |
|---|---|
| `name` | lower case, digits and hyphens, at most 20. It is for good |
| `--type TYPE` | who starts the work: another program (api), a person in a browser (web), a message (worker), the clock or one of us (job). One of: api, web, worker, job, custom |
| `--language LANGUAGE` | the language of the starter code. Without it: node. One of: node, java |
| `--team TEAM` | who owns it. Needed only when you are in several teams |
| `--purpose TEXT` | what it is for, in one sentence |
| `--tier TIER` | how long it may be down: 4 hours, 1 working day or 3 days. One of: critical, standard, low |
| `--data DATA` | who may look inside: its team, all of us, or anybody. One of: confidential, internal, public |

### pave app add

A component, a database, a topic or files. It writes one block into app.yaml. A component also gets starter code, with a test beside it. What is there already stays as it is.

```sh
pave app add db --type database --purpose "Remembers every refund" --keep "5 years"
pave app add payout-file --type job --schedule "30 2 * * 1-5"
```

| | |
|---|---|
| `name` | the name of the new part |
| `--type TYPE` | leave it out, and pave asks you who starts the work. One of: api, web, worker, job, custom, database, topic, files |
| `--schedule TIMES` | for a job: the five fields of cron in quotes, London time, or: by hand |
| `--topic TOPIC` | for a worker: the topic whose messages start its work |
| `--purpose TEXT` | for a database or files: why it exists |
| `--keep TIME` | for a database or files: how long to keep what is in it, such as 5 years |

### pave app run

The app on your laptop, with test data. It starts a small database of its own in Docker and keeps the data for the next time. Nothing leaves your laptop: tests/stand-ins/&lt;name>.json plays each app and partner that it calls, and each secret gets a made-up value. For each app that may call yours it prints a ready call.

```sh
pave app run
```

| | |
|---|---|
| `--component NAME` | start only this one |
| `--fresh` | forget the data of last time |
| `--stop` | stop the database that still runs, and end |

### pave app check

Will it pass, and what will change? It reads app.yaml in this folder by the same rules as the pull request, and changes nothing. The pull request also reads the other files: stand-ins, tests, links, and whether something private is in them.

```sh
pave app check
```

### pave app list

Every app, and who owns it.

```sh
pave app list
pave app list --team checkout
```

| | |
|---|---|
| `--team TEAM` | only the apps of this team |

### pave app status

Versions, health and cost.

```sh
pave app status refunds
pave app status refunds --wait
```

| | |
|---|---|
| `app` | the app. Leave it out in its own folder |
| `--wait` | wait until everything is ready |

### pave app logs

Lines of one app, with names hidden. For whoever is on call too.

```sh
pave app logs payouts
pave app logs refunds --env staging --since 15m --text error
```

| | |
|---|---|
| `app` | the app, or one part of it: payouts/payout-file |
| `--env PLACE` | which place. Without it: production, or the last place where it runs. One of: development, staging, production |
| `--component NAME` | only this one |
| `--since TIME` | such as 15m, 2h or 1d. Without it: the last hour |
| `--text WORD` | only lines with this word |

### pave app open

Its page in the portal, or its address.

```sh
pave app open refunds
pave app open refunds --env development
```

| | |
|---|---|
| `app` | the app. Leave it out in its own folder |
| `--env PLACE` | open the app itself in this place. One of: development, staging, production |

### pave app start

One run of a job, by hand. What somebody stopped goes on with resume. For whoever is on call too.

```sh
pave app start payouts/payout-file --reason "The bank asked for it again"
pave app start payouts/payout-file --env staging
```

| | |
|---|---|
| `app` | the app and its job: payouts/payout-file |
| `--env PLACE` | which place. Without it: production. One of: development, staging, production |

### pave app pause

Stop a job or an app, and keep it all. One person alone may do it. It stays stopped, also in a new version, until a person types resume. For Security too.

```sh
pave app pause payouts/payout-file --reason "The bank asks us to wait"
```

| | |
|---|---|
| `app` | the app, or one part of it: payouts/payout-file |
| `--env PLACE` | which place. Without it: production. One of: development, staging, production |

### pave app resume

Go on after a pause. For whoever is on call too.

```sh
pave app resume payouts/payout-file
```

| | |
|---|---|
| `app` | the app, or the part that was paused |
| `--env PLACE` | which place. Without it: production. One of: development, staging, production |

### pave app move

To another team. Both teams agree. For engineers and approvers.

```sh
pave app move reports --team checkout --reason "They work on it already"
```

| | |
|---|---|
| `app` | the app |
| `--team TEAM` | who gets it |

### pave app retire

End it, once nobody calls it. It lists what would be lost first. The data stays, locked, for as long as its file asks for. For engineers and approvers.

```sh
pave app retire fees --plan
pave app retire fees
```

| | |
|---|---|
| `app` | the app |

## To customers

### pave release promote

Put it live, or ask for it. It freezes the image and all that will change in production, then tells the people who may say yes. A new version gets more calls only after 200 of them went well. When an app has so few that this takes too long, another approver of your team can let it go on. A tool of ours goes by the name of its repository, such as platform-pave. For engineers and approvers.

```sh
pave release promote refunds
pave release promote refunds --few-calls --reason "A quiet Sunday"
```

| | |
|---|---|
| `app` | the app. Leave it out in its own folder |
| `--few-calls` | let the release that waits for calls go on without them |

### pave release status

How far is it, and what does it wait for?

```sh
pave release status refunds
```

| | |
|---|---|
| `app` | the app. Leave it out in its own folder |
| `--wait` | wait until customers have it |

### pave release list

What ran, and when.

```sh
pave release list refunds
```

| | |
|---|---|
| `app` | the app. Leave it out in its own folder |

### pave release rollback

Go back, no questions. One person alone may do it. It asks for your second factor once more. The database stays as it is. For whoever is on call too.

```sh
pave release rollback refunds
pave release rollback refunds v1.1.0 --reason INC-209
```

| | |
|---|---|
| `app` | the app. Leave it out in its own folder |
| `version` | one of the last two that ran healthy. Without it: the one before |

## A person decides

### pave partner request

May our app call them? Security agrees first. A partner that nobody of ours calls yet needs two things more: what they do for us, and their addresses. For engineers and approvers.

```sh
pave partner request identity-check --app merchant-app --reason "Check a business is real" --sends "name, address, company number"
pave partner request new-bank --app payouts --reason "A second bank for the day when one is down" --sends "business name, account, amount" --purpose "Pays businesses out" --address staging=test.bank.example --address production=api.bank.example
```

| | |
|---|---|
| `partner` | the company, such as identity-check |
| `--app APP` | which app will call them. Leave it out in its own folder |
| `--sends DATA` | what data leaves us, with commas between |
| `--answers` | they may call our app back, such as to say how a payment ended |
| `--purpose TEXT` | only for a new partner: what they do for us |
| `--address PLACE=NAME` | only for a new partner: where we reach them, once for each place |

### pave exception request

May we wait with this rule? For engineers and approvers.

```sh
pave exception request SEC-04 --app payouts --reason "The new library breaks our file" --protects "Nobody can call the job" --until 2027-01-20
```

| | |
|---|---|
| `rule` | the rule, such as SEC-04 |
| `--app APP` | which app. Leave it out in its own folder |
| `--protects TEXT` | what protects us meanwhile |
| `--until DAY` | the last day, such as 2027-01-20 |

### pave access request

May I look inside for an hour? In production somebody else has to agree. Every word that you type inside is recorded, and it closes by itself. For whoever is on call too.

```sh
pave access request refunds --reason "INC-209, stuck refunds"
```

| | |
|---|---|
| `app` | the app. Leave it out in its own folder |
| `--env PLACE` | Without it: production. One of: development, staging, production |
| `--minutes MINUTES` | 5 to 60. Without it: 60 |

### pave approve

Yes, to anything that waits. It opens the page where you read all that changes and touch your key. No command can say yes for you. For everybody of ours.

```sh
pave approve R-1077
```

| | |
|---|---|
| `record` | the number of the ask, such as R-1077 |

### pave refuse

No, with a reason. For everybody of ours.

```sh
pave refuse R-1077
pave refuse R-1077 --take-back
pave refuse R-1077 --not-me
```

| | |
|---|---|
| `record` | the number of the ask, such as R-1077 |
| `--take-back` | you asked for it, and you don't want it any more |
| `--not-me` | it names you, and you did not do it. It stops at once, and Security is told |

## Your people, board and wiki

### pave team create

A new team, from one file. You lead it. For everybody of ours.

```sh
pave team create merchants --buddy checkout
```

| | |
|---|---|
| `team` | its name: lower case, digits and hyphens |
| `--buddy TEAM` | the team that reads for you while you are alone |
| `--purpose TEXT` | what the team is for, in one sentence |

### pave team add

A person, by GitHub name. For approvers.

```sh
pave team add owen-price --role engineer
```

| | |
|---|---|
| `person` | their name on GitHub |
| `--team TEAM` | Needed only when you are in several teams |
| `--role ROLE` | what they do in the team. Without it: engineer. One of: engineer, approver, product, platform, security |

### pave team move

A person to another team. For engineers and approvers.

```sh
pave team move owen-price --team settlement
```

| | |
|---|---|
| `person` | their name on GitHub |
| `--team TEAM` | where they go |

### pave team remove

Somebody leaves us for good. Their account goes too, and every door is closed within five minutes. To another team they go with pave team move. For engineers and approvers.

```sh
pave team remove owen-price
```

| | |
|---|---|
| `person` | their name on GitHub |
| `--team TEAM` | Needed only when you are in several teams |

### pave team away

Somebody is away, or back again. Every door is closed while they are away, and their place in the team is kept. Everybody can say it for themselves. For somebody else a second person has to agree.

```sh
pave team away --until 2027-01-04
pave team away --back
```

| | |
|---|---|
| `person` | their name on GitHub. Without it: you |
| `--until DAY` | the first day back, such as 2027-01-04 |
| `--back` | here again |
| `--team TEAM` | Needed only when you are in several teams |

### pave team status

Who is in, and who has not accepted yet.

```sh
pave team status checkout
```

| | |
|---|---|
| `team` | the team. Without it: yours |

### pave team open

The board, or the wiki.

```sh
pave team open
pave team open checkout --wiki
```

| | |
|---|---|
| `team` | the team. Without it: yours |
| `--wiki` | the wiki, not the board |

### pave team retire

End it, once it has no apps. For engineers and approvers.

```sh
pave team retire merchants
```

| | |
|---|---|
| `team` | the team |

## Secrets

### pave secret set

Store a value. Nobody sees it again. You type the value and see nothing. It is sealed on this computer, and only the place it goes to can open it. A script gives the value through standard input, never on the command line. In production somebody else has to agree. For engineers and approvers.

```sh
pave secret set refunds/CARD_PROCESSOR_KEY --env staging
printf %s "$KEY" | pave secret set refunds/CARD_PROCESSOR_KEY --env staging
```

| | |
|---|---|
| `secret` | the app and the name from app.yaml: refunds/CARD_PROCESSOR_KEY |
| `--env PLACE` | which place. One of: development, staging, production |
| `--component NAME` | needed only when several components list this name |

### pave secret list

Names only: where each is set, and since when. For engineers and approvers.

```sh
pave secret list refunds
```

| | |
|---|---|
| `app` | the app. Leave it out in its own folder |

## Agents

### pave agent list

Which team has one, and what it may do.

```sh
pave agent list
```

### pave agent pause

Stop an agent at once, or all of them. One person alone may do it. Only a team that uses the agent, and Security, may say --serious. For everybody of ours.

```sh
pave agent pause upkeep --reason "Too many pull requests"
pave agent pause all --reason INC-231
pave agent pause upkeep --serious --reason "It merged a change that nobody asked for"
```

| | |
|---|---|
| `agent` | its name, or all |
| `--serious` | it made a serious mistake: in no team it does this kind of work alone any more |

### pave agent resume

Let it go on, after a yes from a second person. For everybody of ours.

```sh
pave agent resume upkeep
```

| | |
|---|---|
| `agent` | its name, or all |

## You

### pave login

Sign in with the browser, once a day.

```sh
pave login
pave login --code
```

| | |
|---|---|
| `--code` | show a code for a browser on another computer. Over SSH it does so by itself |
| `--github` | go straight to GitHub |

### pave logout

Sign out on this computer.

```sh
pave logout
```

### pave whoami

My team, my roles, until when.

```sh
pave whoami
```

### pave doctor

Is this laptop ready? It looks at your side: the command, your sign-in, the tools that this repository needs, and whether the platform answers. It changes nothing.

```sh
pave doctor
```

### pave todo

What waits for me?

```sh
pave todo
```

### pave why

Who asked, who agreed, what it costs.

```sh
pave why refunds/db
pave why R-1077
```

| | |
|---|---|
| `thing` | an app, a part of it or a run record: refunds, refunds/db, R-1077 |
| `--env PLACE` | Without it: production. One of: development, staging, production |

### pave completion

The Tab key knows every command. It prints a few lines for your shell. The page of each shell says where they go.

```sh
pave completion zsh > ~/.zfunc/_pave
pave completion bash > ~/.local/share/bash-completion/completions/pave
pave completion fish > ~/.config/fish/completions/pave.fish
```

| | |
|---|---|
| `shell` | bash, zsh or fish |
