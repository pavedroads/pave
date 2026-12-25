// Runs before the API starts, as the administrator of the database. The API never sees that password, so it can't change what is written down.
// PGHOST, PGDATABASE, PGUSER and PGPASSWORD say where. A database that is still starting gets five minutes.
import postgres from 'postgres'
import { makeTables } from './tables.ts'

const end = Date.now() + 300_000
for (let said = ''; ;) {
  const sql = postgres({ max: 1, connect_timeout: 5, onnotice: () => {} })
  try {
    await makeTables(sql)
    console.log('The tables are there')
    break
  } catch (error: any) {
    if (error.message !== said) console.error(said = error.message)
    if (Date.now() > end) process.exit(1)
  } finally { await sql.end({ timeout: 1 }) }
  await new Promise(done => setTimeout(done, 2_000))
}
