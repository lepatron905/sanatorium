import { randomBytes, createHash } from 'node:crypto'
import { Router, type Request, type RequestHandler } from 'express'
import { z } from 'zod'
import { rows, transaction } from './db.js'
import { hash, verify } from './password.js'

type Role = 'admin' | 'registrar' | 'specialist'
type User = { id: number; role: Role; name: string; staff_id: number | null; login: string }
declare global {
  namespace Express {
    interface Request {
      user: User
    }
  }
}

const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const token = (req: Request) =>
  digest(req.headers.cookie?.match(/(?:^|; *)san=([a-f0-9]{64})/)?.[1] || '')
const attempts = new Map<string, { count: number; until: number }>()
const cookie = {
  httpOnly: true,
  sameSite: 'strict' as const,
  path: '/',
  secure: process.env.HTTPS === '1',
}
export const auth = Router()
export const allow =
  (...roles: Role[]): RequestHandler =>
  (req, res, next) => {
    if (roles.includes(req.user.role)) return next()
    res.status(403).json({ error: 'Недостаточно прав' })
  }
export const password = z.string().min(8).max(128)
auth.post('/login', async (req, res) => {
  const input = z
    .object({ login: z.string().trim().min(1).max(40), password: z.string().min(1).max(128) })
    .parse(req.body)
  const key = req.ip || 'local'
  let attempt = attempts.get(key)
  if (!attempt || attempt.until < Date.now()) {
    attempt = { count: 0, until: Date.now() + 60000 }
    attempts.set(key, attempt)
  }
  if (++attempt.count > 10)
    return res.status(429).json({ error: 'Много попыток. Подождите минуту.' })
  const [user] = await rows('SELECT * FROM users WHERE login=$1 AND active', [input.login])
  if (!user || !(await verify(input.password, user.password_hash))) {
    return res.status(401).json({ error: 'Неверный логин или пароль' })
  }
  attempts.delete(key)
  const secret = randomBytes(32).toString('hex')
  await rows('INSERT INTO sessions(token_hash,user_id) VALUES($1,$2)', [digest(secret), user.id])
  res.cookie('san', secret, { ...cookie, maxAge: 8 * 3600000 }).json({ ok: true })
})
auth.use(async (req, res, next) => {
  const [user] = await rows(
    'SELECT u.id,u.name,u.login,u.role,u.staff_id FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active',
    [token(req)],
  )
  if (!user) return res.status(401).json({ error: 'Войдите в систему' })
  req.user = user as User
  next()
})
auth.get('/me', (req, res) => {
  res.json(req.user)
})
auth.post('/logout', async (req, res) => {
  await rows('DELETE FROM sessions WHERE token_hash=$1', [token(req)])
  res.clearCookie('san', cookie).json({ ok: true })
})
auth.post('/password', async (req, res) => {
  const data = z.object({ old: z.string().max(128), password }).parse(req.body)
  const [user] = await rows('SELECT password_hash FROM users WHERE id=$1', [req.user.id])
  if (!(await verify(data.old, user.password_hash)))
    return res.status(400).json({ error: 'Текущий пароль неверен' })
  const value = await hash(data.password)
  await transaction(async (db) => {
    await db.query('UPDATE users SET password_hash=$1 WHERE id=$2', [value, req.user.id])
    await db.query('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [
      req.user.id,
      token(req),
    ])
  })
  res.json({ ok: true })
})
