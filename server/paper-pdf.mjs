import { existsSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { chromium } from 'playwright-core'
import { PDFDocument, degrees } from 'pdf-lib'
import { AccessError } from './access.mjs'
import { paperFigures } from '../src/paperFigures.js'

let exporting = false
const publicRoot = fileURLToPath(new URL('../public', import.meta.url))

export function drawingSheets(paper) {
  return paperFigures(paper).figures.filter(figure => figure.kind === 'pdf').map(figure => {
    const view = figure.view
    const url = new URL(view.pdfUrl, 'http://exam.local')
    const path = resolve(publicRoot, '.' + decodeURIComponent(url.pathname))
    const page = Number(new URLSearchParams(url.hash.slice(1)).get('page') || 1)
    if (url.origin !== 'http://exam.local' || !path.startsWith(publicRoot + sep) || !path.endsWith('.pdf') || !Number.isSafeInteger(page) || page < 1) throw new Error('Invalid paper drawing reference')
    return { number: figure.number, questionNumber: figure.questionNumbers[0], path, page }
  })
}

export async function appendDrawingSheets(merged, paper, code, { number, stamp } = {}) {
  for (const sheet of drawingSheets(paper).filter(sheet => number === undefined || sheet.number === number)) {
    const original = await PDFDocument.load(readFileSync(sheet.path))
    if (sheet.page > original.getPageCount()) throw new Error('Drawing page does not exist')
    const [page] = await merged.copyPages(original, [sheet.page - 1])
    // Match the question's figure number while retaining the original vector artwork and page size.
    if (stamp) {
      const image = await merged.embedPng(stamp), width = 130, height = 22
      const size = page.getSize(), rotation = ((page.getRotation().angle % 360) + 360) % 360
      const position = rotation === 90 ? {x:height+8,y:8} : rotation === 180 ? {x:width+8,y:height+8} : rotation === 270 ? {x:size.width-height-8,y:size.height-8} : {x:8,y:size.height-height-8}
      page.drawImage(image,{...position,width,height,rotate:degrees(rotation)})
    } else page.drawText(`Figure ${sheet.number}`, { x: 8, y: 4, size: 10 })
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
        const pdfOptions = { format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
          headerTemplate: '<span></span>', footerTemplate: `<div style="font-size:9px;width:100%;text-align:center;color:#64748b">${assignment.code} · <span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
          margin: { top: '12mm', right: '12mm', bottom: '15mm', left: '12mm' } }
        // Render text in a separate document with no image/model DOM, not merely hidden attachments.
        const textPage = await context.newPage()
        let document
        try {
          await textPage.goto(`${base}/#paper=${paper.id}&mode=questions`,{waitUntil:'domcontentloaded',timeout:30000})
          await textPage.waitForFunction(()=>document.querySelector('[data-paper-state]')?.getAttribute('data-paper-state')==='ready',{timeout:30000})
          document = await PDFDocument.load(await textPage.pdf(pdfOptions))
        } finally { await textPage.close() }
        const { figures } = paperFigures(paper)
        for (const copied of await merged.copyPages(document,document.getPageIndices())) merged.addPage(copied)
        for (const figure of figures) {
          if (figure.kind === 'pdf') {
            const stamp = await page.evaluate(number => {
              const canvas=document.createElement('canvas');canvas.width=390;canvas.height=66
              const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,390,66);ctx.fillStyle='#17232b';ctx.font='bold 32px Arial,"Microsoft YaHei","PingFang SC",sans-serif';ctx.fillText(`图${number} / Figure ${number}`,12,44)
              return canvas.toDataURL('image/png').split(',')[1]
            },figure.number)
            await appendDrawingSheets(merged,paper,assignment.code,{number:figure.number,stamp:Buffer.from(stamp,'base64')})
          } else {
            const attachmentStyle = await page.addStyleTag({content:`@media print{.paper-text,.paper-attachment{display:none!important}.paper-attachment[data-figure="${figure.number}"]{display:flex!important;break-before:auto!important}}`})
            const attachmentDocument = await PDFDocument.load(await page.pdf(pdfOptions))
            await attachmentStyle.evaluate(element=>element.remove())
            if(attachmentDocument.getPageCount()!==1) throw new Error('A figure did not fit its attachment page')
            const [attachment] = await merged.copyPages(attachmentDocument,[0])
            merged.addPage(attachment)
          }
        }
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
