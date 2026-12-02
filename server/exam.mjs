import { isPractical } from '../src/examRules.js'
import { selectDrawingQuestions, normalizeFields } from './drawing.mjs'
import { randomUUID } from 'node:crypto'
import { fixedTheoryQuestions } from './fixed-theory.mjs'
import { normalizeOnsiteAnswer, normalizeTextAnswer } from './onsite-drawing.mjs'
import { selectPracticalQuestions, normalizePracticalAnswer, practicalSummary } from './practical.mjs'
import { rivetQuestions } from './rivet-questions.mjs'
import { examTypes } from '../src/examTypes.js'
import { selectAttemptDrawings, fixedDrawingAnswer } from './random-drawing.mjs'
import { sampleMaterialItems } from './material-sampling.mjs'
import { attachAssessmentReference,promoteApprovedReference } from './assessment-reference.mjs'
import { readAttempt as read,writeAttempt as save } from './attempt-store.mjs'
import { initializeProcessing,submissionWorker } from './submission-worker.mjs'
import { startTiming, expireQuestions, nextTimedQuestion, upgradeTiming } from './exam-timing.mjs'
import { attemptIds } from './attempt-store.mjs'

function publicQuestion({ answer, explanation, sources, tolerances, assessmentReference, ...question }) { return question }
function publicAttempt(attempt) {
  const base = {
    id: attempt.id,
    name: attempt.name,
    examType: attempt.examType || 'pipe',
    status: attempt.status,
    assessmentMode: attempt.assessmentMode || 'scored',
    questions: attempt.questions.map(publicQuestion),
    answers: attempt.answers,
    createdAt: attempt.createdAt,
    ...(attempt.timing ? { timing: attempt.timing } : {}),
  }
  if (attempt.status === 'submitted') {
    base.storageStatus = 'saved'
    base.practicalDetails = attempt.questions.filter(q => isPractical(q)).map(q => ({ code:q.code, summary:practicalSummary(q,attempt.answers[q.id]), reason:attempt.answers[q.id]?.reason || '' }))
    if(attempt.processing){
      base.processing=attempt.processing
      base.grading={status:attempt.grading.status,completedQuestions:attempt.grading.results.length,results:attempt.grading.results,total:attempt.grading.total,model:attempt.grading.model,needsReview:attempt.grading.needsReview,...(attempt.grading.status==='completed'?{score:attempt.grading.score,completedAt:attempt.grading.completedAt}:{})}
      base.cloudSync=attempt.cloudSync
    }
  }
  return base
}

export function createAttempt(name, examType = 'pipe', { prepared = false } = {}) {
  if (!Object.hasOwn(examTypes, examType)) throw new Error('Invalid answer: exam type')
  const normalizedName = String(name || '').trim().replace(/\s+/g, ' ')
  if (!normalizedName || normalizedName.length > 80) throw new Error('Name must contain 1–80 characters')
  const theory = examType === 'pipe' ? fixedTheoryQuestions() : [], drawing = examType === 'pipe' ? selectDrawingQuestions() : []
  const elbows = drawing.filter(q => q.category === '弯头计算 / Elbow calculations')
  const materialTable = drawing.filter(q => q.id === 'OS-B1')
  const pid = drawing.filter(q => q.id === 'OS-PID1')
  const onsite = drawing.filter(q => q.type === 'onsite' && q.id !== 'OS-B1' && q.id !== 'OS-PID1')
  const attempt = {
    id: randomUUID(), name: normalizedName, examType, status: 'in_progress', assessmentMode: 'record_only',
    questions: (examType === 'rivet' ? rivetQuestions() : selectAttemptDrawings([...theory.slice(0,5), ...elbows, ...materialTable, ...theory.slice(5), ...onsite, ...selectPracticalQuestions(), ...pid]).map(q=>sampleMaterialItems(q))).map(q => attachAssessmentReference(q,examType)), answers: {}, createdAt: new Date().toISOString(),
  }
  if (prepared) attempt.status = 'prepared'
  else attempt.timing = startTiming(attempt)
  save(attempt)
  return publicAttempt(attempt)
}

export function getAttempt(id) {
  const attempt = refreshTimedAttempt(id)
  return attempt && attempt.status !== 'prepared' ? publicAttempt(attempt) : null
}

export function preparedPaper(id) {
  const attempt = read(id)
  return attempt ? publicAttempt(attempt) : null
}

export function startPreparedAttempt(id) {
  const attempt = read(id)
  if (!attempt || attempt.status !== 'prepared') throw new Error('Invalid answer: assigned exam is unavailable or already started')
  attempt.status = 'in_progress'
  attempt.startedAt = new Date().toISOString()
  attempt.timing = startTiming(attempt)
  save(attempt)
  return publicAttempt(attempt)
}

