import 'dotenv/config'
import pg from 'pg'

if (process.env.PGDATABASE !== 'db_i_a_rodionov' || !process.env.PGHOST || !process.env.PGUSER) {
  throw Error('Заполните .env по образцу .env.example для учебной базы db_i_a_rodionov.')
}
pg.types.setTypeParser(1082, (value) => value)
pg.types.setTypeParser(1700, Number)
pg.types.setTypeParser(20, Number)
export const pool = new pg.Pool({
  options: '-c search_path=pg_catalog,project,pg_temp -c timezone=Europe/Moscow',
  connectionTimeoutMillis: 10000,
  max: 5,
})
pool.on('error', (error) => console.error(error.message))

export async function rows(sql: string, params: unknown[] = []) {
  return (await pool.query(sql, params)).rows
}
export async function transaction<T>(work: (db: pg.PoolClient) => Promise<T>) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const result = await work(db)
    await db.query('COMMIT')
    return result
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  } finally {
    db.release()
  }
}
