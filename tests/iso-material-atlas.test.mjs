import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { onsiteDrawingPrompts, normalizeOnsiteAnswer } from '../server/onsite-drawing.mjs'
import { answerComplete } from '../src/answerStatus.js'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
test('material atlas has ten unique complex sheets with eight BOM materials and PDF page-aligned manual selection', () => {
  const q=onsiteDrawingPrompts().find(q=>q.id==='OS-B1')
  const audit=JSON.parse(readFileSync(new URL('../data/iso-material-audit.json',import.meta.url),'utf8'))
  assert.equal(q.asset.type,'drawing-pages')
  assert.equal(q.asset.manualSelection,true)
  assert.equal(q.asset.url,'')
  assert.deepEqual(q.asset.views.map(v=>v.sourcePage),[1,2,3,4,5,6,7,8,9,10])
  assert.equal(audit.length,10)
  assert.equal(new Set(audit.map(a=>a.sourceTextSha256)).size,10)
  const patterns={pipe:/\bPIPE\s*,/i,elbow:/\bELBOW\s*,/i,tee:/\bTEE\s*,/i,reducer:/\bREDUCER\s*,/i,flange:/\bFLANGE\s*[,\n]/i,valve:/\bVALVE\s*,/i,bolts:/\b(?:STUD\s+)?BOLTS?\s*,/i,gasket:/\bGASKET\s*[,\n]/i}
  for(const [i,view] of q.asset.views.entries()) {
    const row=audit[i],url=new URL(view.pdfUrl,'http://localhost')
    assert.equal(url.hash,`#page=${i+1}`)
    assert.equal(row.page,i+1)
    assert.equal(view.drawingNumber,row.drawingNumber)
    assert.ok(row.bomItemCodes>=10 && row.elevationLabels>=3)
    for(const [material,pattern] of Object.entries(patterns)) {
      assert.match(row.bomText,pattern)
      assert.ok(row.materials[material].excerpt)
    }
    const image=readFileSync(new URL(`../public${view.url}`,import.meta.url))
    assert.equal(image.subarray(8,12).toString(),'WEBP')
    assert.equal(hash(image),row.imageSha256)
    assert.ok(view.width>=2900 && view.height>=2000)
    assert.ok(view.drawingRef.length<=200)
  }
  const published=readFileSync(new URL('../public/iso-material-atlas/isometric-materials-10-pages.pdf',import.meta.url))
  assert.equal(published.subarray(0,5).toString(),'%PDF-')
  assert.equal(hash(published),hash(readFileSync(new URL('../docs/单线图材料识图题库_10页.pdf',import.meta.url))))
  const selection=normalizeOnsiteAnswer({drawingRef:q.asset.views[9].drawingRef,response:''},true)
  assert.equal(answerComplete(q,selection),false)
  q.asset.views.pop()
  assert.equal(onsiteDrawingPrompts().find(q=>q.id==='OS-B1').asset.views.length,10)
})
