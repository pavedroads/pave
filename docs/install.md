# Installing

There is no version of `pave` to download yet (25 December 2026). Until there is one, take it from its source. That takes a minute.

## From the source

On Linux and on a Mac, also for whoever wants to change the command. It needs git and [Node 26](https://nodejs.org/en/download):

```sh
mkdir -p ~/.local/bin
git clone https://github.com/pavedroads/platform-pave ~/platform-pave && npm ci --prefix ~/platform-pave --ignore-scripts
printf '#!/bin/sh\nexec node ~/platform-pave/command/main.ts "$@"\n' > ~/.local/bin/pave && chmod +x ~/.local/bin/pave
```

"Command not found" means that your shell does not look in `~/.local/bin`. Add this line to `~/.bashrc` or `~/.zshrc`, and open a new terminal:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

## Once there is a version

`pave` is one file. It needs nothing else, also no Node.

| Your laptop | File |
|---|---|
| Linux, Intel or AMD | `pave-linux-x64.gz` |
| Linux, ARM | `pave-linux-arm64.gz` |
| Mac with an Apple chip | `pave-macos-arm64.gz` |
| Mac with an Intel chip | `pave-macos-x64.gz` |
| Windows | `pave-windows-x64.exe` |

All of them are on the page of the [newest version](https://github.com/pavedroads/platform-pave/releases/latest). For Linux on Intel or AMD:

```sh
mkdir -p ~/.local/bin
curl -fsSLo ~/.local/bin/pave.gz https://github.com/pavedroads/platform-pave/releases/latest/download/pave-linux-x64.gz &&
  gunzip -f ~/.local/bin/pave.gz && chmod +x ~/.local/bin/pave && pave --version
```

A Mac needs one more line, because it starts only what is signed, and a signature of your own is enough:

```sh
codesign --force --sign - ~/.local/bin/pave
```

`pave doctor` tells you when there is a newer version, and what to type for it.

## What your system says about it

Nobody has bought a maker's certificate for this file yet. On 25 December 2026 we asked both systems, on machines of GitHub:

| System | Its own check | What it says | Does it start? |
|---|---|---|---|
| macOS | `spctl --assess --type execute pave` | `rejected` | Yes, from the terminal, fetched and signed with the lines above |
| Windows | `Get-AuthenticodeSignature pave.exe` | `NotSigned` | Yes, from the terminal |

Fetch it with the lines above, and not with a browser. A browser marks what it fetches, and then the system asks more. We have not tried that way.

## The Tab key

It knows every command and flag, and the names of the apps that you saw last.

| Shell | Type this once |
|---|---|
| bash | `mkdir -p ~/.local/share/bash-completion/completions && pave completion bash > ~/.local/share/bash-completion/completions/pave` |
| zsh | `mkdir -p ~/.zfunc && pave completion zsh > ~/.zfunc/_pave`, and in `~/.zshrc` before `compinit`: `fpath=(~/.zfunc $fpath)` |
| fish | `pave completion fish > ~/.config/fish/completions/pave.fish` |

## Where your sign-in is kept

In the key store of your system: the keychain on a Mac, the keyring on a Linux desktop. Where there is none, as over SSH, it is a file in `~/.config/pave` that only you can read. `pave logout` takes it away. A sign-in on another computer stays until it ends there.

Each platform has a sign-in of its own. When `PAVE_ADDRESS` names another one, such as a stand-in, you sign in there too, and it never sees the sign-in of the first.

## In a script

`--json` prints the answer of Pave as it is. It asks nothing, and shows no colours. The number at the end says how it went, so a script can act on it:

```sh
pave app status refunds --json > status.json
case $? in
  0) echo "ready" ;;
  10) echo "not ready yet" ;;
  *) echo "look into status.json" ;;
esac
```

| Setting | What it does |
|---|---|
| `NO_COLOR` | no colours |
| `PAVE_ADDRESS` | where the platform is, such as `pavedroads.localhost:7080` |
| `PAVE_HOME` | another folder for the sign-in, and no key store |
| `PAVE_PASS` | a pass from outside, so nobody has to sign in |
