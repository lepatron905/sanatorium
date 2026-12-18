import { Flower2, Waves, Activity, Zap, Footprints, SunMedium, Sprout } from 'lucide-react'
function symbol(name: string) {
  const text = name.toLowerCase()
  if (text.includes('ванн')) return Waves
  if (text.includes('ходьб')) return Footprints
  if (text.includes('гимнаст')) return Activity
  if (text.includes('магнит')) return SunMedium
  if (text.includes('электро')) return Zap
  if (text.includes('массаж')) return Flower2
  return Sprout
}
export function ServiceIcon({ name }: { name: string }) {
  const Icon = symbol(name)
  const color =
    Icon === Waves
      ? 'water'
      : Icon === Activity || Icon === Footprints
        ? 'leaf'
        : Icon === Flower2
          ? 'rose'
          : 'sun'
  return (
    <span aria-hidden="true" className={'serviceIcon ' + color}>
      <Icon />
    </span>
  )
}
