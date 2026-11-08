import { isPractical } from '../src/examRules.js'
import { selectDrawingQuestions, normalizeFields } from './drawing.mjs'
import { randomUUID } from 'node:crypto'
import { fixedTheoryQuestions } from './fixed-theory.mjs'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { normalizeOnsiteAnswer, normalizeTextAnswer } from './onsite-drawing.mjs'
import { dirname, join } from 'node:path'
import { selectPracticalQuestions, normalizePracticalAnswer, practicalSummary } from './practical.mjs'

const attemptDir = process.env.EXAM_DATA_DIR || join(process.cwd(), 'data', 'runtime', 'attempts')
function fileFor(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid attempt ID')
  return join(attemptDir, `${id}.json`)
}
function save(attempt) {
  mkdirSync(attemptDir, { recursive: true })
  const target = fileFor(attempt.id)
  const temporary = `${target}.${randomUUID()}.tmp`
  writeFileSync(temporary, JSON.stringify(attempt), 'utf8')
  renameSync(temporary, target)
}
function read(id) {
  const path = fileFor(id)
  if (!existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf8'))
}
function publicQuestion({ answer, explanation, sources, tolerances, ...question }) { return question }
function publicAttempt(attempt) {
  const base = {
    id: attempt.id,
    name: attempt.name,
    status: attempt.status,
    assessmentMode: attempt.assessmentMode || 'scored',
    questions: attempt.questions.map(publicQuestion),
    answers: attempt.answers,
    createdAt: attempt.createdAt,
  }
  if (attempt.status !== 'in_progress') {
    base.storageStatus = 'saved'
    base.practicalDetails = attempt.questions.filter(q => isPractical(q)).map(q => ({ code:q.code, summary:practicalSummary(q,attempt.answers[q.id]), reason:attempt.answers[q.id]?.reason || '' }))
  }
  return base
}

export function createAttempt(name) {
  const normalizedName = String(name || '').trim().replace(/\s+/g, ' ')
  if (!normalizedName || normalizedName.length > 80) throw new Error('Name must contain 1–80 characters')
  const theory = fixedTheoryQuestions(), drawing = selectDrawingQuestions()
  const elbows = drawing.filter(q => q.category === '弯头计算 / Elbow calculations')
  const materialTable = drawing.filter(q => q.id === 'OS-B1')
  const pid = drawing.filter(q => q.id === 'OS-PID1')
  const onsite = drawing.filter(q => q.type === 'onsite' && q.id !== 'OS-B1' && q.id !== 'OS-PID1')
  const attempt = {
    id: randomUUID(), name: normalizedName, status: 'in_progress', assessmentMode: 'record_only',
    questions: [...theory.slice(0,5), ...elbows, ...materialTable, ...theory.slice(5), ...onsite, ...selectPracticalQuestions(), ...pid].map(q => ({...q,points:0})), answers: {}, createdAt: new Date().toISOString(),
  }
  save(attempt)
  return publicAttempt(attempt)
}

export function getAttempt(id) {
  const attempt = read(id)
  return attempt ? publicAttempt(attempt) : null
}

export function saveAnswer(id, questionId, answer, partial = false) {
  const attempt = read(id)
  if (!attempt) return null
  if (attempt.status !== 'in_progress') throw new Error('Attempt is already submitted')
  const question = attempt.questions.find(q => q.id === questionId)
  if (!question) throw new Error('Question is not in this attempt')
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
  const attempt = read(id)
  if (!attempt) return null
  if (attempt.status !== 'in_progress') return publicAttempt(attempt)
  if (!drafts || typeof drafts !== 'object' || Array.isArray(drafts)) throw new Error('Invalid answer drafts')
  for (const [questionId, draft] of Object.entries(drafts)) {
    const question = attempt.questions.find(q => q.id === questionId && (isPractical(q) || ['fields','onsite','text'].includes(q.type)))
    if (!question) throw new Error('Invalid answer question')
    attempt.answers[questionId] = question.type === 'fields' ? normalizeFields(question, draft, true) : question.type === 'onsite' ? normalizeOnsiteAnswer(draft, true) : question.type === 'text' ? normalizeTextAnswer(draft, true) : normalizePracticalAnswer(question, draft, true)
  }
  for (const question of attempt.questions.filter(q => isPractical(q) && attempt.answers[q.id])) normalizePracticalAnswer(question, attempt.answers[question.id], true)
  attempt.status = 'submitted'
  attempt.storageStatus = 'saved'
  attempt.submittedAt = new Date().toISOString()
  save(attempt)
  return publicAttempt(attempt)
}

export function examStats() {
  return { theorySource:'fixed-standard', resultStorage:'local' }
}
