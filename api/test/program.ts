// The whole program as a process of its own, so that a test can kill it. All is as in `main.ts`, only the proofs are played.
import { flushCompileCache } from 'node:module'
import { keyService } from '../github.ts'
import { Maps } from '../maps.ts'
import { start } from '../program.ts'
import { Registry } from '../registry.ts'
import { fakeProofs } from './proofs.ts'

const { keys, kube, registry, github, ...parts } = JSON.parse(process.argv[2]!)
const program = await start({ ...parts, github: { ...github, sign: keyService(keys, 'pave', async () => 'let-me-sign') }, maps: new Maps(kube, () => 'of-the-pod'), registry: new Registry(registry), proofs: fakeProofs, log: (line: object) => console.error(JSON.stringify(line)) })
console.log(program.port)
flushCompileCache()                      // so the next one is up sooner
