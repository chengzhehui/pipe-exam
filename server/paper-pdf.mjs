import { existsSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { chromium } from 'playwright-core'
import { PDFDocument } from 'pdf-lib'
import { AccessError } from './access.mjs'

let exporting = false
const publicRoot = fileURLToPath(new URL('../public', import.meta.url))

export function drawingSheets(paper) {
  return paper.questions.flatMap((question, index) => (question.asset.views || []).filter(view => view.pdfUrl).map(view => {
    const url = new URL(view.pdfUrl, 'http://exam.local')
    const path = resolve(publicRoot, '.' + decodeURIComponent(url.pathname))
    const page = Number(new URLSearchParams(url.hash.slice(1)).get('page') || 1)
    if (url.origin !== 'http://exam.local' || !path.startsWith(publicRoot + sep) || !path.endsWith('.pdf') || !Number.isSafeInteger(page) || page < 1) throw new Error('Invalid paper drawing reference')
    return { questionNumber: index + 1, path, page }
  }))
}

export async function appendDrawingSheets(merged, paper, code) {
  for (const sheet of drawingSheets(paper)) {
    const original = await PDFDocument.load(readFileSync(sheet.path))
    if (sheet.page > original.getPageCount()) throw new Error('Drawing page does not exist')
    const [page] = await merged.copyPages(original, [sheet.page - 1])
    // Retain vector artwork, original page size and rotation; label the reference in the outer bottom margin.
    page.drawText(`${code} | Q${sheet.questionNumber} | Drawing reference`, { x: 8, y: 4, size: 7 })
    merged.addPage(page)
  }
}
export function pdfBrowserPath(env = process.env) {
  const candidates = [env.EXAM_PDF_BROWSER_PATH, chromium.executablePath(),
    join(env.PROGRAMFILES || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
    join(env['PROGRAMFILES(X86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
    join(env.LOCALAPPDATA || homedir(), 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']
  return candidates.find(path => path && existsSync(path))
}

export async function exportPapersPdf(papers, { port, cookie, signal }) {
  if (exporting) throw new AccessError(429, '正在导出其他试卷，请稍后重试。', 'Another PDF export is running. Please try again shortly.')
  const executablePath = pdfBrowserPath()
  if (!executablePath) throw new AccessError(503, '服务器未找到Chrome或Edge。可先使用“预览/打印”保存PDF，或在服务器安装Chrome/Edge。', 'Chrome/Edge was not found on the server. Use Preview / Print to save a PDF, or install Chrome/Edge on the server.')
  exporting = true
  let browser
  const abort = () => { void browser?.close().catch(() => {}) }
  try {
    signal?.throwIfAborted()
    browser = await chromium.launch({ executablePath, headless: true, args: ['--enable-unsafe-swiftshader'] })
    signal?.addEventListener('abort', abort, { once: true })
    signal?.throwIfAborted()
    const base = `http://127.0.0.1:${port}`
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 1.5 })
    const token = (cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith('pipe_exam_admin='))?.slice('pipe_exam_admin='.length)
    if (!token) throw new AccessError(401, '请重新登录管理员后台。', 'Please log in to administration again.')
    await context.addCookies([{ name: 'pipe_exam_admin', value: token, domain: '127.0.0.1', path: '/api/admin', httpOnly: true, sameSite: 'Strict' }])
    await context.route('**/*', route => {
      const url = route.request().url()
      return url.startsWith(base + '/') || /^(data:|blob:)/.test(url) ? route.continue() : route.abort()
    })
    const merged = await PDFDocument.create()
    merged.setTitle('Assigned trade examination papers')
    merged.setCreator('Pipe Exam')
    // One paper per page context keeps WebGL and image memory bounded for large rosters.
    for (const { paper, assignment } of papers) {
      signal?.throwIfAborted()
      const page = await context.newPage()
      try {
        await page.goto(`${base}/#paper=${paper.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await page.waitForFunction(() => ['ready', 'error'].includes(document.querySelector('[data-paper-state]')?.getAttribute('data-paper-state')), { timeout: 120000 })
        const state = await page.locator('[data-paper-state]').getAttribute('data-paper-state')
        if (state !== 'ready') throw new Error('Paper images or models could not be rendered')
        await page.waitForFunction(() => [...document.images].every(image => image.complete && image.naturalWidth > 0), { timeout: 15000 })
        const bytes = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
          headerTemplate: '<span></span>', footerTemplate: `<div style="font-size:9px;width:100%;text-align:center;color:#64748b">${assignment.code} · <span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
          margin: { top: '12mm', right: '12mm', bottom: '15mm', left: '12mm' } })
        const document = await PDFDocument.load(bytes)
        for (const copied of await merged.copyPages(document, document.getPageIndices())) merged.addPage(copied)
        await appendDrawingSheets(merged, paper, assignment.code)
      } finally { await page.close() }
    }
    return Buffer.from(await merged.save())
  } catch (error) {
    if (error instanceof AccessError) throw error
    console.error('Paper PDF export failed:', error.message)
    throw new AccessError(503, 'PDF导出未完成，请重试或使用“预览/打印”。试卷和验证码未改变。', 'PDF export did not complete. Retry or use Preview / Print. Papers and access codes remain unchanged.')
  } finally {
    signal?.removeEventListener('abort', abort)
    await browser?.close().catch(() => {})
    exporting = false
  }
}
