# Pave

The front door of Paved Roads. A team starts an app, changes it, brings it to every customer and goes back, without waiting for another team. Pave asks for a yes where one is needed, and can never give one itself.

Paved Roads is an invented payments firm on a real platform. Everything here is public.

## Who it is for

- **Teams** use the command `pave` or the portal. Both ask the same API.
- **Platform** runs the three programs in this repository and changes them here.

## What is in it

| Folder | What | Where it runs |
|---|---|---|
| `api/` | Pave's API: asks, records, GitHub, the clock | cluster `platform` |
| `cells/` | the cell maker: turns the files of [`deployments`](https://github.com/pavedroads/deployments) into objects of OpenRiti | cluster `platform` |
| `releases/` | the release controller: moves the calls to a new version, and back | cluster `platform` |
| `tables/` | makes the tables of the database before the API starts, as its administrator | cluster `platform` |
| `command/` | the command `pave` | your laptop |
| `portal/` | our pages in the portal of OpenRiti | cluster `platform` |
| `docs/` | how to use the command: [`start.md`](docs/start.md) for your first day, [`README.md`](docs/README.md) for the rest | |
| `test/` | stand-ins for GitHub and the others, for the tests of every folder | nowhere |
| `openspec/` | what Pave promises, and why it is built like this | |

`api`, `cells`, `releases` and `tables` share one image. `main.ts` starts the one that its only argument names. Each of them begins in its own `main.ts`.

`npm run build` puts what the image holds into `build/`, and the command for Linux, Mac and Windows into `release/`. The Dockerfile only copies, because the [shared build](https://github.com/pavedroads/workflows/blob/main/docs/lock.md) signs no other. `node build.ts images` leaves the command out and takes a second:

```
node build.ts images && docker build -t pave . && docker run --rm pave cells
```

Outside a cluster it says what it misses. Ctrl C stops it.

## Try it in five minutes

You need Node 26, and Docker for one small database that the tests of `api/` start and stop.

```
npm ci --ignore-scripts
npm run check
```

That checks the types and runs every test. No test needs a cluster or GitHub.

To see what the cell maker makes of a cell file, give it a folder with `apps/`, `partners/` and `types/`:

```
node cells/show.ts FOLDER refunds production
```

## How a release moves

A new version starts beside the old one. Once its copies are ready it gets 10 of 100 calls, then 50, then all. Each step takes at least ten minutes and 200 calls. While as many apps release as the clusters can carry, the next one waits and says for whom. When it does worse than the old version, or when no figures arrive for five minutes, every call goes back by itself. One person can go back at any time, without a yes and without GitHub.

When Pave itself is off, the emergency key in [`clusters`](https://github.com/pavedroads/clusters/tree/main/by-hand) goes back inside the cell. Pave hears of it as soon as it runs again, keeps what the person did, and writes it into Git.

The rules stand in [`releases/releases.ts`](releases/releases.ts), and every one of them has a test.

## How to change it

Open a pull request. Say with the label `patch`, `minor` or `major` how big the change is. Our own check has to be green, and somebody else has to agree.

A new package goes into `package.json` with its exact version. Take as few as you can.

What `freeze` in `cells/cells.ts` writes is the content of a release. When you change it, every app gets a new release at the next look, all at the same time. One test holds the mark of an example, so that nobody does this by accident.

## How it is released

Only Pave makes a version, from `main`, after a yes. The image `ghcr.io/pavedroads/pave` is built and signed by the shared build in [`workflows`](https://github.com/pavedroads/workflows), and `clusters` names it by its digest.

## Where the rest is written

- What Pave promises: [`openspec/`](openspec/)
- The files that repositories exchange, the API and the words: [`specs`](https://github.com/pavedroads/specs)
- How people work with it: [`handbook`](https://github.com/pavedroads/handbook)

MIT licence, see [LICENSE](LICENSE).
