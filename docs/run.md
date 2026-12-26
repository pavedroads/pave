# An app on your laptop

```sh
pave app run
```

Type it in the folder of your app. It builds the app and starts each component the way our clusters do, up to the moment when `/health` answers. Then it prints the address. Ctrl+C stops everything.

Nothing you do there reaches anybody else. Your laptop never sees a database or a key of ours.

On Windows it builds with the shell that [Git for Windows](https://gitforwindows.org/) brings along, because the build line of an app is written for `sh`.

`pave` tells each component to listen on `127.0.0.1` only, so nobody else in your network reaches it. The address stands in `LISTEN_ON`, and our starter code reads it there. A program that you wrote without our starter code has to read it too.

## What it keeps

A database, a topic or files from `app.yaml` run in small containers, so you need [Docker](https://docs.docker.com/get-started/get-docker/). Only your own laptop reaches them. What you put in is still there the next time. `pave app run --fresh` begins with nothing. While the app still runs in another terminal, it says so and leaves the data alone.

The app makes its own tables, from the files in `tables/`. If there is a file `tables/test-data.sql`, its data goes into a new database once. Invent every name in it.

## Whom it calls

Other apps and partners are played on your laptop. You write what they answer, one file for each: `tests/stand-ins/payments.json`.

```json
[
  {"method": "POST", "path": "/holds", "answer": {"status": 201, "body": {"id": "h-1", "state": "held"}}},
  {"method": "GET", "path": "/holds/{id}", "answer": {"status": 200, "body": {"id": "h-1", "state": "held"}}}
]
```

The first entry that fits wins, and `{id}` stands for any one word. A page in a browser may ask them too. Without a file each call to that app fails, with a sentence that names the file. The tests of your app can use the same files.

One component of your app may use another one: `uses: [api]` gives it the address in `API_URL`, and its calls carry a pass of your own app, as in our clusters.

## Who calls it

Your app believes only those who show a pass of our cluster. On your laptop there is no cluster, so `pave` makes a key for this one run, and a pass for each app under `openTo`. It prints a ready call:

```
running api http://localhost:8080
  as merchant-app: curl -H @/home/leila/.config/pave/run/refunds/merchant-app http://localhost:8080/
```

The next run has another key, and refuses this pass.

A page that is open to `staff` or to a team hears who sits there, in the line `x-pavedroads-person` of each call. On your laptop that is you, as you are signed in, or `leila-haddad` when you are not.

## Secrets

Each name under `secrets` gets a value that is made up. It begins with `made-up-`, so you know it when you see it. A real key has no place on a laptop.

## Jobs, and one component alone

A job does not wait for its time here. You start it by name, and it runs once:

```sh
pave app run --component payout-file
```

The same flag starts any other component alone. `pave app run --stop` ends what is left when a terminal was closed too early: the programs of the app and its containers. The next `pave app run` does the same first.
