// One image holds the programs that run in the cluster "platform". The only argument names the one to start: api, cells or releases, and tables, which runs before api.
// Each program stands in a folder of its name and starts with the file main.ts there.
const PROGRAMS = ['api', 'cells', 'releases', 'tables']

const name = process.argv[2] ?? ''
if (!PROGRAMS.includes(name)) {
  console.error(`Which program? Say one of: ${PROGRAMS.join(', ')}.`)
  process.exit(3)
}
await import(`./${name}/main.ts`)
