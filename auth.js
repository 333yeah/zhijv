import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'

const digest = value => createHash('sha256').update(value).digest()
const lifetime = 12 * 3600

export function createAuth({ AUTH_USER, AUTH_PASSWORD, COOKIE_SECURE, NODE_ENV } = process.env) {
  if (!AUTH_USER?.trim() || !AUTH_PASSWORD || AUTH_PASSWORD.trim().length < 12)
    throw new Error('请在 .env 设置 AUTH_USER 和至少 12 位的 AUTH_PASSWORD')
  const secure = NODE_ENV === 'production' || COOKIE_SECURE === 'true'
  const name = secure ? '__Host-zhiju' : 'zhiju'
  const tokens = new Map()
  const attempts = new Map()
  function cookie(res, token) {
    res.setHeader('Set-Cookie', name + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
      (token ? lifetime : 0) + (secure ? '; Secure' : ''))
  }
  function token(req) {
    return req.headers.cookie?.split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1)
  }
  return {
    valid(req) {
      return tokens.get(token(req)) > Date.now()
    },
    logout(req, res) {
      tokens.delete(token(req))
      cookie(res, '')
      res.end('{}')
    },
    login(req, res, data, fail) {
      const now = Date.now()
      for (const [key, until] of tokens) if (until <= now) tokens.delete(key)
      for (const [ip, entry] of attempts) if (entry.until <= now) attempts.delete(ip)
      const ip = req.socket.remoteAddress
      const entry = attempts.get(ip) || { count: 0, until: now + 60000 }
      if (entry.count >= 8 || attempts.size >= 4096)
        return fail(429, '尝试次数过多，请稍后再试')
      if (typeof data?.password !== 'string' ||
          !timingSafeEqual(digest(data.password), digest(AUTH_PASSWORD)) || data.username !== AUTH_USER) {
        entry.count++
        attempts.set(ip, entry)
        return fail(401, '账号或密码错误')
      }
      attempts.delete(ip)
      tokens.delete(token(req))
      if (tokens.size >= 200) return fail(429, '登录设备过多')
      const id = randomBytes(32).toString('hex')
      tokens.set(id, now + lifetime * 1000)
      cookie(res, id)
      res.end('{}')
    },
  }
}
