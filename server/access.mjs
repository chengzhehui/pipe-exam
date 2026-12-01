import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const codeFile = process.env.EXAM_ACCESS_FILE || join(process.cwd(), 'data/runtime/access/codes.json')
const salt = randomBytes(16)
const passwordHash = scryptSync(process.env.EXAM_ADMIN_PASSWORD || 'njncc123', salt, 32)
const sessions = new Map(), failures = new Map()
const cookieName = 'pipe_exam_admin'
const sessionMs = 8 * 60 * 60 * 1000
const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export class AccessError extends Error {
  constructor(status, zh, en) { super(en); this.status = status; this.publicError = { zh, en } }
}
function loadCodes() {
  if (!existsSync(codeFile)) return []
  const saved = JSON.parse(readFileSync(codeFile, 'utf8'))
  if (saved.version !== 1 || !Array.isArray(saved.codes)) throw new Error('Invalid access-code store')
  return saved.codes
}
function saveCodes(codes) {
  mkdirSync(dirname(codeFile), { recursive: true })
  const temporary = `${codeFile}.${randomBytes(8).toString('hex')}.tmp`
  writeFileSync(temporary, JSON.stringify({ version: 1, codes }, null, 2), { mode: 0o600 })
  renameSync(temporary, codeFile)
}
function sessionToken(req) {
  return (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1)
}
function checkOrigin(req) {
  if (!req.headers.origin) return
  try { if (new URL(req.headers.origin).host === req.headers.host) return } catch { /* reject invalid origin */ }
  throw new AccessError(403, '请从本站页面操作。', 'Please use this site to perform this action.')
}
function setSessionCookie(req, res, token, maxAge) {
  res.setHeader('Set-Cookie', `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${maxAge}${req.socket.encrypted ? '; Secure' : ''}`)
}
function prune() {
  const now = Date.now()
  for (const [key, expiry] of sessions) if (expiry <= now) sessions.delete(key)
  for (const [key, item] of failures) if (item.until <= now) failures.delete(key)
}
export function requireAdmin(req) {
  checkOrigin(req); prune()
  if (!sessions.has(sessionToken(req))) throw new AccessError(401, '请先输入管理员密码登录。', 'Please log in with the administrator password.')
}
export function loginAdmin(req, res, password) {
  checkOrigin(req); prune()
  const ip = req.socket.remoteAddress
  const previous = failures.get(ip)
  if (previous?.count >= 5) throw new AccessError(429, '密码错误次数过多，请15分钟后再试。', 'Too many incorrect passwords. Try again in 15 minutes.')
  const supplied = typeof password === 'string' && password.length <= 200 ? password : ''
  if (!timingSafeEqual(scryptSync(supplied, salt, 32), passwordHash)) {
    failures.set(ip, { count: (previous?.count || 0) + 1, until: previous?.until || Date.now() + 15 * 60 * 1000 })
    throw new AccessError(401, '管理员密码不正确。', 'Incorrect administrator password.')
  }
  failures.delete(ip)
  sessions.delete(sessionToken(req))
  const token = randomBytes(32).toString('hex')
  sessions.set(token, Date.now() + sessionMs)
  setSessionCookie(req, res, token, sessionMs / 1000)
}
export function logoutAdmin(req, res) {
  checkOrigin(req)
  sessions.delete(sessionToken(req))
  setSessionCookie(req, res, '', 0)
}
export function listExamCodes() { return loadCodes().slice().reverse() }
export function generateExamCodes(count = 1, assignments = []) {
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new AccessError(400, '每次可生成1—100个验证码。', 'Generate between 1 and 100 codes at a time.')
  const codes = loadCodes(), existing = new Set(codes.map(row => row.code)), created = []
  for (let i = 0; i < count; i++) {
    let code
    do { code = Array.from({ length: 5 }, () => alphabet[randomInt(alphabet.length)]).join('') }
    while (existing.has(code) || code === 'NJNCC' || !/[A-Z]/.test(code) || !/[0-9]/.test(code))
    existing.add(code)
    created.push({ code, createdAt: new Date().toISOString(), usedAt: null, candidateName: null, attemptId: null, ...(assignments[i] || {}) })
  }
  saveCodes([...codes, ...created])
  return created
}
// Synchronous creation + durable consumption run in one Node event-loop turn.
// No await is allowed between validation and saving usage, so concurrent requests cannot reuse a code.
export function redeemExamCode(value, create, identity) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (!/^[A-Z0-9]{5}$/.test(code)) throw new AccessError(403, '请输入5位考试验证码。', 'Enter a five-character exam access code.')
  if (code === 'NJNCC') return create()
  const codes = loadCodes(), row = codes.find(row => row.code === code && !row.usedAt)
  if (!row) throw new AccessError(403, '验证码无效或已使用，请联系管理员。', 'Code is invalid or already used. Contact the administrator.')
  if (row.preparedAttemptId && identity) {
    const name = String(identity.name || '').trim().replace(/\s+/g, ' ')
    if (name.toLowerCase() !== row.candidateName.toLowerCase() || identity.examType !== row.examType) throw new AccessError(403, '姓名或考试工种与预分配名单不一致，请核对后重试。', 'Name or trade does not match the assigned roster. Check and try again.')
  }
  const attempt = create(row) // A failed attempt creation must leave the code available.
  if (attempt?.then) throw new Error('Access-code redemption requires synchronous attempt creation')
  row.usedAt = new Date().toISOString(); row.candidateName = attempt.name; row.attemptId = attempt.id
  saveCodes(codes)
  return attempt
}
