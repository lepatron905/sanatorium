import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 ** 2 }, (err, key) =>
      err ? reject(err) : resolve(key),
    )
  })
}
export async function hash(password: string) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await derive(password, salt)).toString('hex')
}
export async function verify(password: string, stored: string) {
  const [salt, key] = stored.split(':')
  return timingSafeEqual(await derive(password, salt), Buffer.from(key, 'hex'))
}
