# Your first change, live

You start an app, change it, and bring it to every customer. It takes about an hour, and most of that is waiting for machines.

You need [git](https://git-scm.com/downloads) and [Node 26](https://nodejs.org/en/download) on your laptop, and a team. Whoever leads the team adds you with `pave team add your-name-on-github`.

What you type stands behind a `$`. The lines below it are the answer.

## 1. Get the command

It is one file, and nothing else gets installed.

| Your laptop | Type this |
|---|---|
| Linux | `mkdir -p ~/.local/bin && curl -fsSL https://github.com/pavedroads/pave/releases/latest/download/pave-linux-x64.gz \| gunzip > ~/.local/bin/pave && chmod +x ~/.local/bin/pave` |
| Mac | `mkdir -p ~/.local/bin && curl -fsSL https://github.com/pavedroads/pave/releases/latest/download/pave-macos-arm64.gz \| gunzip > ~/.local/bin/pave && chmod +x ~/.local/bin/pave && codesign --force --sign - ~/.local/bin/pave` |
| Windows | `Invoke-WebRequest https://github.com/pavedroads/pave/releases/latest/download/pave-windows-x64.exe -OutFile pave.exe` |

"Command not found"? Then your shell does not look in `~/.local/bin` yet. [Installing](install.md) says how to tell it. No file there yet? Then [start it from its source](install.md#from-the-source).

Now ask whether this laptop is ready:

```console
$ pave doctor
no    sign-in   you are not signed in
ok    git       …

sign-in: Type: pave login

One thing to do on your side.
```

It names each thing that is missing, and what to do about it.

## 2. Sign in

```console
$ pave login
Signed in as Leila Haddad, engineer in checkout, until …
```

Your browser opens, and you sign in there. Once a day is enough. No browser on this computer? Then you see a code, and you type it into a browser anywhere else.

## 3. Start an app

```console
$ pave app create lunch --type api
What is it for? Says what there is for lunch
How much does it matter? critical, standard, low: low
What data does it hold? confidential, internal, public: internal

Plan, from the path "start an app":
+ repository pavedroads/lunch
+ owner checkout (approvers: Sofia, Yuki)
+ pipeline build, tests, scans, signature
+ environments development, staging, production
+ cost about £14 a month
Create it? yes
00:09 accepted, run record R-1042
00:31 repository ready, and copied to ./lunch
04:58 first version built and signed
Running in development after 7 min 46 s
http://lunch.development.…
```

Your app runs, and you have written nothing yet. Open the address at the end: it says what the app is for.

`--type` says who starts the work: another program (`api`), a person in a browser (`web`), a message (`worker`), or the clock (`job`). Leave it out, and `pave` asks you. The name stays for good, so choose it with care.

## 4. Run it on your laptop

```console
$ cd lunch
$ pave app run
running api http://localhost:8080
Stop it with Ctrl+C. The data stays for the next time.
```

It prints an address. Call it from another terminal:

```console
$ curl http://localhost:8080/
{"name":"lunch","purpose":"Says what there is for lunch"}
```

Stop the app with Ctrl+C. More about this: [An app on your laptop](run.md).

## 5. Change it

Let it say what there is today. First the test, at the end of `tests/api.test.ts`:

```ts
test('Somebody is hungry', async t => {
  const { address } = await start(t, 'api')
  const answer = await fetch(`${address}/today`)
  assert.deepEqual(await answer.json(), { today: 'Soup' })
})
```

Then the code. In `src/api.ts`, put this line above the one that begins with `'GET /'`:

```ts
  'GET /today': { action: 'anybody', answer: () => ({ body: { today: 'Soup' } }) },
```

See whether both fit together, and what our rules say:

```console
$ npm ci
$ npm test
$ pave app check
No rule says no. The pull request asks the same of app.yaml, and reads the other files too.
```

## 6. Let somebody read it

```console
$ git switch -c today
$ git add .
$ git commit -m "Say what there is today"
$ git push -u origin today
```

Git prints an address. Open it and create the pull request: say what changes, for whom and why. Our checks run there, and the page gets the address of a preview, so your team can try the change before it is merged.

Somebody else from your team reads it and says yes. Then you merge it. From here the platform goes on alone: it builds the change once, signs it, and brings it to development and then to staging.

```console
$ pave app status lunch
production   not here yet
staging      v1.0.0 healthy
development  v1.0.0 healthy
last change  Leila, today
```

## 7. To every customer

Staging has to be healthy for 30 minutes first. Then ask:

```console
$ pave release promote lunch
first version for customers, read by Sofia
Sofia and Yuki are asked.
Accepted. Run record R-1077
Waiting for: Sofia or Yuki
…
```

One of the approvers of your team gets a message, reads all that will change, and touches their key. You can watch it:

```console
$ pave release status lunch --wait
02:20 Sofia said yes
…
v1.0.0 has every call, since today
```

That is it. Your change is live.

From the second version on, customers come over in steps: 10 of 100 calls, then 50, then all. When the new version does worse than the old one, every call goes back by itself.

## 8. Know the way back

From the second version on, `pave release rollback lunch` asks why, and takes every call back to the version before. One person can do that at any time, and nobody has to agree. It takes less than a minute. Remember this one: it is the first thing to do when a release goes wrong.

## When something says no

Read the answer: it says what happened, and what to do now. The number at the end of a command says whose turn it is. 3, 4 and 5 are yours, 6 is a rule, 9 is ours, and 10 only needs time. More: [When it says no](no.md).

You are lost? `pave doctor` looks at your side, `pave todo` shows what waits for you, and `pave --help` shows all that you can do.
