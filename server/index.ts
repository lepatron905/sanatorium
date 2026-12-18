import express, { type ErrorRequestHandler } from 'express'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { pool, rows, transaction } from './db.js'
import { auth, allow, password } from './auth.js'
import { hash } from './password.js'

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '32kb' }))
app.use(
  '/api',
  (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (
      req.method !== 'GET' &&
      (!req.is('application/json') || req.headers['sec-fetch-site'] === 'cross-site')
    )
      return res.status(403).json({ error: 'Запрос отклонён' })
    next()
  },
  auth,
)
const admin = allow('admin')
const desk = allow('admin', 'registrar')
const id = z.coerce.number().int().positive().max(2147483647)
const name = z.string().trim().min(3).max(120)
const date = z.iso.date()
const query = z.string().trim().max(120).default('')
const short = z.string().trim().min(1).max(12)
const like = (q: unknown) => '%' + query.parse(q).replace(/[\\%_]/g, '\\$&') + '%'
const ok = { ok: true }

let revision = randomUUID()
async function listen() {
  const db = await pool.connect()
  const reconnect = () => {
    db.release(true)
    setTimeout(() => listen().catch(console.error), 3000)
  }
  db.once('error', reconnect)
  db.on('notification', () => {
    revision = randomUUID()
  })
  await db.query('LISTEN project_schedule_changed')
  revision = randomUUID()
}
const [schema] = await rows(
  "SELECT to_regclass('project.clients') AS clients, to_regclass('project.users') AS users",
)
if (!schema.clients || !schema.users) {
  throw Error('Сначала выполните sql/project.sql в pgAdmin в базе db_i_a_rodionov.')
}
await listen()
const purge = () => pool.query('CALL purge_sessions()').catch((e) => console.error(e.message))
await purge()
setInterval(purge, 60 * 60 * 1000).unref()
app.get('/api/revision', (_req, res) => {
  res.json({ revision })
})
app.get('/api/schedule', async (req, res) => {
  const day = date.parse(req.query.day)
  res.json(
    await rows(
      'SELECT * FROM schedule WHERE day=$1 AND ($2::int IS NULL OR staff_id=$2) ORDER BY start,id',
      [day, req.user.staff_id],
    ),
  )
})
app.get('/api/slot', desk, async (req, res) => {
  const d = z.object({ day: date, stay_id: id, service_id: id, staff_id: id }).parse(req.query)
  const [result] = await rows('SELECT next_slot($1,$2,$3,$4) AS time', [
    d.day,
    d.stay_id,
    d.service_id,
    d.staff_id,
  ])
  res.json(result)
})
app.post('/api/appointments', desk, async (req, res) => {
  const d = z
    .object({
      stay_id: id,
      service_id: id,
      staff_id: id,
      day: date,
      time: z.iso.time({ precision: -1 }),
    })
    .parse(req.body)
  await rows('CALL book($1,$2,$3,$4,$5)', [
    req.user.id,
    d.stay_id,
    d.service_id,
    d.staff_id,
    d.day + ' ' + d.time,
  ])
  res.status(201).json(ok)
})
app.patch('/api/appointments/:id', async (req, res) => {
  const status = z.enum(['done', 'cancelled']).parse(req.body.status)
  if (
    (req.user.role === 'specialist' && status !== 'done') ||
    (req.user.role === 'registrar' && status !== 'cancelled')
  )
    return res.status(403).json({ error: 'Недостаточно прав' })
  await rows('CALL change_status($1,$2,$3)', [req.user.id, id.parse(req.params.id), status])
  res.json(ok)
})

