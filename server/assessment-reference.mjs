import { readFileSync } from 'node:fs'

const catalog = JSON.parse(readFileSync(new URL('../data/assessment-reference.json',import.meta.url),'utf8'))

export function referenceReleaseStatus(){return {version:catalog.version,status:catalog.status,approvedAt:catalog.approval?.approvedAt,gradingEnabled:catalog.gradingEnabled===true}}

function variantKey(question) {
  if (question.referenceVariant) return question.referenceVariant
  const view = question.asset?.views?.[0]
  if (question.id==='OS-PID1') return view?.drawingNumber
  if (view?.figureNumber) return `figure-${view.figureNumber}`
  if (view?.sourcePage) return `page-${view.sourcePage}`
  return ['prefab','schedule'].includes(question.module) ? question.id : 'default'
}

export function attachAssessmentReference(question, trade) {
  const templateId = ['prefab','schedule'].includes(question.module) ? question.module : question.id
  const template = catalog.trades[trade]?.find(row=>row.id===templateId)
  if (!template) throw new Error(`Missing assessment template: ${trade}/${templateId}`)
  const key = variantKey(question)
  const variant = template.variants.find(v=>v.key===key)
  if (!variant) throw new Error(`Missing assessment variant: ${question.id}/${key}`)
  const selected = structuredClone(variant)
  if (question.id==='OS-B1') selected.items = selected.items.filter(item=>question.materialItemNos.includes(item.itemNo))
  return {
    ...question,points:template.points,
    assessmentReference:{version:catalog.version,status:catalog.status,approvedAt:catalog.approval?.approvedAt,templateId,variantKey:key,referenceAnswer:template.referenceAnswer,criteria:structuredClone(template.criteria),selected},
  }
}

// Recognition of an approved, identical reference is allowed for an exam that
// was opened before approval. Do not change questions, points or answers.
export function promoteApprovedReference(question,trade){
  const previous=question.assessmentReference
  if(catalog.status!=='approved' || previous?.status==='approved' || previous?.version!==catalog.approval?.sourceVersion)return question
  let approved
  try{approved=attachAssessmentReference(question,trade)}catch{return question}
  const stripNotes=({reviewNotes,referenceNotes,...value})=>value
  if(question.points!==approved.points || previous.referenceAnswer!==approved.assessmentReference.referenceAnswer || JSON.stringify(previous.criteria)!==JSON.stringify(approved.assessmentReference.criteria) || JSON.stringify(stripNotes(previous.selected))!==JSON.stringify(stripNotes(approved.assessmentReference.selected)))return question
  return {...question,assessmentReference:approved.assessmentReference}
}
