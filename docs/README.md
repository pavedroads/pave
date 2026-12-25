# The command `pave`

One command for everything a team does with Paved Roads. It signs you in, sends what you ask to [Pave](../README.md), and shows the answer. It decides nothing itself.

New here? Begin with **[Your first change, live](start.md)**.

| You want to | Read |
|---|---|
| get the command, set up the Tab key, use it in a script | [Installing](install.md) |
| try an app on your laptop | [An app on your laptop](run.md) |
| give an app a key or a password | [Secrets](secrets.md) |
| know what a no means, and what to do | [When it says no](no.md) |
| look a command up | [Every command](commands.md) |

Its code is in [`command/`](../command). To try a change of it without the platform, start the stand-in, and type what it says in another terminal:

```sh
node command/test/stand-in.ts 7090 /tmp/repositories
```
