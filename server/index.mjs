import { gzipSync } from 'node:zlib'
import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAttempt, examStats, getAttempt, saveAnswer, submitAttempt, advanceAttempt, expireActiveAttempts, startPreparedAttempt } from './exam.mjs'
import { AccessError, loginAdmin, logoutAdmin, requireAdmin, listExamCodes, generateExamCodes, redeemExamCode } from './access.mjs'
import { examTypeForPath } from '../src/examTypes.js'
import { processingOverview,submissionWorker } from './submission-worker.mjs'
import { allocatePapers, allocatedPaper, selectedPapers } from './paper-allocation.mjs'
import { autoImportRuntime } from '../scripts/sync-runtime.mjs'
import { acquireRuntimeLock } from './runtime-lock.mjs'
import { attemptDir } from './attempt-store.mjs'
import { dirname } from 'node:path'

const appRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const distRoot = resolve(appRoot, 'dist')
const port = Number(process.env.PORT || 8117)
const createTimes = new Map()

function json(res, status, data) {
  const payload = Buffer.from(JSON.stringify(data))
  const compressed = payload.length > 2048
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Exam-Server-Time': String(Date.now()), 'X-Content-Type-Options': 'nosniff', ...(compressed ? { 'Content-Encoding': 'gzip' } : {}) })
  res.end(compressed ? gzipSync(payload) : payload)
}

async function body(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 8 * 1024 * 1024) throw new Error('Request body is too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

function allowCreate(ip) {
  const now = Date.now()
  const current = (createTimes.get(ip) || []).filter(time => now - time < 60_000)
  if (current.length >= 10) return false
  current.push(now)
  createTimes.set(ip, current)
  return true
}

async function handleApi(req, res, pathname) {
  try {
    if (pathname === '/api/health' && req.method === 'GET') return json(res, 200, { ok: true, ...examStats() })
    if (pathname === '/api/admin/login' && req.method === 'POST') {
      loginAdmin(req, res, (await body(req)).password)
      return json(res, 200, { ok: true })
    }
    if (pathname === '/api/admin/logout' && req.method === 'POST') {
      logoutAdmin(req, res)
      return json(res, 200, { ok: true })
    }
    if (pathname.startsWith('/api/admin/')) {
      requireAdmin(req)
      if (pathname === '/api/admin/session' && req.method === 'GET') return json(res, 200, { ok: true })
      if (pathname === '/api/admin/codes' && req.method === 'GET') return json(res, 200, { codes: listExamCodes() })
      if (pathname === '/api/admin/codes' && req.method === 'POST') return json(res, 201, { codes: generateExamCodes((await body(req)).count) })
      if (pathname === '/api/admin/papers' && req.method === 'POST') return json(res, 201, allocatePapers(await body(req)))
      if (pathname === '/api/admin/papers/export' && req.method === 'POST') {
        const papers = selectedPapers((await body(req)).codes)
        const { exportPapersPdf } = await import('./paper-pdf.mjs')
        const controller = new AbortController()
        const abort = () => { if (!res.writableEnded) controller.abort() }
        res.once('close', abort)
        try {
          const bytes = await exportPapersPdf(papers, { port: Number(process.env.EXAM_PDF_WEB_PORT || req.socket.localPort), cookie: req.headers.cookie, signal: controller.signal })
          res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="exam-papers-${new Date().toISOString().slice(0,10)}.pdf"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
          res.end(bytes)
        } finally { res.removeListener('close', abort) }
        return
      }
      const paperMatch = pathname.match(/^\/api\/admin\/papers\/([a-f0-9-]{36})$/)
      if (paperMatch && req.method === 'GET') return json(res, 200, allocatedPaper(paperMatch[1]))
      if (pathname === '/api/admin/processing' && req.method === 'GET') return json(res,200,processingOverview())
      const retry=pathname.match(/^\/api\/admin\/processing\/([a-f0-9-]{36})\/retry$/)
      if(retry && req.method==='POST')return json(res,submissionWorker.retry(retry[1])?200:404,{ok:true})
    }
    if (pathname === '/api/attempts' && req.method === 'POST') {
      if (!allowCreate(req.socket.remoteAddress || 'unknown')) return json(res, 429, { error: { zh: '请求过于频繁，请稍后重试。', en: 'Too many requests. Please try again later.' } })
      const payload = await body(req)
      return json(res, 201, redeemExamCode(payload.code, row => row?.preparedAttemptId ? startPreparedAttempt(row.preparedAttemptId) : createAttempt(payload.name, payload.examType), { name: payload.name, examType: payload.examType || 'pipe' }))
    }
    const match = pathname.match(/^\/api\/attempts\/([a-f0-9-]{36})(?:\/(answers|submit|next))?$/)
    if (match) {
      const [, id, action] = match
      if (action === 'next' && req.method === 'POST') {
        const payload = await body(req)
        const attempt = advanceAttempt(id, String(payload.questionId || ''), payload.answer)
        return json(res, attempt ? 200 : 404, attempt || { error: { zh: '考试记录不存在。', en: 'Exam attempt not found.' } })
      }
      if (!action && req.method === 'GET') {
        const attempt = getAttempt(id)
        return json(res, attempt ? 200 : 404, attempt || { error: { zh: '考试记录不存在。', en: 'Exam attempt not found.' } })
      }
      if (action === 'answers' && req.method === 'PUT') {
        const payload = await body(req)
        const attempt = saveAnswer(id, String(payload.questionId || ''), typeof payload.answer === 'string' ? payload.answer.toUpperCase() : payload.answer, payload.draft === true)
        return json(res, attempt ? 200 : 404, attempt || { error: { zh: '考试记录不存在。', en: 'Exam attempt not found.' } })
      }
      if (action === 'submit' && req.method === 'POST') {
        const payload = await body(req)
        const attempt = await submitAttempt(id, payload.drafts)
        return json(res, attempt ? 200 : 404, attempt || { error: { zh: '考试记录不存在。', en: 'Exam attempt not found.' } })
      }
    }
    json(res, 404, { error: { zh: '接口不存在。', en: 'API endpoint not found.' } })
  } catch (error) {
    if (error instanceof AccessError) return json(res, error.status, { error: error.publicError })
    console.error('Exam API error:', error)
    if (/Name must|Invalid answer|Question is|already submitted|Request body is too large|Invalid attempt ID|All ten questions/.test(error.message)) {
      return json(res, 400, { error: { zh: '请求内容无效，请检查输入。', en: 'Invalid request. Please check your input.' } })
    }
    if (/valid published questions/.test(error.message)) return json(res, 503, { error: { zh: '已发布的有效题目不足10道。', en: 'Fewer than 10 valid published questions are available.' } })
    return json(res, 503, { error: { zh: '服务暂时不可用，请稍后重试。', en: 'Service is temporarily unavailable. Please try again later.' } })
  }
}

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.b3dm': 'application/octet-stream', '.glb': 'model/gltf-binary',
  '.gz': 'application/gzip', '.wasm': 'application/wasm', '.pdf': 'application/pdf',
}

