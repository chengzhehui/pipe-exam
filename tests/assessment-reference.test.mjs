import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomElbowQuestion } from '../server/elbow-questions.mjs'
import { sampleMaterialItems } from '../server/material-sampling.mjs'
import { attachAssessmentReference } from '../server/assessment-reference.mjs'
import { isoMaterialAtlasAsset } from '../server/iso-material-atlas.mjs'
import { practicalQuestions } from '../server/practical.mjs'
import { questionPoints } from '../src/examRules.js'

const catalog=JSON.parse(readFileSync(new URL('../data/assessment-reference-draft.json',import.meta.url),'utf8'))
const materials=JSON.parse(readFileSync(new URL('../data/material-items.json',import.meta.url),'utf8'))
test('both exams total 100 with complete draft rubrics and 142 image/size/model variants',()=>{
  assert.equal(catalog.gradingEnabled,false)
  assert.equal(catalog.trades.pipe.length,16);assert.equal(catalog.trades.rivet.length,13)
  let count=0
  for(const rows of Object.values(catalog.trades)){
    assert.equal(rows.reduce((sum,q)=>sum+q.points,0),100)
    for(const q of rows){
      assert.equal(q.criteria.reduce((sum,c)=>sum+c.points,0),q.points)
      assert.equal(new Set(q.variants.map(v=>v.key)).size,q.variants.length)
      assert.ok(q.variants.every(v=>v.referenceAnswer.trim()))
      count+=q.variants.length
    }
  }
  assert.equal(count,142)
  for(const q of practicalQuestions()){
    const item=attachAssessmentReference(q,'pipe')
    assert.equal(item.assessmentReference.variantKey,q.id)
    assert.equal(questionPoints(item),8)
  }
})

test('all seven random elbow sizes bind the correct pair of standard dimensions',()=>{
  const expected=[[100,152,64],[150,229,95],[200,305,127],[250,381,159],[300,457,190],[350,533,222],[400,610,254]]
  for(const [index,[dn,a,b]] of expected.entries()){
    const q=randomElbowQuestion(()=>index)
    assert.equal(q.dn,dn);assert.deepEqual(q.fields.map(f=>f.key),['height90','height45'])
    assert.deepEqual(q.answer,{height90:a,height45:b})
    const stored=attachAssessmentReference(q,'pipe')
    assert.equal(stored.points,6);assert.deepEqual(stored.assessmentReference.selected.answer,q.answer)
  }
})

test('each BOM page selects three distinct real printed item numbers and stores only their matching references',()=>{
  const atlas=isoMaterialAtlasAsset()
  const audit=JSON.parse(readFileSync(new URL('../data/iso-material-audit.json',import.meta.url),'utf8'))
  assert.equal(materials.pages.reduce((n,p)=>n+p.items.length,0),156)
  for(const view of atlas.views){
    const page=materials.pages.find(p=>p.page===view.sourcePage)
    for(const item of page.items){
      assert.ok(audit.find(p=>p.page===view.sourcePage).bomText.includes(item.itemCode))
      assert.ok(item.referenceAnswer.includes(item.quantity))
      if(item.description.includes('FLUOROCARBON')&&!item.description.includes(',RB,'))assert.ok(!item.referenceAnswer.includes('RB＝缩径'))
    }
    for(const choose of [()=>0,(_,max)=>max-1]){
      const q=sampleMaterialItems({id:'OS-B1',asset:{...atlas,views:[view],randomSelection:true}},choose)
      assert.equal(new Set(q.materialItemNos).size,3)
      assert.ok(q.materialItemNos.every(no=>page.items.some(item=>item.itemNo===no)))
      const stored=attachAssessmentReference(q,'pipe')
      assert.equal(stored.points,9)
      assert.deepEqual(stored.assessmentReference.selected.items.map(item=>item.itemNo).sort((a,b)=>a-b),q.materialItemNos)
    }
  }
})
