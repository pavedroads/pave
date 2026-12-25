// One image holds the programs that run in the cluster "platform". The only argument names the one to start: api, cells or releases, and tables, which runs before api.
// Each program stands in a folder of its name and starts with the file main.ts there.
const PROGRAMS = ['api', 'cells', 'releases', 'tables']

const name = process.argv[2] ?? ''
if (!PROGRAMS.includes(name)) {
  console.error(`Which program? Say one of: ${PROGRAMS.join(', ')}.`)
  process.exit(3)
}
process.env.PATH = `${import.meta.dirname}/gh:${process.env.PATH}`      // GitHub's own command lies beside us in the image, see build.ts
// In the container this is process 1, and there a signal does nothing until somebody listens. A program that has to finish something first listens itself.
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { if (process.listenerCount(signal) === 0) process.exit(0) })
await import(`./${name}/main.ts`)
