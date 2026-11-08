import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawingQuestions, selectDrawingQuestions, earnedPoints } from '../server/drawing.mjs'
import { elbowQuestions } from '../server/elbow-questions.mjs'
import { normalizeFields } from '../server/drawing.mjs'
import { normalizeOnsiteAnswer } from '../server/onsite-drawing.mjs'
import { answerComplete } from '../src/answerStatus.js'

test('examiner-specified elbow records a valid size and both heights without scoring; legacy dimensions remain intact',()=>{
 const bank=drawingQuestions(),onsite=bank.filter(q=>q.type==='onsite'),elbows=elbowQuestions()
 assert.equal(onsite.length,5);assert.equal(elbows.length,40)
 assert.equal(new Set(elbows.map(q=>q.dn)).size,20)
 for(const q of bank){assert.equal(q.asset.type,q.type==='onsite'?'drawing-pages':'none');assert.equal(q.asset.url,'');assert.ok(q.stem.zh && q.stem.en)}
 for(const q of elbows){assert.equal(q.type,'fields');assert.equal(q.options.length,0);assert.equal(earnedPoints(q,q.answer),0);assert.equal(earnedPoints(q,{height:q.answer.height+1}),0);assert.equal(q.asset.hint.zh,'');assert.equal(q.asset.hint.en,'');assert.equal(q.version,5);assert.ok(q.sources[0].url)}
 const find=(dn,angle)=>elbows.find(q=>q.dn===dn && q.angle===angle)
 const height=q=>q.answer.height
 assert.equal(height(find(250,90)),381);assert.equal(height(find(250,45)),159)
 assert.equal(height(find(300,45)),190)
 assert.equal(height(find(200,90)),305);assert.equal(height(find(200,45)),127)
 assert.equal(height(find(25,90)),38)
 assert.equal(height(find(25,45)),22);assert.equal(height(find(40,45)),29)
 assert.equal(height(find(700,45)),438);assert.equal(height(find(1000,45)),632)
 for(const choose of [(min)=>min,(_,max)=>max-1]){
  const selected=selectDrawingQuestions(bank,choose)
  assert.equal(selected.length,6)
  assert.equal(selected.reduce((s,q)=>s+q.points,0),0)
  assert.equal(selected.filter(q=>q.category==='弯头计算 / Elbow calculations').length,1)
 }
 const elbow=bank.find(q=>q.id==='EC-EXAMINER')
 assert.deepEqual(elbow.fields.map(f=>f.key),['dn','height90','height45'])
 assert.deepEqual(elbow.fields[0].options.map(o=>o.value),['DN100','DN150','DN200','DN250','DN300','DN350','DN400'])
 const response=normalizeFields(elbow,{dn:'DN250',height90:'381',height45:'159'})
 assert.deepEqual(response,{dn:'DN250',height90:381,height45:159})
 assert.ok(answerComplete(elbow,response))
 assert.equal(answerComplete(elbow,{dn:'DN250',height90:381}),false)
 assert.throws(()=>normalizeFields(elbow,{dn:'DN50',height90:76,height45:35}),/Invalid answer option/)
 assert.deepEqual(normalizeFields(elbow,{height90:'381'},true),{height90:381})
 assert.equal(earnedPoints(elbow,response),0)
 const q=onsite[0]
 assert.equal(earnedPoints(q,{score:5}),0)
 assert.ok(answerComplete(q,normalizeOnsiteAnswer({drawingRef:'SUP-A',response:'型钢、底板、管卡 / Steel, plate, clamp'})))
 assert.equal(answerComplete(q,normalizeOnsiteAnswer({performed:true})),false)
 assert.ok(answerComplete({...q,recordOnly:false},normalizeOnsiteAnswer({performed:true})))
 const partial=normalizeOnsiteAnswer({drawingRef:'SUP-B'},true)
 assert.equal(answerComplete(q,partial),false)
 assert.throws(()=>normalizeOnsiteAnswer({score:5,response:'text'}),/Invalid answer/)
 assert.throws(()=>normalizeOnsiteAnswer({performed:'true'}),/Invalid answer/)
})
