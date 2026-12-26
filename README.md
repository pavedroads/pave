# platform-cli

Pave, the front door of Paved Roads: the command `pave`, the API behind it, our pages in the portal, and the programs that bring a version live. A team starts an app, changes it, brings it to every customer and goes back, without waiting for another team. Pave asks for a yes where one is needed, and can never give one itself. What it promises, and how far it is: [the spec](openspec/changes/build-pave/proposal.md), and [what is done and what is not](openspec/changes/build-pave/tasks.md).

![The command, the portal and the approval machine call Pave's API, which opens and merges changes in platform-deployments. The API, the cell maker and the release controller never call each other. Each writes its own line into a note of the app, and OpenRiti runs what the cell maker writes.](docs/drawings/programs.png)

*Its source is [programs.drawio](docs/drawings/programs.drawio), and [this is how to change it](https://pavedroads.github.io/company-handbook/do/change-a-drawing/).*

The three programs with a thick edge never call each other. They meet in **the note of an app**: one small object in the cluster for each app and each environment, such as `pave-release-refunds-production`. Each of them writes its own lines there, and reads those of the others.

Paved Roads is an invented payments firm on a real platform. Everything here is public.

## Who it is for

- **Teams** use the command `pave` or the portal. Both ask the same API. The command is [one file to download](docs/install.md).
- **Platform** runs the three programs in this repository and changes them here.

## What is in it

| Folder | What | Where it runs |
|---|---|---|
| `api/` | Pave's API: asks, records, GitHub, the clock | cluster `platform` |
| `cells/` | the cell maker: turns the files of [`platform-deployments`](https://github.com/pavedroads/platform-deployments) into objects of OpenRiti | cluster `platform` |
| `releases/` | the release controller: moves the calls to a new version, and back | cluster `platform` |
| `tables/` | makes the tables of the database before the API starts, as its administrator | cluster `platform` |
| `command/` | the command `pave` | your laptop |
| `portal/` | our pages in the portal of OpenRiti | cluster `platform` |
| `docs/` | how to use the command: [`start.md`](docs/start.md) for your first day, [`README.md`](docs/README.md) for the rest | |
| `test/` | stand-ins for GitHub and the others, for the tests of every folder | nowhere |
| `openspec/` | what Pave promises, and why it is built like this | |

An app has one name, `refunds`, and a repository with `product-` and its type in front, `product-api-refunds`. [`api/apps.ts`](api/apps.ts) reads from `company-org/repositories.yaml` which one belongs to which. Every other line asks there.

`api`, `cells`, `releases` and `tables` share one image. `main.ts` starts the one that its only argument names. Each of them begins in its own `main.ts`.

`npm run build` puts what the image holds into `build/`, and the command for Linux, Mac and Windows into `release/`. The Dockerfile only copies, because the [shared build](https://github.com/pavedroads/platform-workflows/blob/main/docs/lock.md) signs no other. `node build.ts images` leaves the command out and takes a second:

```
node build.ts images && docker build -t pave . && docker run --rm pave cells
```

Outside a cluster it says what it misses. Ctrl C stops it.

## Try it in five minutes

You need Node 26, Docker, and GitHub's program [`gh`](https://cli.github.com), 2.72 or newer. No sign-in is needed. Docker runs one small database for the tests of `api/`, which ends by itself ten minutes after the last test.

```
npm ci --ignore-scripts
npm run check
```

That checks the types and runs every test, in one or two minutes. No test needs a cluster or GitHub. A test that hangs is ended after five minutes, so the command always ends.

The tests of `api/` share one small database on your computer. Two runs at the same time disturb each other there: give the second one `TEST_DATABASE=another-name`.

To see what the cell maker makes of a cell file, give it a folder with `apps/`, `partners/` and `types/`. They come from three repositories: [`platform-deployments`](https://github.com/pavedroads/platform-deployments), [`security-guardrails`](https://github.com/pavedroads/security-guardrails) and [`platform-archetypes`](https://github.com/pavedroads/platform-archetypes). With a clone of each beside this one:

```
mkdir ../parts && cp -r ../platform-deployments/apps ../security-guardrails/partners ../platform-archetypes/types ../parts
node cells/show.ts ../parts refunds production
```

## What it can't do yet

- Nothing of ours answers on the internet. With the command alone you can run an app on your laptop, with `pave app run`, but there is no platform to sign in to.
- A message that was put aside can't be sent again from here.
- An app that already has code, and one in Java, were never brought in for real. All five of today are in Node and began with our starter code.
- Nobody has moved an app to another team, or ended one with a database.

## How a release moves

![A new version in production starts without calls, then gets 10 of 100, 50 of 100 and all calls, and is Latest when the old copies have changed too. If it does worse, goes down, or one person asks, every call goes back to the old version at once.](docs/drawings/release.png)

*Its source is [release.drawio](docs/drawings/release.drawio), and [this is how to change it](https://pavedroads.github.io/company-handbook/do/change-a-drawing/).*

A new version starts beside the old one. Once its copies are ready it gets 10 of 100 calls, then 50, then all. Each step takes at least ten minutes and 200 calls. If the calls come too slowly, an approver may let it go on without them. With every call it stays for half an hour before it is Latest. While as many apps release as the clusters can carry, the next one waits and says for whom.

Every call goes back by itself when the new version does worse than the old one, when its programs do not stay up, or when no figures arrive for five minutes. Worse means: at least 3 failed calls and more than twice the old version's share of them, or slower than its goal and more than one and a half times as slow as the old version. That is looked at for the whole step, and for the last five minutes by themselves.

One person can go back at any time, without a yes, without GitHub and without figures. They get the version before, also when the platform changed something about today's version in between.

When Pave itself is off, the emergency key in [`platform-clusters`](https://github.com/pavedroads/platform-clusters/tree/main/by-hand) goes back inside the cell. Pave hears of it as soon as it runs again, keeps what the person did, and writes it into Git.

The rules stand in [`releases/releases.ts`](releases/releases.ts), and every one of them has a test.

## How to change it

Open a pull request. Say with the label `patch`, `minor` or `major` how big the change is. Our own check has to be green. From the day the check `approval` is on, somebody else has to agree too. Until then GitHub asks for the pull request only, and whoever merges looks at the check.

A new package goes into `package.json` with its exact version. Take as few as you can.

What `freeze` in `cells/cells.ts` writes is the content of a release. When you change it, every app gets a new release at the next look, all at the same time. One test holds the mark of an example, so that nobody does this by accident.

## How it is released

A person brought out the first version by hand. Every later one is made by Pave, from `main`, after a yes. The image `ghcr.io/pavedroads/pave` is built and signed by the shared build in [`platform-workflows`](https://github.com/pavedroads/platform-workflows), and `platform-clusters` names it by its digest.

## Where the rest is written

- What Pave promises: [`openspec/`](openspec/)
- The files that repositories exchange, the API and the words: [`company-specs`](https://github.com/pavedroads/company-specs)
- How people work with it: [`company-handbook`](https://github.com/pavedroads/company-handbook)

MIT licence, see [LICENSE](LICENSE).
