import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { onsiteDrawingPrompts, normalizeOnsiteAnswer } from '../server/onsite-drawing.mjs'
import { answerComplete } from '../src/answerStatus.js'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
test('PID question offers six drawings by their actual identifiers and retains original PDFs', () => {
  const manifest=JSON.parse(readFileSync(new URL('../data/pid-atlas.json',import.meta.url),'utf8'))
  const q=onsiteDrawingPrompts().find(q=>q.id==='OS-PID1')
  const numbers=['DW12','DW18','DW30','T22045-22-PS07-19','T22045-22-PS07-27','T22045-22-PS07-48']
  assert.deepEqual(q.asset.views.map(v=>v.drawingNumber),numbers)
  assert.equal(q.asset.type,'drawing-pages')
  assert.equal(q.asset.manualSelection,true)
  assert.equal(q.asset.url,'')
  for(const [i,view] of q.asset.views.entries()) {
    const row=manifest.audit[i]
    assert.deepEqual(view.label,{zh:numbers[i],en:numbers[i]})
    assert.ok(view.width>=4000 && view.width>view.height)
    assert.equal(hash(readFileSync(new URL(`../docs/PID/${row.sourceFile}`,import.meta.url))),row.sourceSha256)
    assert.equal(hash(readFileSync(new URL(`../public${view.url}`,import.meta.url))),row.imageSha256)
    const pdf=readFileSync(new URL(`../public${view.pdfUrl}`,import.meta.url))
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-')
    assert.equal(hash(pdf),row.pdfSha256)
    assert.match(view.drawingRef,new RegExp(numbers[i]))
    assert.equal(row.rotationAdjustment,['DW12','DW30'].includes(numbers[i])?270:0)
  }
  const selected=normalizeOnsiteAnswer({drawingRef:q.asset.views[0].drawingRef,response:''},true)
  assert.equal(answerComplete(q,selected),false)
  assert.ok(answerComplete(q,{...selected,response:'描述物料从进料至各设备的流向'}))
  q.asset.views.pop()
  assert.equal(onsiteDrawingPrompts().find(q=>q.id==='OS-PID1').asset.views.length,6)
})
