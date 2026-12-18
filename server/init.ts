import 'dotenv/config'
import { readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { hash } from './password.js'

if (!process.env.PGHOST || !process.env.PGPORT || !process.env.PGDATABASE || !process.env.PGUSER)
  throw Error('Заполните .env по образцу .env.example')
if (existsSync('.env.runtime'))
  throw Error('Файл подключения уже есть. Для существующей базы выполните npm start.')
const db = new pg.Client()
const role = 'san_web_' + randomBytes(5).toString('hex')
const password = randomBytes(24).toString('hex')
const sql = (name: string) => readFileSync('sql/' + name + '.sql', 'utf8')
let written = false
try {
  await db.connect()
  await db.query("BEGIN; SET LOCAL TIME ZONE 'Europe/Moscow'")
  await db.query(sql('01_schema'))
  await db.query(sql('02_demo'))
  for (const [login, name, group, staff] of [
    ['admin', 'Андрей Лебедев', 'admin', null],
    ['reg', 'Алина Романова', 'registrar', null],
    ['doctor', 'Ольга Морозова', 'specialist', 1],
  ] as const) {
    await db.query(
      'INSERT INTO users(login,password_hash,name,role,staff_id) VALUES($1,$2,$3,$4,$5)',
      [login, await hash(login + '2026!'), name, group, staff],
    )
  }
  await db.query('CREATE ROLE ' + role + " LOGIN PASSWORD '" + password + "'")
  await db.query(sql('03_access').replaceAll('__APP_ROLE__', role))
  writeFileSync(
    '.env.runtime',
    [
      'PGHOST=' + process.env.PGHOST,
      'PGPORT=' + process.env.PGPORT,
      'PGDATABASE=' + process.env.PGDATABASE,
      'PGUSER=' + role,
      'PGPASSWORD=' + password,
    ].join('\n'),
    { mode: 0o600, flag: 'wx' },
  )
  written = true
  await db.query('COMMIT')
  console.log('Готово. Учётные записи для демонстрации указаны в README.md.')
} catch (error) {
  await db.query('ROLLBACK').catch(() => {})
  if (written) unlinkSync('.env.runtime')
  throw error
} finally {
  await db.end()
}
