import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { practicalQuestions, practicalTargets, normalizePracticalAnswer, selectPracticalQuestions } from '../server/practical.mjs'
import { planComplete, planMetrics } from '../src/planning.js'

test('24 target lines and 18 complete unit backgrounds include both projects and consistent quantities',()=>{
 const bank=practicalQuestions(),pref=bank.filter(q=>q.module==='prefab'),units=bank.filter(q=>q.module==='schedule')
 assert.equal(pref.length,24);assert.equal(units.length,18)
 assert.ok(!units.some(q=>q.unitName==='PD08'))
 assert.equal(new Set(units.map(q=>q.projectName)).size,2)
 for(const q of pref){
  const background=JSON.parse(gunzipSync(readFileSync(new URL('../public'+q.backgroundAsset.url,import.meta.url))))
  assert.ok(background.pipelines.some(p=>p.id===q.targetPipelineId))
  assert.ok(background.pipelines.length>1)
  assert.ok(q.targets.length>=12)
  assert.ok(!JSON.stringify(background).includes('weldPointType'))
 }
 for(const q of units){
  const targets=practicalTargets(q)
  const catalog=JSON.parse(gunzipSync(readFileSync(new URL('../public'+q.catalogAsset.url,import.meta.url))))
  const outline=JSON.parse(gunzipSync(readFileSync(new URL('../public'+q.asset.url,import.meta.url))))
  assert.equal(catalog.edgeMaterials.length,outline.edges.length/7)
  assert.equal(catalog.edgeSpools.length,outline.edges.length/7)
  assert.equal(targets.length,q.summary.weldCount)
  assert.equal(new Set(targets.map(t=>t.id)).size,targets.length)
  const total=targets.reduce((sum,t)=>sum+t.nps,0)
  assert.ok(Math.abs(total-q.summary.totalInch)<.01)
  assert.ok(Math.abs(q.summary.totalInch-q.summary.shopInch-q.summary.fieldInch)<.02)
 }
 assert.deepEqual(selectPracticalQuestions().map(q=>q.module),['prefab','schedule'])
})

test('three-day planning rejects duplicate/foreign/shop welds and invalid crews, preserves partial work',()=>{
 const q=practicalQuestions().find(q=>q.module==='schedule')
 const ts=practicalTargets(q),field=ts.filter(t=>t.sf==='F')
 const plan={crews:2,fitters:2,welders:2,helpers:2,hours:8,assemblyRate:30,weldRate:20,durationDays:30,reason:'解释 / Explanation',craneReason:'工况核对 / Load check',craneUnknown:false,cranes:[{classT:50,count:1,days:3}],idleDays:[],assignments:field.slice(0,3).map((t,i)=>({weldId:t.id,day:i+1,crew:1}))}
 assert.ok(planComplete(normalizePracticalAnswer(q,plan)))
 assert.equal(planMetrics(q,plan,ts).assignedCount,3)
 for(const a of [
  [...plan.assignments,plan.assignments[0]],
  [{...plan.assignments[0],weldId:'not-in-this-unit'}],
  [{...plan.assignments[0],weldId:ts.find(t=>t.sf==='S').id}],
  [{...plan.assignments[0],crew:3}],
  [{...plan.assignments[0],day:4}],
 ])assert.throws(()=>normalizePracticalAnswer(q,{...plan,assignments:a},true),/Invalid answer/)
 const partial=normalizePracticalAnswer(q,{...plan,assemblyRate:'',weldRate:'',durationDays:'',reason:'',assignments:plan.assignments.slice(0,1)},true)
 assert.equal(partial.assignments.length,1);assert.equal(planComplete(partial),false)
 assert.throws(()=>normalizePracticalAnswer(q,partial),/Invalid answer/)
})
