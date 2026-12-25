# Installing

`pave` is one file. It needs nothing else, also no Node.

| Your laptop | File |
|---|---|
| Linux, Intel or AMD | `pave-linux-x64.gz` |
| Linux, ARM | `pave-linux-arm64.gz` |
| Mac with an Apple chip | `pave-macos-arm64.gz` |
| Mac with an Intel chip | `pave-macos-x64.gz` |
| Windows | `pave-windows-x64.exe` |

All of them are on the page of the [newest version](https://github.com/pavedroads/pave/releases/latest). For Linux on Intel or AMD:

```sh
mkdir -p ~/.local/bin
curl -fsSL https://github.com/pavedroads/pave/releases/latest/download/pave-linux-x64.gz | gunzip > ~/.local/bin/pave
chmod +x ~/.local/bin/pave
pave --version
```

A Mac needs one more line, because it starts only what is signed, and a signature of your own is enough:

```sh
codesign --force --sign - ~/.local/bin/pave
```

"Command not found" means that your shell does not look in `~/.local/bin`. Add this line to `~/.bashrc` or `~/.zshrc`, and open a new terminal:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

`pave doctor` tells you when there is a newer version, and what to type for it.

## The Tab key

It knows every command and flag, and the names of the apps that you saw last.

| Shell | Type this once |
|---|---|
| bash | `mkdir -p ~/.local/share/bash-completion/completions && pave completion bash > ~/.local/share/bash-completion/completions/pave` |
| zsh | `mkdir -p ~/.zfunc && pave completion zsh > ~/.zfunc/_pave`, and in `~/.zshrc` before `compinit`: `fpath=(~/.zfunc $fpath)` |
| fish | `pave completion fish > ~/.config/fish/completions/pave.fish` |

## Where your sign-in is kept

In the key store of your system: the keychain on a Mac, the keyring on a Linux desktop. Where there is none, as over SSH, it is a file in `~/.config/pave` that only you can read. `pave logout` takes it away, here and everywhere else.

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
