import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fixedTheoryQuestions } from '../server/fixed-theory.mjs'
import { normalizeTextAnswer } from '../server/onsite-drawing.mjs'
import { answerComplete } from '../src/answerStatus.js'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
test('questions 8–10 offer ten numerically ordered screenshots and retain independent drawing references',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../data/model-screenshot-atlas.json',import.meta.url),'utf8'))
  const questions=fixedTheoryQuestions().filter(q=>q.standardItem>=7)
  assert.deepEqual(questions.map(q=>q.id),['FT-07','FT-09','FT-10'])
  assert.equal(questions.length,3)
  for(const q of questions) {
    assert.equal(q.type,'text');assert.equal(q.asset.type,'drawing-pages')
    assert.equal(q.asset.manualSelection,true);assert.equal(q.asset.url,'')
    assert.deepEqual(q.asset.views.map(v=>v.figureNumber),[1,2,3,4,5,6,7,8,9,10])
  }
  for(const [i,view] of questions[0].asset.views.entries()) {
    const audit=manifest.audit[i]
    assert.equal(audit.sourceFile,`${i+1}.png`)
    assert.deepEqual(view.label,{zh:`图${i+1}`,en:`Figure ${i+1}`})
    assert.equal(hash(readFileSync(new URL(`../docs/模型截图/${audit.sourceFile}`,import.meta.url))),audit.sourceSha256)
    assert.equal(hash(readFileSync(new URL(`../public${view.url}`,import.meta.url))),audit.imageSha256)
    assert.ok(view.width>=1900 && view.height>=960)
  }
  const ref=questions[0].asset.views[9].drawingRef
  assert.deepEqual(normalizeTextAnswer({response:'安装思路',drawingRef:ref}),{response:'安装思路',drawingRef:ref})
  assert.equal(answerComplete(questions[0],normalizeTextAnswer({drawingRef:ref,response:''},true)),false)
  assert.throws(()=>normalizeTextAnswer({drawingRef:ref,response:''}),/missing written response/)
  assert.throws(()=>normalizeTextAnswer({drawingRef:true,response:'text'}),/drawing reference/)
  assert.throws(()=>normalizeTextAnswer({drawingRef:'x'.repeat(201),response:'text'}),/drawing reference/)
  questions[0].asset.views.pop()
  assert.equal(questions[1].asset.views.length,10)
  assert.equal(fixedTheoryQuestions().find(q=>q.id==='FT-07').asset.views.length,10)
})
