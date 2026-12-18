import { ServiceIcon } from './ServiceIcon'
import { useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import {
  api,
  Form,
  Modal,
  Table,
  SearchBox,
  today,
  shift,
  initials,
  ru,
  rub,
  useList,
  Exports,
  type Service,
  type Staff,
  type User,
} from './shared'
type Stay = { id: number; room: string; arrival: string; departure: string }
type Client = { id: number; name: string; birth: string; phone: string; stays: Stay[] }
export function Clients() {
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState<Partial<Client>>()
  const [visit, setVisit] = useState<Client>()
  const { data, refresh, error } = useList<Client>('clients?q=' + encodeURIComponent(q))
  return (
    <>
      <header>
        <h1>Клиенты</h1>
        <button className="primary" onClick={() => setEdit({})}>
          <Plus />
          Новый клиент
        </button>
      </header>
      <section className="panel">
        <div className="toolbar">
          <SearchBox placeholder="ФИО или телефон" value={q} set={setQ} />
          <p>Найдено {data.length}</p>
        </div>
        <Table
          cols={['ФИО', 'Дата рождения', 'Телефон', 'Заезды и номера', '']}
          empty={!data.length}
          error={error}
        >
          {data.map((c) => (
            <tr key={c.id}>
              <td>
                <div className="person">
                  <span className={'avatar tone' + (c.id % 4)}>{initials(c.name)}</span>
                  <b>{c.name}</b>
                </div>
              </td>
              <td data-label="Дата рождения">{ru(c.birth)}</td>
              <td data-label="Телефон">{c.phone}</td>
              <td data-label="Заезды и номера">
                {!c.stays.length
                  ? 'Заездов нет'
                  : c.stays.map((v) => (
                      <div key={v.id}>
                        {ru(v.arrival)} — {ru(v.departure)} · № {v.room}
                      </div>
                    ))}
              </td>
              <td>
                <div className="flex items-center gap-3">
                  <button className="link" onClick={() => setVisit(c)}>
                    + Заезд
                  </button>
                  <button
                    className="iconBtn"
                    aria-label="Изменить клиента"
                    onClick={() => setEdit(c)}
                  >
                    <Pencil />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </section>
      {edit && (
        <Modal
          title={edit.id ? 'Карточка клиента' : 'Новый клиент'}
          close={() => setEdit(undefined)}
        >
          <Form
            save={async (f) => {
              await api('clients', { id: edit.id, ...Object.fromEntries(f) })
              setEdit(undefined)
              setQ('')
              refresh()
            }}
          >
            <label>
              Фамилия, имя, отчество
              <input name="name" defaultValue={edit.name} minLength={3} maxLength={120} required />
            </label>
            <label>
              Дата рождения
              <input type="date" name="birth" defaultValue={edit.birth} max={today()} required />
            </label>
            <label>
              Телефон
              <input
                type="tel"
                placeholder="+79001234567"
                name="phone"
                defaultValue={edit.phone}
                pattern="[+]?[0-9]{10,15}"
                title="От 10 до 15 цифр без пробелов"
                required
              />
            </label>
          </Form>
        </Modal>
      )}
      {visit && (
        <Modal title="Оформление заезда" close={() => setVisit(undefined)}>
          <Form
            save={async (f) => {
              await api('stays', { client_id: visit.id, ...Object.fromEntries(f) })
              setVisit(undefined)
              refresh()
            }}
          >
            <p>{visit.name}</p>
            <div className="pair">
              <label>
                Заезд
                <input name="arrival" type="date" defaultValue={today()} required />
              </label>
              <label>
                Выезд
                <input name="departure" type="date" defaultValue={shift(today(), 7)} required />
              </label>
            </div>
            <label>
              Номер комнаты
              <input name="room" maxLength={12} required />
            </label>
          </Form>
        </Modal>
      )}
    </>
  )
}
function Visitors({ item, close }: { item: Service; close: () => void }) {
  const { data, error } = useList<Client & { visits: number; last_day: string }>(
    'services/' + item.id + '/clients',
  )
  return (
    <Modal title={item.name} close={close}>
      <p className="mb-4">Клиенты, посетившие процедуру</p>
      <Table cols={['Клиент', 'Визиты', 'Последний']} empty={!data.length} error={error}>
        {data.map((c) => (
          <tr key={c.id}>
            <td>
              {c.name}
              <small>{c.phone}</small>
            </td>
            <td data-label="Визиты">{c.visits}</td>
            <td data-label="Последний визит">{ru(c.last_day)}</td>
          </tr>
        ))}
      </Table>
    </Modal>
  )
}
export function Services({ user }: { user: User }) {
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState<Partial<Service>>()
  const [item, setItem] = useState<Service>()
  const [all, setAll] = useState(false)
  const admin = user.role === 'admin'
  const { data, refresh, error } = useList<Service>(
    'services?q=' + encodeURIComponent(q) + '&all=' + Number(all),
  )
  const cols = ['Услуга', 'Раздел', 'Время, мин', 'Цена, ₽']
  const visible = data.filter((x) => x.active !== false)
  return (
    <>
      <header>
        <div>
          <h1>Прайс-лист</h1>
          <p>Санаторий «Исток» на {ru(today())}</p>
        </div>
        <div className="flex gap-2 flex-wrap noprint">
          <Exports
            file={'Услуги-' + today()}
            rows={[cols, ...visible.map((s) => [s.name, s.category, s.minutes, s.price])]}
          />
          {admin && (
            <button className="outlineBtn" onClick={() => setEdit({})}>
              <Plus />
              Услуга
            </button>
          )}
        </div>
      </header>
      <section className="panel">
        <div className="toolbar">
          <SearchBox value={q} set={setQ} placeholder="Услуга или раздел" />
          {admin && (
            <label className="check">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
              Показать архив
            </label>
          )}
        </div>
        <Table
          cols={user.role === 'specialist' ? cols : [...cols, '']}
          empty={!data.length}
          error={error}
        >
          {data.map((s) => (
            <tr key={s.id} className={s.active === false ? 'noprint opacity-60' : ''}>
              <td>
                <div className="person">
                  <ServiceIcon name={s.name} />
                  <b>{s.name}</b>
                </div>
                {s.active === false && <small>В архиве</small>}
              </td>
              <td data-label="Раздел">{s.category}</td>
              <td data-label="Время, мин">{s.minutes}</td>
              <td data-label="Цена">{rub(s.price)}</td>
              {user.role !== 'specialist' && (
                <td className="noprint">
                  <div className="flex gap-3 justify-end items-center">
                    <button className="link" onClick={() => setItem(s)}>
                      Посетители
                    </button>
                    {admin && (
                      <button
                        className="iconBtn"
                        aria-label="Изменить услугу"
                        onClick={() => setEdit(s)}
                      >
                        <Pencil />
                      </button>
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </Table>
      </section>
      {item && <Visitors item={item} close={() => setItem(undefined)} />}
      {edit && (
        <Modal
          title={edit.id ? 'Изменить услугу' : 'Новая услуга'}
          close={() => setEdit(undefined)}
        >
          <Form
            save={async (f) => {
              await api('services', {
                id: edit.id,
                ...Object.fromEntries(f),
                active: f.has('active'),
              })
              setEdit(undefined)
              refresh()
            }}
          >
            <label>
              Название
              <input name="name" required minLength={3} maxLength={100} defaultValue={edit.name} />
            </label>
            <label>
              Раздел
              <input
                name="category"
                required
                minLength={3}
                maxLength={60}
                defaultValue={edit.category}
              />
            </label>
            <div className="pair">
              <label>
                Время, мин
                <input
                  name="minutes"
                  type="number"
                  min={5}
                  max={180}
                  required
                  defaultValue={edit.minutes}
                />
              </label>
              <label>
                Цена, ₽
                <input
                  name="price"
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  defaultValue={edit.price}
                />
              </label>
            </div>
            <label className="check">
              <input type="checkbox" name="active" defaultChecked={edit.active ?? true} />
              Доступна для записи
            </label>
          </Form>
        </Modal>
      )}
    </>
  )
}
export function Personnel({ user }: { user: User }) {
  const { data, refresh, error } = useList<Staff>('staff')
  const admin = user.role === 'admin'
  const services = useList<Service>('services?all=' + Number(admin))
  const [edit, setEdit] = useState<Partial<Staff>>()
  return (
    <>
      <header>
        <h1>Специалисты</h1>
        {admin && (
          <button className="primary" onClick={() => setEdit({})}>
            <Plus />
            Специалист
          </button>
        )}
      </header>
      <section className="roster">
        {error && <p role="alert">{error}</p>}
        {data.map((w) => (
          <article key={w.id} className="panel">
            <div className="flex items-center justify-between">
              <span className={'avatar tone' + (w.id % 4)}>{initials(w.name)}</span>
              {admin && (
                <button aria-label="Редактировать" className="iconBtn" onClick={() => setEdit(w)}>
                  <Pencil />
                </button>
              )}
            </div>
            <h2>{w.name}</h2>
            <p>
              {w.specialty} · каб. {w.office}
            </p>
            <div className="tags">
              {services.data
                .filter((s) => w.service_ids.includes(s.id))
                .map((s) => (
                  <span key={s.id}>{s.name}</span>
                ))}
              {!w.service_ids.length && <p>Нет назначенных услуг</p>}
            </div>
          </article>
        ))}
      </section>
      {edit && (
        <Modal title="Карточка специалиста" close={() => setEdit(undefined)}>
          <Form
            save={async (f) => {
              await api('staff', {
                id: edit.id,
                ...Object.fromEntries(f),
                service_ids: f.getAll('services'),
              })
              setEdit(undefined)
              refresh()
            }}
          >
            <label>
              ФИО
              <input name="name" minLength={3} required defaultValue={edit.name} />
            </label>
            <label>
              Специальность
              <input name="specialty" minLength={3} required defaultValue={edit.specialty} />
            </label>
            <label>
              Кабинет
              <input name="office" required maxLength={12} defaultValue={edit.office} />
            </label>
            <fieldset>
              <legend className="mb-2 font-bold">Услуги</legend>
              {services.data.map((s) => (
                <label key={s.id} className="check mb-2">
                  <input
                    name="services"
                    type="checkbox"
                    value={s.id}
                    defaultChecked={edit.service_ids?.includes(s.id)}
                  />
                  {s.name}
                  {s.active === false ? ' (архив)' : ''}
                </label>
              ))}
            </fieldset>
          </Form>
        </Modal>
      )}
    </>
  )
}
