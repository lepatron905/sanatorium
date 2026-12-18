import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { pool } from '../server/db.js'

const api = 'http://127.0.0.1:3000/api/'
async function request(path: string, cookie = '', data?: object, method = data ? 'POST' : 'GET') {
  return fetch(api + path, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify(data),
  })
}
async function login(login: string) {
  const res = await request('login', '', { login, password: login + '2026!' })
  assert.equal(res.status, 200)
  return res.headers.get('set-cookie')!.split(';')[0]
}
let admin: string, reg: string, doctor: string, day: string, base: string
before(async () => {
  admin = await login('admin')
  reg = await login('reg')
  doctor = await login('doctor')
  const result = await pool.query(
    "SELECT min(starts_at)::date AS d FROM appointments WHERE stay_id=1 AND status='done'",
  )
  base = result.rows[0].d
  day = (await pool.query('SELECT current_date+1 AS d')).rows[0].d
})
after(async () => {
  for (const cookie of [admin, reg, doctor]) if (cookie) await request('logout', cookie, {})
  await pool.end()
})
test('Гость и неверный пароль', async () => {
  assert.equal((await request('clients')).status, 401)
  assert.equal((await request('login', '', { login: 'admin', password: 'incorrect' })).status, 401)
})
test('Регистратор не меняет цены и не видит журнал', async () => {
  assert.equal((await request('services', reg, {})).status, 403)
  assert.equal((await request('events', reg)).status, 403)
})
test('Специалист видит только своё расписание', async () => {
  const items = await (await request('schedule?day=' + base, doctor)).json()
  assert.ok(items.length > 0 && items.every((a: { staff_id: number }) => a.staff_id === 1))
  assert.equal((await request('clients', doctor)).status, 403)
  assert.equal((await request('report', doctor)).status, 403)
})
test('Поиск по части фамилии и телефону', async () => {
  for (const q of ['КРЫЛ', '0000103']) {
    const found = await (await request('clients?q=' + encodeURIComponent(q), reg)).json()
    assert.equal(found[0].id, 3)
  }
})
test('Поиск услуги и её фактических посетителей', async () => {
  const services = await (await request('services?q=' + encodeURIComponent('класс'), reg)).json()
  assert.equal(services[0].id, 1)
  const visitors = await (await request('services/1/clients', reg)).json()
  assert.ok(visitors.some((x: { id: number }) => x.id === 1))
  assert.ok(!visitors.some((x: { id: number }) => x.id === 3))
})
test('Отчёт за один день включает гостя без посещений', async () => {
  const data = await (await request('report?from=' + base + '&to=' + base, reg)).json()
  assert.equal(data.find((r: { client_id: number }) => r.client_id === 9).visits, 0)
  assert.equal(data.find((r: { client_id: number }) => r.client_id === 1).total, 1800)
  assert.equal((await request('report?from=' + day + '&to=' + base, reg)).status, 400)
})
test('Специалист и срок заезда проверяются в БД', async () => {
  const data = { day, stay_id: 1, staff_id: 2, service_id: 1, time: '16:00' }
  for (const d of [
    data,
    { ...data, staff_id: 1, stay_id: 10 },
    { ...data, staff_id: 1, time: '19:55' },
  ]) {
    assert.equal((await request('appointments', reg, d)).status, 400)
  }
})
test('Массив услуг сотрудника', async () => {
  const list = await (await request('staff', admin)).json()
  assert.deepEqual(list.find((s: { id: number }) => s.id === 1).service_ids, [1, 5])
})
test('Подбор времени и конкурентная запись. Отмена освобождает интервал', async () => {
  const item = { day, stay_id: 1, staff_id: 1, service_id: 1, time: '17:00' }
  const slot = await (
    await request('slot?day=' + day + '&stay_id=1&staff_id=1&service_id=1', reg)
  ).json()
  assert.match(slot.time, /^[0-9]{2}:[0-9]{2}$/)
  const old = await (await request('revision', reg)).json()
  const answers = await Promise.all([
    request('appointments', admin, item),
    request('appointments', reg, item),
  ])
  assert.deepEqual(answers.map((r) => r.status).sort(), [201, 409])
  const active = async () => {
    const list = await (await request('schedule?day=' + day, reg)).json()
    return list.find(
      (a: { start: string; status: string; client_id: number }) =>
        a.client_id === 1 && a.start === '17:00' && a.status === 'planned',
    )
  }
  const cancel = async () => {
    const row = await active()
    assert.equal(
      (await request('appointments/' + row.id, reg, { status: 'cancelled' }, 'PATCH')).status,
      200,
    )
  }
  try {
    assert.equal(
      (await request('appointments', reg, { ...item, staff_id: 5, time: '17:10' })).status,
      409,
    )
    assert.equal(
      (await request('appointments', reg, { ...item, stay_id: 2, time: '17:10' })).status,
      409,
    )
    const row = await active()
    assert.equal(row.finish, '17:40')
    assert.equal(
      (await request('appointments/' + row.id, doctor, { status: 'done' }, 'PATCH')).status,
      400,
    )
    assert.equal(
      (await request('appointments/' + row.id, reg, { status: 'done' }, 'PATCH')).status,
      403,
    )
    assert.notEqual((await (await request('revision', reg)).json()).revision, old.revision)
    await cancel()
    assert.equal((await request('appointments', reg, item)).status, 201)
  } finally {
    if (await active()) await cancel()
  }
})
test('Цена фиксируется, граница соседних интервалов допустима', async () => {
  const db = await pool.connect()
  await db.query('BEGIN')
  try {
    await db.query('CALL book(1,1,1,1,$1)', [day + ' 18:00'])
    await db.query('CALL book(1,1,1,1,$1)', [day + ' 18:40'])
    await db.query('UPDATE services SET price=2100 WHERE id=1')
    const result = await db.query(
      "SELECT price FROM schedule WHERE day=$1 AND start='18:00' AND client_id=1 AND status='planned'",
      [day],
    )
    assert.equal(result.rows[0].price, 1800)
  } finally {
    await db.query('ROLLBACK')
    db.release()
  }
})
test('Специалист закрывает свою процедуру. Событие фиксирует автора', async () => {
  const db = await pool.connect()
  await db.query('BEGIN')
  try {
    await db.query("CALL change_status(3,11,'done')")
    const result = await db.query(
      'SELECT status,actor_id FROM events WHERE appointment_id=11 ORDER BY id DESC LIMIT 1',
    )
    assert.deepEqual(result.rows[0], { status: 'done', actor_id: 3 })
  } finally {
    await db.query('ROLLBACK')
    db.release()
  }
})
test('Сеанс перестаёт действовать после выхода', async () => {
  const tmp = await login('reg')
  await request('logout', tmp, {})
  assert.equal((await request('me', tmp)).status, 401)
})