export function saveAnswer(id, questionId, answer, partial = false) {
  const attempt = refreshTimedAttempt(id)
  if (!attempt || attempt.status === 'prepared') return null
  if (attempt.status !== 'in_progress') throw new Error('Attempt is already submitted')
  const question = attempt.questions.find(q => q.id === questionId)
  if (!question) throw new Error('Question is not in this attempt')
  if (attempt.timing && attempt.questions[attempt.timing.index]?.id !== questionId) throw new Error('Invalid answer: question is locked')
  answer = fixedDrawingAnswer(question, answer)
  if (isPractical(question)) answer = normalizePracticalAnswer(question, answer,partial)
  else if (question.type === 'text') answer = normalizeTextAnswer(answer,partial)
  else if (question.type === 'onsite') answer = normalizeOnsiteAnswer(answer,partial)
  else if (question.type === 'fields') answer = normalizeFields(question, answer,partial)
  else if (answer !== '' && !/^[ABCD]$/.test(answer)) throw new Error('Invalid answer')
  if (answer) attempt.answers[questionId] = answer
  else delete attempt.answers[questionId]
  save(attempt)
  return publicAttempt(attempt)
}

export async function submitAttempt(id, drafts = {}) {
  let attempt = refreshTimedAttempt(id)
  if (!attempt || attempt.status === 'prepared') return null
  if (attempt.status !== 'in_progress') return publicAttempt(attempt)
  if (attempt.timing && attempt.timing.index !== attempt.questions.length - 1) throw new Error('Invalid answer: finish questions in order')
  if (!drafts || typeof drafts !== 'object' || Array.isArray(drafts)) throw new Error('Invalid answer drafts')
  for (const [questionId, draft] of Object.entries(drafts)) {
    const question = attempt.questions.find(q => q.id === questionId && (isPractical(q) || ['fields','onsite','text'].includes(q.type)))
    if (!question) throw new Error('Invalid answer question')
    if (attempt.timing && attempt.questions[attempt.timing.index]?.id !== questionId) throw new Error('Invalid answer: question is locked')
    const value = fixedDrawingAnswer(question, draft)
    attempt.answers[questionId] = question.type === 'fields' ? normalizeFields(question, value, true) : question.type === 'onsite' ? normalizeOnsiteAnswer(value, true) : question.type === 'text' ? normalizeTextAnswer(value, true) : normalizePracticalAnswer(question, value, true)
  }
  for (const question of attempt.questions.filter(q => isPractical(q) && attempt.answers[q.id])) normalizePracticalAnswer(question, attempt.answers[question.id], true)
  return finishAttempt(attempt)
}

function finishAttempt(attempt) {
  attempt.status = 'submitted'
  attempt.questions=attempt.questions.map(q=>promoteApprovedReference(q,attempt.examType || 'pipe'))
  attempt.storageStatus = 'saved'
  attempt.submittedAt = new Date().toISOString()
  attempt=initializeProcessing(attempt)
  save(attempt)
  if(attempt.processing)submissionWorker.enqueue(attempt.id)
  return publicAttempt(attempt)
}

function refreshTimedAttempt(id) {
  const attempt = read(id)
  const upgraded = attempt && upgradeTiming(attempt)
  if (attempt && (expireQuestions(attempt) || upgraded)) {
    if (attempt.timing.index >= attempt.questions.length) { finishAttempt(attempt); return read(id) }
    else save(attempt)
  }
  return attempt
}

export function advanceAttempt(id, questionId, answer) {
  let attempt = refreshTimedAttempt(id)
  if (!attempt || attempt.status === 'prepared') return null
  if (attempt.status !== 'in_progress') return publicAttempt(attempt)
  if (!attempt.timing) throw new Error('Invalid answer: untimed attempt')
  // An already expired request must not advance the following question a second time.
  if (attempt.questions[attempt.timing.index]?.id !== questionId) return publicAttempt(attempt)
  if (answer !== undefined) {
    saveAnswer(id, questionId, answer, true)
    attempt = read(id)
    if (attempt.status !== 'in_progress' || attempt.questions[attempt.timing.index]?.id !== questionId) return publicAttempt(attempt)
  }
  nextTimedQuestion(attempt)
  if (attempt.timing.index >= attempt.questions.length) return finishAttempt(attempt)
  save(attempt)
  return publicAttempt(attempt)
}

export function expireActiveAttempts() {
  for (const id of attemptIds()) {
    try { refreshTimedAttempt(id) } catch (error) { console.error('Exam timing recovery failed:', id, error.message) }
  }
}

export function examStats() {
  return { theorySource:'fixed-standard', resultStorage:'local' }
}
