import { useState, useEffect, useRef, type ReactNode } from 'react'
import { X, Search, Printer, Download, Inbox } from 'lucide-react'

export type User = {
  id: number
  name: string
  login: string
  role: keyof typeof roles
  staff_id: number | null
  active: boolean
}
export type Service = {
  id: number
  name: string
  category: string
  minutes: number
  price: number
  active?: boolean
}
export type Staff = {
  id: number
  name: string
  specialty: string
  office: string
  service_ids: number[]
}
export type Status = keyof typeof statuses
export const roles = { admin: 'Администратор', registrar: 'Регистратор', specialist: 'Специалист' }
export const statuses = { planned: 'Запланировано', done: 'Проведено', cancelled: 'Отменено' }
export const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date())
export const shift = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
export const ru = (s: string) => s.split('-').reverse().join('.')
export const rub = (v: number) => v.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽'
export const initials = (s: string) =>
  s
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
export const shortName = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .map((w, i) => (i ? w[0] + '.' : w + ' '))
    .join('')

export async function api<T = unknown>(
  path: string,
  body?: unknown,
  method = body ? 'POST' : 'GET',
): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (response.status === 401 && path !== 'login' && path !== 'me')
    window.dispatchEvent(new Event('expired'))
  const data = await response.json()
  if (!response.ok) throw Error(data.error)
  return data
}

export function useList<T>(path: string) {
  const [data, setData] = useState<T[]>([])
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let live = true
    const timer = setTimeout(
      () => {
        api<T[]>(path)
          .then((value) => {
            if (live) {
              setData(value)
              setError('')
            }
          })
          .catch((e) => {
            if (live) {
              setData([])
              setError(e.message)
            }
          })
      },
      path.includes('q=') ? 140 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [path, version])
  return { data, refresh: () => setVersion((v) => v + 1), error }
}
export function SearchBox({
  value,
  set,
  placeholder,
}: {
  value: string
  set: (v: string) => void
  placeholder: string
}) {
  return (
    <label className="search">
      <Search size={17} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => set(e.target.value)}
        type="search"
      />
    </label>
  )
}
export function Table({
  cols,
  children,
  empty,
  error,
}: {
  cols: string[]
  children: ReactNode
  empty: boolean
  error?: string
}) {
  return (
    <div className="overflow-auto">
      <table>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {empty ? (
            <tr>
              <td colSpan={cols.length}>
                <div className="empty">
                  <Inbox />
                  {error || 'Нет данных по выбранным условиям'}
                </div>
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  )
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <div className="flex items-center justify-between mb-5">
        <h2>{title}</h2>
        <button type="button" aria-label="Закрыть" onClick={close}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function Form({
  children,
  save,
  label = 'Сохранить',
}: {
  children: ReactNode
  save: (f: FormData) => Promise<void>
  label?: string
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        setBusy(true)
        setError('')
        try {
          await save(f)
        } catch (err) {
          setError((err as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      {children}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="primary mt-1">
        {busy ? 'Подождите…' : label}
      </button>
    </form>
  )
}
export function Exports({ file, rows }: { file: string; rows: (number | string)[][] }) {
  function csv() {
    const lines = rows.map((row) =>
      row
        .map((v) => {
          const s = String(v)
          const safe = typeof v === 'string' && /^[\s]*[-+=@]/.test(s) ? "'" + s : s
          return '"' + safe.replaceAll('"', '""') + '"'
        })
        .join(';'),
    )
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
    )
    link.download = file + '.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return (
    <div className="flex gap-2 noprint">
      <button className="outlineBtn" onClick={csv}>
        <Download />
        CSV
      </button>
      <button className="primary" onClick={() => window.print()}>
        <Printer />
        Печать
      </button>
    </div>
  )
}
