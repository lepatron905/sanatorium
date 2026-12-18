import { useState } from 'react'
import { Plus } from 'lucide-react'
import {
  api,
  Form,
  Modal,
  Table,
  today,
  shift,
  ru,
  rub,
  useList,
  Exports,
  type Staff,
  type User,
  type Status,
  roles,
  statuses,
} from './shared'

type ReportRow = {
  id: number
  client_id: number
  name: string
  room: string
  arrival: string
  departure: string
  days: number
  visits: number
  total: number
}
export function Report() {
  const [from, setFrom] = useState(shift(today(), -6))
  const [to, setTo] = useState(today())
  const { data, error } = useList<ReportRow>('report?from=' + from + '&to=' + to)
  const count = new Set(data.map((r) => r.client_id)).size
  const sum = (field: 'days' | 'visits' | 'total') =>
    Math.round(data.reduce((n, r) => n + r[field], 0) * 100) / 100
  const cols = ['Отдыхающий', 'Номер', 'Заезд', 'Выезд', 'Дней', 'Процедур', 'Сумма, ₽']
  const period = ru(from) + ' — ' + ru(to)
  return (
    <>
      <header>
        <div>
          <h1>Отчёт об отдыхающих</h1>
          <p>{period}</p>
        </div>
        <Exports
          file={'Отчёт-' + from + '-' + to}
          rows={[
            [period],
            cols,
            ...data.map((r) => [
              r.name,
              r.room,
              ru(r.arrival),
              ru(r.departure),
              r.days,
              r.visits,
              r.total,
            ]),
            ['Отдыхающих ' + count, '', '', '', sum('days'), sum('visits'), sum('total')],
          ]}
        />
      </header>
      <section className="panel">
        <div className="toolbar">
          <div className="flex items-end flex-wrap gap-3">
            <label>
              Начало периода
              <input
                type="date"
                value={from}
                onChange={(e) => {
                  if (e.target.value) setFrom(e.target.value)
                }}
              />
            </label>
            <label>
              Конец периода
              <input
                type="date"
                value={to}
                onChange={(e) => {
                  if (e.target.value) setTo(e.target.value)
                }}
              />
            </label>
            <button
              className="outlineBtn"
              onClick={() => {
                setFrom(shift(today(), -6))
                setTo(today())
              }}
            >
              7 дней
            </button>
          </div>
        </div>
        <div className="totals">
          <span>
            Отдыхающих <b>{count}</b>
          </span>
          <span>
            Человеко-дней <b>{sum('days')}</b>
          </span>
          <span>
            Процедур <b>{sum('visits')}</b>
          </span>
          <span>
            Общая стоимость <b>{rub(sum('total'))}</b>
          </span>
        </div>
        <Table cols={cols} empty={!data.length} error={error}>
          {data.map((r) => (
            <tr key={r.id}>
              <td>
                <b>{r.name}</b>
              </td>
              <td data-label="Номер">{r.room}</td>
              <td data-label="Заезд">{ru(r.arrival)}</td>
              <td data-label="Выезд">{ru(r.departure)}</td>
              <td data-label="Дней">{r.days}</td>
              <td data-label="Процедур">{r.visits}</td>
              <td data-label="Сумма">{rub(r.total)}</td>
            </tr>
          ))}
        </Table>
      </section>
      <p className="mt-4">
        Каждая строка соответствует заезду. Стоимость включает только проведённые процедуры за
        выбранные даты.
      </p>
    </>
  )
}

export function Log() {
  const { data, error, refresh } = useList<{
    id: number
    stamp: string
    actor: string
    status: Status
    appointment_id: number
  }>('events')
  return (
    <>
      <header>
        <div>
          <h1>Журнал событий</h1>
          <p>Последние 100 изменений в расписании</p>
        </div>
        <button className="outlineBtn" onClick={refresh}>
          Обновить
        </button>
      </header>
      <section className="panel">
        <Table
          cols={['Дата и время, МСК', 'Пользователь', 'Запись', 'Статус']}
          empty={!data.length}
          error={error}
        >
          {data.map((e) => (
            <tr key={e.id}>
              <td data-label="Время, МСК">{e.stamp}</td>
              <td data-label="Пользователь">{e.actor}</td>
              <td data-label="Запись">№ {e.appointment_id}</td>
              <td data-label="Статус">
                <span className={'badge ' + e.status}>{statuses[e.status]}</span>
              </td>
            </tr>
          ))}
        </Table>
      </section>
    </>
  )
}
export function Users({ user }: { user: User }) {
  const { data, error, refresh } = useList<User>('users')
  const staff = useList<Staff>('staff')
  const [role, setRole] = useState('registrar')
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<User>()
  return (
    <>
      <header>
        <h1>Пользователи</h1>
        <button className="primary" onClick={() => setOpen(true)}>
          <Plus />
          Пользователь
        </button>
      </header>
      <section className="panel">
        <Table cols={['Имя', 'Логин', 'Роль', 'Доступ', '']} empty={!data.length} error={error}>
          {data.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td>
              <td data-label="Логин">{u.login}</td>
              <td data-label="Роль">{roles[u.role]}</td>
              <td data-label="Доступ">{u.active ? 'Открыт' : 'Закрыт'}</td>
              <td>
                {u.id !== user.id && (
                  <button className="link" onClick={() => setTarget(u)}>
                    {u.active ? 'Заблокировать' : 'Восстановить'}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </section>
      {target && (
        <Modal title="Изменить доступ?" close={() => setTarget(undefined)}>
          <Form
            label="Подтвердить"
            save={async () => {
              await api('users/' + target.id, { active: !target.active }, 'PATCH')
              setTarget(undefined)
              refresh()
            }}
          >
            <p>
              {target.name} · {target.login}
            </p>
          </Form>
        </Modal>
      )}
      {open && (
        <Modal title="Новый пользователь" close={() => setOpen(false)}>
          <Form
            save={async (f) => {
              await api('users', { ...Object.fromEntries(f), staff_id: f.get('staff_id') })
              setOpen(false)
              refresh()
            }}
          >
            <label>
              Имя и фамилия
              <input name="name" required minLength={3} />
            </label>
            <label>
              Логин
              <input
                name="login"
                required
                pattern="[a-zA-Z0-9._\-]{3,40}"
                title="От 3 до 40 латинских букв, цифр, точек, дефисов или подчёркиваний"
              />
            </label>
            <label>
              Пароль
              <input
                type="password"
                autoComplete="new-password"
                name="password"
                required
                minLength={8}
                maxLength={128}
              />
            </label>
            <label>
              Роль
              <select name="role" value={role} onChange={(e) => setRole(e.target.value)}>
                {Object.entries(roles).map(([v, r]) => (
                  <option key={v} value={v}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            {role === 'specialist' && (
              <label>
                Сотрудник
                <select required name="staff_id" defaultValue="">
                  <option disabled value="">
                    Выберите сотрудника
                  </option>
                  {staff.data
                    .filter((w) => !data.some((u) => u.staff_id === w.id))
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </Form>
        </Modal>
      )}
    </>
  )
}
