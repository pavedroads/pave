# When it says no

Every no has two parts: what happened, and what to do now. The last line often names a page that tells more.

The number at the end says whose turn it is. In a terminal you see it with `echo $?`.

| Number | Whose turn | What to do |
|---|---|---|
| 0 | nobody's | It is done. |
| 3 | yours | Something you typed or wrote does not fit. The answer says what, and often what you meant. |
| 4 | yours | Your sign-in has ended. Type `pave login`. |
| 5 | yours | Your role may not do this. The answer says who may. |
| 6 | a rule's | A rule or a limit says no. The answer names the rule, the way to fix it, whom you can ask for more time, and who owns the rule. |
| 9 | ours | The platform failed, and it is not you. Platform knows about it. Type the same command again later: it goes on where it stopped, and nothing happens twice. |
| 10 | nobody's | It is accepted and under way. Look again later, or type the command with `--wait`. |

## Some that you will meet

**`deploy is not a word here. Did you mean promote?`**
We have one word for each thing. `pave --help` shows them all on one page.

**`Rule SEC-04: a serious flaw has had a fix for 16 days.`**
Merge the pull request that the answer names. You can't yet? `pave exception request SEC-04` asks Security for more time. They want to know why, and what protects us meanwhile.

**`Nothing answers at http://api.pavedroads.localhost:7080.`**
The platform is reached through SSH, and that way is closed. `pave doctor` says how to open it.

**`Pave can't do this yet.`**
The command is newer than the Pave that answers. Nothing was changed. Ask Platform.

**`Touch your key once more`**
Some things in production want your second factor again, even when you signed in this morning: stop, start, go back. It takes a second, and it means that a stolen laptop alone can't do them.

You think a no is wrong? Tell the owner that it names. A rule that is often wrong gets changed.