app.get('/api/clients', desk, async (req, res) => {
  res.json(
    await rows(
      `SELECT c.*, COALESCE((SELECT json_agg(v ORDER BY v.arrival DESC)
    FROM stays v WHERE v.client_id=c.id),'[]') AS stays
    FROM clients c WHERE lower(c.name) LIKE lower($1) OR c.phone LIKE $1 ORDER BY name`,
      [like(req.query.q)],
    ),
  )
})
app.post('/api/clients', desk, async (req, res) => {
  const d = z
    .object({ id: id.optional(), name, birth: date, phone: z.string().regex(/^\+?\d{10,15}$/) })
    .parse(req.body)
  const values = [d.name, d.phone, d.birth]
  const result = d.id
    ? await rows('UPDATE clients SET name=$1,phone=$2,birth=$3 WHERE id=$4 RETURNING id', [
        ...values,
        d.id,
      ])
    : await rows('INSERT INTO clients(name,phone,birth) VALUES($1,$2,$3) RETURNING id', values)
  res.json(result[0] || ok)
})
app.post('/api/stays', desk, async (req, res) => {
  const d = z.object({ client_id: id, arrival: date, departure: date, room: short }).parse(req.body)
  if (d.arrival > d.departure) return res.status(400).json({ error: 'Выезд раньше заезда' })
  await rows('INSERT INTO stays(client_id,arrival,departure,room) VALUES($1,$2,$3,$4)', [
    d.client_id,
    d.arrival,
    d.departure,
    d.room,
  ])
  res.json(ok)
})
app.get('/api/stays', desk, async (req, res) => {
  res.json(
    await rows(
      `SELECT v.id,c.name,v.room FROM stays v JOIN clients c ON c.id=v.client_id
    WHERE $1::date BETWEEN v.arrival AND v.departure ORDER BY c.name`,
      [date.parse(req.query.day)],
    ),
  )
})
app.get('/api/services', async (req, res) => {
  const all = req.user.role === 'admin' && req.query.all === '1'
  const source = all ? 'services' : 'price_list'
  res.json(
    await rows(
      'SELECT * FROM ' +
        source +
        ' WHERE lower(name) LIKE lower($1) OR lower(category) LIKE lower($1) ORDER BY category,name',
      [like(req.query.q)],
    ),
  )
})
app.get('/api/services/:id/clients', desk, async (req, res) => {
  res.json(await rows('SELECT * FROM service_clients($1)', [id.parse(req.params.id)]))
})
app.post('/api/services', admin, async (req, res) => {
  const d = z
    .object({
      id: id.optional(),
      name: name.max(100),
      category: name.max(60),
      minutes: z.coerce.number().int().min(5).max(180),
      price: z.coerce.number().positive().max(99999999),
      active: z.boolean(),
    })
    .parse(req.body)
  const v = [d.name, d.category, d.minutes, d.price, d.active]
  if (d.id)
    await rows(
      'UPDATE services SET name=$1,category=$2,minutes=$3,price=$4,active=$5 WHERE id=$6',
      [...v, d.id],
    )
  else
    await rows('INSERT INTO services(name,category,minutes,price,active) VALUES($1,$2,$3,$4,$5)', v)
  res.json(ok)
})
app.get('/api/staff', desk, async (_req, res) => {
  res.json(await rows('SELECT * FROM personnel ORDER BY name'))
})
app.post('/api/staff', admin, async (req, res) => {
  const d = z
    .object({
      id: id.optional(),
      name,
      specialty: name.max(80),
      office: short,
      service_ids: z.array(id),
    })
    .parse(req.body)
  await transaction(async (db) => {
    const params = [d.name, d.specialty, d.office]
    const staffId =
      d.id ||
      (
        await db.query(
          'INSERT INTO staff(name,specialty,office) VALUES($1,$2,$3) RETURNING id',
          params,
        )
      ).rows[0].id
    if (d.id) {
      await db.query('UPDATE staff SET name=$1,specialty=$2,office=$3 WHERE id=$4', [
        ...params,
        d.id,
      ])
      await db.query('DELETE FROM staff_services WHERE staff_id=$1', [staffId])
    }
    await db.query('INSERT INTO staff_services SELECT $1,unnest($2::int[])', [
      staffId,
      d.service_ids,
    ])
  })
  res.json(ok)
})
app.get('/api/report', desk, async (req, res) => {
  const from = date.parse(req.query.from),
    to = date.parse(req.query.to)
  if (from > to) return res.status(400).json({ error: 'Проверьте границы периода' })
  res.json(await rows('SELECT * FROM guest_report($1,$2)', [from, to]))
})
app.get('/api/events', admin, async (_req, res) => {
  res.json(
    await rows(`SELECT e.id,e.appointment_id,e.status,coalesce(u.name,'Демо') AS actor,
    to_char(e.happened_at,'DD.MM.YYYY HH24:MI:SS') AS stamp FROM events e
    LEFT JOIN users u ON e.actor_id=u.id ORDER BY e.id DESC LIMIT 100`),
  )
})
app.get('/api/users', admin, async (_req, res) => {
  res.json(await rows('SELECT id,name,login,role,staff_id,active FROM users ORDER BY id'))
})
app.post('/api/users', admin, async (req, res) => {
  const d = z
    .object({
      login: z.string().regex(/^[a-zA-Z0-9._-]{3,40}$/),
      password,
      name,
      role: z.enum(['specialist', 'admin', 'registrar']),
      staff_id: id.nullable(),
    })
    .parse(req.body)
  await rows('INSERT INTO users(login,password_hash,name,role,staff_id) VALUES($1,$2,$3,$4,$5)', [
    d.login,
    await hash(d.password),
    d.name,
    d.role,
    d.staff_id,
  ])
  res.json(ok)
})
app.patch('/api/users/:id', admin, async (req, res) => {
  const uid = id.parse(req.params.id)
  if (uid === req.user.id) return res.status(400).json({ error: 'Нельзя отключить свой аккаунт' })
  const active = z.boolean().parse(req.body.active)
  await transaction(async (db) => {
    await db.query('UPDATE users SET active=$1 WHERE id=$2', [active, uid])
    if (!active) await db.query('DELETE FROM sessions WHERE user_id=$1', [uid])
  })
  res.json(ok)
})
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Адрес не найден' })
})
app.use(express.static('dist'))
const errors: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof z.ZodError || err instanceof SyntaxError) {
    res.status(400).json({ error: 'Проверьте заполнение полей и формат данных' })
    return
  }
  const messages: Record<string, string> = {
    '23P01':
      req.path === '/api/stays'
        ? 'У клиента уже есть заезд в эти даты'
        : 'В это время клиент или специалист уже занят',
    '23505': 'Такие данные уже зарегистрированы',
    '23503': 'Связанная запись не найдена',
    '23514': 'Проверьте даты, сумму и обязательные поля',
    P0002: 'Запись не найдена',
    P0001: err.message,
  }
  const message = messages[err.code]
  if (!message) console.error(err.message)
  res
    .status(
      !message ? 500 : message === 'Недостаточно прав' ? 403 : err.code === '23P01' ? 409 : 400,
    )
    .json({ error: message || 'Внутренняя ошибка сервера' })
}
app.use(errors)
app.listen(3000, '127.0.0.1', () => console.log('Санаторий — http://127.0.0.1:3000'))
