// Follows docs/start.md word for word, as somebody would who has never seen us: in an empty folder, at a terminal, against the stand-in.
import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { StandIn } from './stand-in.ts'
import { starter } from './starter.ts'

const root = join(import.meta.dirname, '../..'), page = readFileSync(join(root, 'docs/start.md'), 'utf8')
const terminal = process.platform === 'linux' && spawnSync('script', ['--version']).status === 0

const plain = (text: string) => text.replace(/\x1b\[[\d;]*[A-Za-z]/g, '').replace(/\r/g, '')
const fits = (line: string) => new RegExp(line.split('…').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ +/g, ' +')).join('.*'))
/** Every line of the page stands in the answer, in the same order. … is whatever changes from day to day. */
function compare(typed: string, wanted: string[], said: string): void {
  let from = 0
  for (const line of wanted.filter(line => line.trim() && line !== '…')) {
    const found = fits(line).exec(said.slice(from))
    assert.ok(found, `$ ${typed}\nThe page says: ${line}\nThe command said:\n${said}`)
    from += found.index + found[0].length
  }
}

test('Somebody who has never seen us follows docs/start.md word for word', { skip: !terminal && 'needs a terminal from `script`', timeout: 120_000 }, async t => {
  const make = await starter()
  if (!make) return t.skip('golden-paths does not answer')
  const it = new StandIn(), home = mkdtempSync(join(tmpdir(), 'pave-start-'))
  it.repositories = join(home, '.github')
  it.starter = make
  await it.listen()
  let running: ChildProcess | undefined
  t.after(() => { running?.kill('SIGKILL'); it.stop(); rmSync(home, { recursive: true, force: true }) })
  writeFileSync(join(home, 'pave'), `#!/bin/sh\nexec ${process.env.PAVE_FILE ? resolve(process.env.PAVE_FILE) : `"${process.execPath}" "${join(root, 'command/main.ts')}"`} "$@"\n`)
  chmodSync(join(home, 'pave'), 0o755)
  const env = {
    PATH: `${home}:${join(process.execPath, '..')}:/usr/bin:/bin`, HOME: home, TERM: 'xterm', LANG: 'C.UTF-8', SSH_CONNECTION: 'x', PAVE_ADDRESS: it.address, PAVE_LOOK_EVERY: '0', PAVE_GITHUB: it.gitHubAt,
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.file://${it.repositories}/.insteadOf`, GIT_CONFIG_VALUE_0: `${it.gitHubAt}/`,
    GIT_AUTHOR_NAME: 'Leila', GIT_AUTHOR_EMAIL: 'leila@example.com', GIT_COMMITTER_NAME: 'Leila', GIT_COMMITTER_EMAIL: 'leila@example.com', npm_config_cache: join(homedir(), '.npm'), npm_config_update_notifier: 'false',
  }
  // On a busy computer another program has 8080, and the app gets the next one.
  let cwd = home, port = '8080'
  const shell = (typed: string, answers: [string, string][], until?: RegExp) => new Promise<string>((done, failed) => {
    const child = spawn('script', ['-qefc', typed, '/dev/null'], { cwd, env })
    let out = ''
    child.stdout.on('data', part => {
      out += part
      if (answers.length && plain(out).endsWith(answers[0][0])) child.stdin.write(`${answers.shift()![1]}\r`)
      if (until?.test(plain(out))) { running = child; done(plain(out)) }
    })
    child.on('error', failed).on('close', () => done(plain(out)))
  })

  for (const [, kind, text] of page.matchAll(/```(\w+)\n([\s\S]*?)```/g)) {
    if (kind === 'ts') { // the test goes to the end of its file, the route above the one that is there
      const file = join(cwd, text.startsWith('test(') ? 'tests/api.test.ts' : 'src/api.ts'), now = readFileSync(file, 'utf8')
      writeFileSync(file, text.startsWith('test(') ? `${now}\n${text}` : now.replace(/^(?=\s*'GET \/')/m, text))
      continue
    }
    for (const block of text.split(/^\$ /m).slice(1)) {
      const [typed, ...wanted] = block.trimEnd().replaceAll(':8080', `:${port}`).split('\n')
      if (typed.startsWith('cd ')) { cwd = join(cwd, typed.slice(3)); continue }
      const answers = wanted.map(line => /^(What is it for\? |How much .*: |What data .*: |Create it\? )(.+)$/.exec(line)).filter(found => found !== null).map(([, question, answer]): [string, string] => [question, answer])
      const said = await shell(typed, answers, typed === 'pave app run' ? /Stop it with/ : undefined)
      if (typed === 'pave app run') port = /running api http:\/\/localhost:(\d+)/.exec(said)?.[1] ?? port
      compare(typed, wanted.map(line => line.replace(':8080', `:${port}`)), said)
      if (typed.startsWith('curl ')) { running!.stdin!.write('\x03'); await new Promise(done => running!.on('close', done)) }
    }
  }
  assert.ok(it.asked.some(a => a.path === '/v1/releases'), 'the page led to the release')
})
