import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  CalendarDays,
  UsersRound,
  Stethoscope,
  Flower2,
  ChartNoAxesCombined,
  ShieldCheck,
  History,
  LogOut,
  KeyRound,
  ChevronDown,
  Eye,
  EyeOff,
  UserRound,
  Settings2,
  Menu,
  X,
} from 'lucide-react'
import { api, Form, Modal, roles, initials, type User } from './shared'
import Schedule from './Schedule'
import { Clients, Services, Personnel } from './Directories'
import { Report, Log, Users } from './Reports'
import '@fontsource-variable/manrope'
import './style.css'

function Brand() {
  return (
    <div className="brand">
      <svg
        width="48"
        height="46"
        viewBox="0 0 52 48"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M15 25a11 11 0 0 1 22 0" fill="#e2ae61" stroke="none" />
        {Array.from({ length: 13 }, (_, i) => (
          <path
            key={i}
            d={i % 2 ? 'M26 6V10' : 'M26 3V10'}
            transform={'rotate(' + (i - 6) * 14 + ' 26 25)'}
            stroke="#ae762e"
          />
        ))}
        {[0, 5, 10].map((i) => (
          <path
            key={i}
            d="M4 28 Q10 24 17 28T31 28T47 28"
            transform={'translate(' + i * 0.45 + ' ' + i + ') scale(' + (1 - i * 0.017) + ' 1)'}
          />
        ))}
      </svg>
      <div>
        Исток<small>Санаторий</small>
      </div>
    </div>
  )
}
const pages = [
  { name: 'Расписание', icon: CalendarDays, view: Schedule, access: 'any' },
  { name: 'Клиенты', icon: UsersRound, view: Clients, access: 'desk' },
  { name: 'Услуги', icon: Flower2, view: Services, access: 'any' },
  { name: 'Специалисты', icon: Stethoscope, view: Personnel, access: 'desk' },
  { name: 'Отчёты', icon: ChartNoAxesCombined, view: Report, access: 'desk' },
  { name: 'Пользователи', icon: ShieldCheck, view: Users, access: 'admin' },
  { name: 'Журнал событий', icon: History, view: Log, access: 'admin' },
]
function Workspace({ user, exit }: { user: User; exit: () => void }) {
  const [page, setPage] = useState(pages[0])
  const [password, setPassword] = useState(false)
  const [menu, setMenu] = useState('')
  const [issue, setIssue] = useState('')
  const View = page.view
  const toggle = (id: string) => setMenu(menu === id ? '' : id)
  useEffect(() => {
    function dismiss(e: Event) {
      if (!(e.target as Element).closest('.popup')) setMenu('')
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenu('')
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  const links = (admin: boolean) =>
    pages
      .filter((p) =>
        admin
          ? user.role === 'admin' && p.access === 'admin'
          : p.access === 'any' || (p.access === 'desk' && user.role !== 'specialist'),
      )
      .map((p) => (
        <button
          key={p.name}
          aria-current={page === p ? 'page' : undefined}
          onClick={() => {
            setPage(p)
            setMenu('')
            window.scrollTo(0, 0)
          }}
        >
          <p.icon />
          {p.name}
        </button>
      ))
  return (
    <>
      <div className="mast noprint">
        <div className="mastInner">
          <div className="popup mobileNav">
            <button
              className="iconBtn"
              aria-label="Меню"
              aria-expanded={menu === 'nav'}
              onClick={() => toggle('nav')}
            >
              {menu === 'nav' ? <X /> : <Menu />}
            </button>
            {menu === 'nav' && (
              <nav className="popover">
                {links(false)}
                {links(true)}
              </nav>
            )}
          </div>
          <Brand />
          <nav className="desktopNav">{links(false)}</nav>
          <div className="account">
            {user.role === 'admin' && (
              <div className="popup admin">
                <button
                  className="iconBtn"
                  aria-label="Управление"
                  title="Управление"
                  aria-expanded={menu === 'admin'}
                  onClick={() => toggle('admin')}
                >
                  <Settings2 />
                </button>
                {menu === 'admin' && <div className="popover">{links(true)}</div>}
              </div>
            )}
            <div className="popup">
              <button
                className="profile"
                aria-label="Профиль"
                aria-expanded={menu === 'profile'}
                onClick={() => toggle('profile')}
              >
                <span className="avatar">{initials(user.name)}</span>
                <span className="userName">
                  {user.name}
                  <small>{roles[user.role]}</small>
                </span>
                <ChevronDown />
              </button>
              {menu === 'profile' && (
                <div className="popover">
                  <p>
                    {user.name}
                    <small>{roles[user.role]}</small>
                  </p>
                  <button
                    onClick={() => {
                      setMenu('')
                      setPassword(true)
                    }}
                  >
                    <KeyRound />
                    Сменить пароль
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await api('logout', {})
                        exit()
                      } catch {
                        setIssue('Ошибка выхода. Повторите попытку.')
                      }
                    }}
                  >
                    <LogOut />
                    Выйти
                  </button>
                  {issue && <p role="alert">{issue}</p>}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <main>
        <View user={user} />
      </main>
      {password && (
        <Modal title="Смена пароля" close={() => setPassword(false)}>
          <Form
            save={async (f) => {
              await api('password', Object.fromEntries(f))
              setPassword(false)
            }}
          >
            <label>
              Текущий пароль
              <input name="old" type="password" autoComplete="current-password" required />
            </label>
            <label>
              Новый пароль
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
              />
            </label>
            <p>После смены пароля остальные сеансы завершатся.</p>
          </Form>
        </Modal>
      )}
    </>
  )
}
function App() {
  const [user, setUser] = useState<User | null>()
  const [visible, setVisible] = useState(false)
  const load = () => api<User>('me').then(setUser)
  useEffect(() => {
    load().catch(() => setUser(null))
    const expire = () => setUser(null)
    window.addEventListener('expired', expire)
    return () => window.removeEventListener('expired', expire)
  }, [])
  if (user === undefined) return null
  if (user) return <Workspace user={user} exit={() => setUser(null)} />
  return (
    <div className="login">
      <div className="postcard" aria-hidden="true" />
      <section>
        <Brand />
        <div className="welcome">
          <h1>С возвращением</h1>
          <p>Войдите в кабинет сотрудника санатория</p>
          <Form
            label="Войти"
            save={async (f) => {
              await api('login', Object.fromEntries(f))
              setVisible(false)
              await load()
            }}
          >
            <label htmlFor="login">Логин</label>
            <div className="credential">
              <UserRound />
              <input
                id="login"
                name="login"
                placeholder="Введите логин"
                autoComplete="username"
                required
              />
            </div>
            <label htmlFor="password">Пароль</label>
            <div className="credential">
              <KeyRound />
              <input
                id="password"
                name="password"
                type={visible ? 'text' : 'password'}
                placeholder="Введите пароль"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </Form>
        </div>
      </section>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
