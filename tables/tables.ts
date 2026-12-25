// The tables of Pave's database. `api/schema.sql` adds what is not there yet and changes nothing that is, so it may run again and again.
import { readFile } from 'node:fs/promises'
import type { Sql } from 'postgres'

export async function makeTables(sql: Sql<{}>, file: string | URL = new URL('../api/schema.sql', import.meta.url)): Promise<void> {
  const text = await readFile(file, 'utf8')
  await sql.begin(async inside => {
    await inside`select pg_advisory_xact_lock(5048)`          // two new versions at the same moment come one after the other
    await inside.unsafe(text)
  })
}
