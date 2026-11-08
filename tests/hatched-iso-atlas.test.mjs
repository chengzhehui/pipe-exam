import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { onsiteDrawingPrompts, normalizeOnsiteAnswer } from '../server/onsite-drawing.mjs'
import { answerComplete } from '../src/answerStatus.js'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
test('shaded-route question offers exactly twelve original ISO-2 pages without loading the full PDF', async () => {
  const manifest=JSON.parse(readFileSync(new URL('../data/hatched-iso-atlas.json',import.meta.url),'utf8'))
  const q=onsiteDrawingPrompts().find(q=>q.id==='OS-I1')
  const pages=[6,14,16,19,27,53,81,95,180,293,344,491]
  assert.equal(manifest.sourceFile,'ISO-2.pdf')
  assert.equal(manifest.sourcePageCount,996)
  const sourceHash=createHash('sha256')
  for await(const chunk of createReadStream(new URL('../docs/ISO-2.pdf',import.meta.url)))sourceHash.update(chunk)
  assert.equal(sourceHash.digest('hex'),manifest.sourceSha256)
  assert.equal(q.asset.type,'drawing-pages')
  assert.equal(q.asset.manualSelection,true)
  assert.equal(q.asset.url,'')
  assert.deepEqual(q.asset.views.map(v=>v.sourcePage),pages)
  assert.equal(new Set(manifest.audit.map(a=>a.sourceRenderSha256)).size,12)
  for(const [i,view] of q.asset.views.entries()) {
    const row=manifest.audit[i]
    assert.equal(row.sourcePage,pages[i])
    assert.deepEqual(view.label,{zh:`第${pages[i]}页`,en:`Page ${pages[i]}`})
    assert.equal(view.drawingRef,`ISO-2.pdf第${pages[i]}页 / ISO-2.pdf page ${pages[i]}`)
    assert.ok(view.width>=3600 && view.height>=2500)
    assert.match(view.url,/^\/hatched-iso-atlas\/page-\d+-[a-f0-9]+\.webp$/)
    assert.equal(hash(readFileSync(new URL(`../public${view.url}`,import.meta.url))),row.imageSha256)
    const pdf=readFileSync(new URL(`../public${view.pdfUrl}`,import.meta.url))
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-')
    assert.equal(hash(pdf),row.pdfSha256)
    assert.ok(pdf.length<5e6)
  }
  const selected=normalizeOnsiteAnswer({drawingRef:q.asset.views[11].drawingRef,response:''},true)
  assert.equal(answerComplete(q,selected),false)
  assert.ok(answerComplete(q,{...selected,response:'管段先向北转弯，再上升至另一标高'}))
  q.asset.views.pop()
  assert.equal(onsiteDrawingPrompts().find(q=>q.id==='OS-I1').asset.views.length,12)
})
