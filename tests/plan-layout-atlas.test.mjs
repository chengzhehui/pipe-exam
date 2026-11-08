import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { onsiteDrawingPrompts, normalizeOnsiteAnswer } from '../server/onsite-drawing.mjs'
import { answerComplete } from '../src/answerStatus.js'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
test('seven layout figures retain Word picture order and source resolution with manual selection', () => {
  const manifest=JSON.parse(readFileSync(new URL('../data/plan-layout-atlas.json',import.meta.url),'utf8'))
  const q=onsiteDrawingPrompts().find(q=>q.id==='OS-P1')
  assert.equal(hash(readFileSync(new URL('../docs/平面布置图.doc',import.meta.url))),manifest.sourceSha256)
  assert.equal(q.asset.type,'drawing-pages')
  assert.equal(q.asset.manualSelection,true)
  assert.equal(q.asset.url,'')
  assert.deepEqual(q.asset.views.map(v=>v.figureNumber),[1,2,3,4,5,6,7])
  assert.deepEqual(manifest.audit.map(a=>a.sourceImagePart),Array.from({length:7},(_,i)=>`word/media/image${i+1}.png`))
  const sizes=[[1692,804],[1488,819],[1740,825],[1662,831],[1701,822],[1539,776],[1722,765]]
  for(const [i,view] of q.asset.views.entries()) {
    assert.deepEqual(view.label,{zh:`图${i+1}`,en:`Figure ${i+1}`})
    assert.deepEqual([view.width,view.height],sizes[i])
    assert.equal(view.pdfUrl,undefined)
    assert.equal(manifest.audit[i].documentPictureIndex,i+1)
    assert.equal(hash(readFileSync(new URL(`../public${view.url}`,import.meta.url))),manifest.audit[i].imageSha256)
  }
  const draft=normalizeOnsiteAnswer({drawingRef:q.asset.views[6].drawingRef,response:''},true)
  assert.equal(answerComplete(q,draft),false)
  q.asset.views.pop()
  assert.equal(onsiteDrawingPrompts().find(q=>q.id==='OS-P1').asset.views.length,7)
})