function serveStatic(res, pathname) {
  const clean = decodeURIComponent(pathname)
  const target = resolve(distRoot, `.${clean === '/' || examTypeForPath(clean) ? '/index.html' : clean}`)
  if (!target.startsWith(`${distRoot}${sep}`)) return json(res, 403, { error: 'Forbidden' })
  if (!existsSync(target) || !statSync(target).isFile()) return json(res, 404, { error: 'File not found' })
  const file = target
  res.writeHead(200, {
    'Content-Type': mime[extname(file).toLowerCase()] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600',
    ...(file.endsWith('.json.gz') ? { 'Content-Encoding': 'gzip', 'Content-Type': 'application/json; charset=utf-8' } : {}),
  })
  createReadStream(file).pipe(res)
}

export function startServer() {
  autoImportRuntime({ root: appRoot })
  const releaseLock = acquireRuntimeLock(dirname(attemptDir))
  const server = createServer((req, res) => {
    let pathname
    try { pathname = new URL(req.url, 'http://127.0.0.1').pathname }
    catch { return json(res, 400, { error: 'Bad URL' }) }
    if (pathname.startsWith('/api/')) return void handleApi(req, res, pathname)
    if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' })
    try { serveStatic(res, pathname) }
    catch (error) { console.error('Static file error:', error); json(res, 404, { error: 'Not found' }) }
  })
  server.listen(port, '0.0.0.0', () => console.log(`Pipe exam API listening on http://0.0.0.0:${port}`))
  submissionWorker.start()
  expireActiveAttempts()
  const timingWorker = setInterval(expireActiveAttempts, 1000)
  timingWorker.unref()
  server.once('close',()=>{ clearInterval(timingWorker); submissionWorker.stop(); releaseLock() })
  server.once('error', error=>{ releaseLock(); clearInterval(timingWorker); submissionWorker.stop(); console.error('Exam service failed:',error.message);process.exitCode=1 })
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) startServer()
