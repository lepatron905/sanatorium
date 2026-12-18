import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { today, shift, ru } from './shared'

export function Calendar({ day, pick }: { day: string; pick: (value: string) => void }) {
  const [month, setMonth] = useState(day.slice(0, 7) + '-01')
  const date = new Date(month + 'T12:00')
  const first = shift(month, -((date.getDay() + 6) % 7))
  const length = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  const cells = Math.ceil((((date.getDay() + 6) % 7) + length) / 7) * 7
  const current = today()
  function change(offset: number) {
    const next = new Date(month + 'T00:00Z')
    next.setUTCMonth(next.getUTCMonth() + offset)
    setMonth(next.toISOString().slice(0, 10))
  }
  return (
    <div className="month panel">
      <div className="flex items-center justify-between">
        <h2 className="first-letter:uppercase">
          {date.toLocaleDateString('ru-RU', { month: 'long' })} {date.getFullYear()}
        </h2>
        <div className="flex gap-1">
          <button className="iconBtn" aria-label="Предыдущий месяц" onClick={() => change(-1)}>
            <ChevronLeft />
          </button>
          <button className="iconBtn" aria-label="Следующий месяц" onClick={() => change(1)}>
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="days">
        {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((x) => (
          <small key={x}>{x}</small>
        ))}
        {Array.from({ length: cells }, (_, i) => {
          const value = shift(first, i)
          return (
            <button
              key={value}
              aria-label={ru(value)}
              aria-pressed={day === value}
              aria-current={value === current ? 'date' : undefined}
              className={value.slice(0, 7) !== month.slice(0, 7) ? 'faint' : ''}
              onClick={() => pick(value)}
            >
              {Number(value.slice(-2))}
            </button>
          )
        })}
      </div>
      <button
        className="today"
        onClick={() => {
          setMonth(current.slice(0, 7) + '-01')
          pick(current)
        }}
      >
        Сегодня
      </button>
    </div>
  )
}
