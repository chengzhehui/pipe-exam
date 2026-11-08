import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { onsiteDrawingPrompts } from '../server/onsite-drawing.mjs'
import { normalizeOnsiteAnswer } from '../server/onsite-drawing.mjs'
import { answerComplete } from '../src/answerStatus.js'

test('support question offers exactly ten original PDF pages for manual selection and retains the page in drafts', () => {
  const support = onsiteDrawingPrompts().find(q => q.id === 'OS-S1')
  assert.equal(support.asset.type,'drawing-pages')
  assert.equal(support.asset.manualSelection,true)
  assert.equal(support.asset.url,'') // No initial random/default page.
  assert.deepEqual(support.asset.views.map(v=>v.sourcePage),[21,84,100,106,107,111,112,113,116,135])
  for (const view of support.asset.views) {
    assert.match(view.drawingRef,new RegExp(`第${view.sourcePage}页`))
    const image=readFileSync(new URL(`../public${view.url}`,import.meta.url))
    const pdf=readFileSync(new URL(`../public${view.pdfUrl}`,import.meta.url))
    assert.equal(image.subarray(0,4).toString(),'RIFF')
    assert.equal(image.subarray(8,12).toString(),'WEBP')
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-')
    assert.ok(view.width>=2900 && view.height>=2000)
  }
  const chosen=support.asset.views[1].drawingRef
  const draft=normalizeOnsiteAnswer({drawingRef:chosen,response:''},true)
  assert.equal(draft.drawingRef,chosen)
  assert.equal(answerComplete(support,draft),false)
  assert.equal(answerComplete(support,{...draft,response:'槽钢、钢板及管卡'}),true)
  support.asset.views.pop()
  assert.equal(onsiteDrawingPrompts().find(q=>q.id==='OS-S1').asset.views.length,10)
})
