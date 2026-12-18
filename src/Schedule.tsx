import { Calendar } from './Calendar'
import { ServiceIcon } from './ServiceIcon'
import { useEffect, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  LayoutGrid,
  List,
  Plus,
  Check,
  X,
} from 'lucide-react'
import {
  api,
  Form,
  Modal,
  ru,
  SearchBox,
  shortName,
  today,
  shift,
  rub,
  initials,
  statuses,
  useList,
  type Service,
  type Staff,
  type Status,
  type User,
} from './shared'
type Visit = {
  id: number
  staff_id: number
  start: string
  finish: string
  client: string
  room: string
  service: string
  specialist: string
  office: string
  price: number
  status: Status
  can_finish: boolean
}
function Booking({
  day,
  close,
  after,
}: {
  day: string
  close: () => void
  after: (day: string) => void
}) {
  const [date, setDate] = useState(day < today() ? today() : day)
  const [service, setService] = useState(0)
  const [time, setTime] = useState('10:00')
  const [hint, setHint] = useState('')
  async function nextTime(form: HTMLFormElement) {
    const params = new URLSearchParams()
    for (const [key, value] of new FormData(form)) params.set(key, String(value))
    if (!params.get('stay_id') || !params.get('staff_id'))
      return setHint('Выберите клиента, услугу и специалиста')
    try {
      const slot = await api<{ time: string | null }>('slot?' + params)
      if (slot.time) setTime(slot.time)
      setHint(
        slot.time ? 'Выбрано ближайшее время на эту дату' : 'На эту дату нет свободного времени',
      )
    } catch {
      setHint('Не удалось подобрать время')
    }
  }
  const clients = useList<{ id: number; name: string; room: string }>('stays?day=' + date)
  const services = useList<Service>('services')
  const staff = useList<Staff>('staff')
  const item = services.data.find((x) => x.id === service)
  return (
    <Modal title="Новая запись" close={close}>
      <Form
        label="Записать на процедуру"
        save={async (f) => {
          await api('appointments', Object.fromEntries(f))
          after(date)
        }}
      >
        <div className="pair">
          <label>
            Дата
            <input
              type="date"
              name="day"
              min={today()}
              value={date}
              required
              onChange={(e) => {
                if (e.target.value) {
                  setDate(e.target.value)
                  setHint('')
                }
              }}
            />
          </label>
          <label>
            Начало, МСК
            <input
              type="time"
              min="08:00"
              max="19:55"
              name="time"
              value={time}
              onChange={(e) => {
                setTime(e.target.value)
                setHint('')
              }}
              required
            />
          </label>
        </div>
        <label>
          Отдыхающий
          <select onChange={() => setHint('')} key={date} name="stay_id" required defaultValue="">
            <option value="" disabled>
              Выберите клиента
            </option>
            {clients.data.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · № {c.room}
              </option>
            ))}
          </select>
        </label>
        {!clients.data.length && (
          <p>На эту дату нет заездов. Добавьте заезд в разделе «Клиенты».</p>
        )}
        <label>
          Процедура
          <select
            name="service_id"
            defaultValue=""
            required
            onChange={(e) => {
              setService(+e.target.value)
              setHint('')
            }}
          >
            <option value="" disabled>
              Выберите услугу
            </option>
            {services.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Специалист
          <select
            onChange={() => setHint('')}
            key={service}
            name="staff_id"
            defaultValue=""
            required
          >
            <option value="" disabled>
              {!item ? 'Сначала выберите услугу' : 'Выберите специалиста'}
            </option>
            {staff.data
              .filter((w) => w.service_ids.includes(service))
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} · каб. {w.office}
                </option>
              ))}
          </select>
        </label>
        <button type="button" className="link" onClick={(e) => nextTime(e.currentTarget.form!)}>
          Подобрать свободное время
        </button>
        {hint && <p>{hint}</p>}
        {item && (
          <p className="summary">
            Длительность {item.minutes} мин. Стоимость {rub(item.price)}
          </p>
        )}
      </Form>
    </Modal>
  )
}
export default function Schedule({ user }: { user: User }) {
  const [day, setDay] = useState(today)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState(false)
  const [action, setAction] = useState<{ item: Visit; status: Status }>()
  const { data, refresh, error } = useList<Visit>('schedule?day=' + day)
  useEffect(() => {
    let rev = '',
      ticks = 0
    const check = () =>
      api<{ revision: string }>('revision')
        .then((r) => {
          if ((rev && rev !== r.revision) || ++ticks % 12 === 0) refresh()
          rev = r.revision
        })
        .catch(() => {})
    check()
    const timer = setInterval(check, 5000)
    return () => clearInterval(timer)
  }, [])
  const [staffId, setStaffId] = useState(0)
  const [grid, setGrid] = useState(false)
  const [detail, setDetail] = useState<Visit>()
  const [calendar, setCalendar] = useState(false)
  const mine = user.role === 'specialist'
  const people = Array.from(new Map(data.map((a) => [a.staff_id, a.specialist])).entries())
  const matches = data.filter(
    (a) =>
      (!staffId || a.staff_id === staffId) &&
      [a.client, a.specialist, a.service].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  )
  const show = matches.filter((a) => !status || status === a.status)
  const date = new Date(day + 'T12:00')
  const current = detail && data.find((a) => a.id === detail.id)
  function changeDay(value: string) {
    setDay(value)
    setCalendar(false)
    setStaffId(0)
    setStatus('')
    setQ('')
  }
  return (
    <>
      <header className="landscape">
        <h1>{mine ? 'Мои процедуры' : 'Расписание'}</h1>
        <div className="dateNav">
          <button aria-label="Предыдущий день" onClick={() => changeDay(shift(day, -1))}>
            <ChevronLeft />
          </button>
          <button className="dateLabel" aria-label="Выбрать дату" onClick={() => setCalendar(true)}>
            <CalendarDays />
            <span className="first-letter:uppercase">
              {date.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}
            </span>
          </button>
          <button aria-label="Следующий день" onClick={() => changeDay(shift(day, 1))}>
            <ChevronRight />
          </button>
        </div>
      </header>
      <div className="agenda">
        <section className="panel timetable">
          <div className="toolbar">
            <SearchBox placeholder="Клиент, услуга, специалист" value={q} set={setQ} />
            <div className="viewSwitch">
              <button
                aria-label="Список"
                title="Список"
                aria-pressed={!grid}
                onClick={() => setGrid(false)}
              >
                <List />
              </button>
              <button
                aria-label="Карточки"
                title="Карточки"
                aria-pressed={grid}
                onClick={() => setGrid(true)}
              >
                <LayoutGrid />
              </button>
            </div>
            {!mine && (
              <button className="primary" onClick={() => setOpen(true)}>
                <Plus />
                Новая запись
              </button>
            )}
          </div>
          <div className="filters">
            {['', ...Object.keys(statuses)].map((key) => (
              <button key={key} aria-pressed={status === key} onClick={() => setStatus(key)}>
                {key ? statuses[key as Status] : 'Все записи'}{' '}
                <span>{matches.filter((a) => !key || key === a.status).length}</span>
              </button>
            ))}
          </div>
          {!!staffId && (
            <button className="resetFilter" onClick={() => setStaffId(0)}>
              {people.find(([id]) => id === staffId)?.[1] || 'Все специалисты'}
              <X />
            </button>
          )}
          {show.length === 0 ? (
            <div className="empty">
              <CalendarDays />
              {error || 'Записей не найдено'}
              {(status || q || staffId !== 0) && (
                <button className="link" onClick={() => changeDay(day)}>
                  Сбросить фильтры
                </button>
              )}
            </div>
          ) : (
            <div className={grid ? 'visitGrid' : 'visitList'}>
              {show.map((a) => (
                <button
                  key={a.id}
                  className={'visit ' + a.status}
                  onClick={() => setDetail(a)}
                  aria-label={a.start + ' ' + a.service + ' · ' + a.client}
                >
                  <span className="timing">
                    {a.start}
                    <small>{a.finish}</small>
                  </span>
                  <span className="treatment">
                    <ServiceIcon name={a.service} />
                    <span>
                      <b>{a.service}</b>
                      <small>
                        {shortName(a.specialist)} · каб. {a.office}
                      </small>
                    </span>
                  </span>
                  <span className="guest">
                    <b>{shortName(a.client)}</b>
                    <small>Номер {a.room}</small>
                  </span>
                  <span className="cost">{rub(a.price)}</span>
                  <span className={'badge ' + a.status}>{statuses[a.status]}</span>
                  <ChevronRight className="go" />
                </button>
              ))}
            </div>
          )}
        </section>
        <aside>
          <Calendar key={day} day={day} pick={changeDay} />
          {!mine && people.length > 0 && (
            <div className="panel staffFilter">
              <h2>Специалисты</h2>
              <p>Записи на выбранный день</p>
              {people.map(([id, name]) => (
                <button
                  key={id}
                  title={name}
                  aria-pressed={id === staffId}
                  onClick={() => setStaffId(id === staffId ? 0 : id)}
                >
                  <span className={'avatar tone' + (id % 4)}>{initials(name)}</span>
                  {shortName(name)}
                  <span className="number">
                    {id === staffId ? <X /> : data.filter((a) => a.staff_id === id).length}
                  </span>
                </button>
              ))}
            </div>
          )}
          {mine && (
            <div className="panel workload">
              <h2>Мой день</h2>
              <p>Запланировано процедур</p>
              <strong>{data.filter((a) => a.status === 'planned').length}</strong>
              <p>Проведено процедур</p>
              <strong>{data.filter((a) => a.status === 'done').length}</strong>
            </div>
          )}
        </aside>
      </div>
      {calendar && (
        <Modal title="Выберите дату" close={() => setCalendar(false)}>
          <Calendar day={day} pick={changeDay} />
          <label>
            Перейти к дате
            <input
              type="date"
              aria-label="День расписания"
              value={day}
              onChange={(e) => {
                if (e.target.value) changeDay(e.target.value)
              }}
            />
          </label>
        </Modal>
      )}
      {current && (
        <Modal title="Детали записи" close={() => setDetail(undefined)}>
          <div className="detail">
            <div className="treatment">
              <ServiceIcon name={current.service} />
              <h3>{current.service}</h3>
            </div>
            <div>
              Дата и время
              <b>
                {ru(day)} · {current.start} – {current.finish}
              </b>
            </div>
            <div>
              Отдыхающий
              <b>
                {current.client} · № {current.room}
              </b>
            </div>
            <div>
              Специалист
              <b>
                {current.specialist} · каб. {current.office}
              </b>
            </div>
            <div>
              Стоимость<b>{rub(current.price)}</b>
            </div>
            <div>
              Статус<span className={'badge ' + current.status}>{statuses[current.status]}</span>
            </div>
          </div>
          {current.status === 'planned' && (
            <div className="flex flex-wrap gap-3 mt-5">
              {user.role !== 'registrar' && current.can_finish && (
                <button
                  className="primary"
                  onClick={() => {
                    setDetail(undefined)
                    setAction({ item: current, status: 'done' })
                  }}
                >
                  <Check />
                  Проведено
                </button>
              )}
              {!mine && (
                <button
                  className="outlineBtn danger"
                  onClick={() => {
                    setDetail(undefined)
                    setAction({ item: current, status: 'cancelled' })
                  }}
                >
                  <X />
                  Отменить запись
                </button>
              )}
              {mine && !current.can_finish && (
                <p>Подтвердить проведение можно после {current.finish} в день процедуры.</p>
              )}
            </div>
          )}
        </Modal>
      )}
      {open && (
        <Booking
          day={day}
          close={() => setOpen(false)}
          after={(d) => {
            setOpen(false)
            changeDay(d)
            refresh()
          }}
        />
      )}
      {action && (
        <Modal
          title={action.status === 'done' ? 'Подтвердить проведение?' : 'Отменить запись?'}
          close={() => setAction(undefined)}
        >
          <Form
            label="Подтвердить"
            save={async () => {
              await api('appointments/' + action.item.id, { status: action.status }, 'PATCH')
              setAction(undefined)
              refresh()
            }}
          >
            <p>
              {action.item.start} · {action.item.client}
              <br />
              {action.item.service}
            </p>
          </Form>
        </Modal>
      )}
    </>
  )
}
