import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { attachAssessmentReference,promoteApprovedReference,referenceReleaseStatus } from '../server/assessment-reference.mjs'
import { fixedTheoryQuestions } from '../server/fixed-theory.mjs'
import { practicalQuestions } from '../server/practical.mjs'
import { validateAIGrade,gradingInput } from '../server/ai-grading.mjs'

const read=name=>readFileSync(new URL(`../data/${name}`,import.meta.url))
const approved=JSON.parse(read('assessment-reference.json')),draft=JSON.parse(read('assessment-reference-draft.json'))
const resultFor=q=>({questionId:q.id,criteria:q.assessmentReference.criteria.map((c,index)=>({index,score:c.points,evidence:'作答',explanation:{zh:'符合要点。',en:'Meets the criterion.'}})),explanation:{zh:'评分完成。',en:'Grading completed.'},needsReview:false,reviewReason:{zh:'',en:''}})

test('formal release approves all 29 questions and 142 variants without changing the confirmed answer content',()=>{
  assert.equal(approved.status,'approved');assert.equal(approved.gradingEnabled,true)
  assert.equal(approved.approval.sourceSha256,createHash('sha256').update(read('assessment-reference-draft.json')).digest('hex'))
  const restored=structuredClone(approved.trades)
  for(const trade in restored){
    assert.equal(restored[trade].reduce((s,q)=>s+q.points,0),100)
    for(const q of restored[trade]){
      assert.equal(q.status,'approved');q.status='draft_for_review'
      for(const variant of q.variants){const notes=variant.referenceNotes || [];delete variant.referenceNotes;variant.reviewNotes=notes}
    }
  }
  assert.deepEqual(restored,draft.trades)
  assert.equal(referenceReleaseStatus().version,'approved-2026-11-10-v1')
})

test('approved teaching conditions do not force review, while actual response uncertainty still does',()=>{
  for(const raw of [fixedTheoryQuestions()[0],practicalQuestions().find(q=>q.module==='prefab')]){
    const q=attachAssessmentReference(raw,'pipe'),result=validateAIGrade(q,resultFor(q))
    assert.equal(q.assessmentReference.status,'approved');assert.equal(result.needsReview,false)
    assert.equal(result.reviewReason.zh,'');assert.equal(result.score,q.points)
    assert.equal(gradingInput(q,{}).reference.status,'approved')
    const uncertain=resultFor(q);uncertain.needsReview=true;uncertain.reviewReason={zh:'当前作答未说明关键条件。',en:'The response omits a key condition.'}
    assert.equal(validateAIGrade(q,uncertain).needsReview,true)
  }
})

test('previously opened exams recognize identical approved references but never replace changed answers or completed releases',()=>{
  const raw=fixedTheoryQuestions()[0],q=attachAssessmentReference(raw,'pipe')
  q.assessmentReference.status='draft_for_review';q.assessmentReference.version=draft.version
  q.assessmentReference.selected.reviewNotes=[]
  const upgraded=promoteApprovedReference(q,'pipe')
  assert.equal(upgraded.assessmentReference.status,'approved');assert.deepEqual(upgraded.stem,q.stem);assert.equal(upgraded.points,q.points)
  const changed=structuredClone(q);changed.assessmentReference.referenceAnswer+='changed'
  assert.equal(promoteApprovedReference(changed,'pipe'),changed)
  assert.equal(promoteApprovedReference(upgraded,'pipe'),upgraded)
})
