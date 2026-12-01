import { randomInt } from 'node:crypto'
import { questionPoints } from '../src/examRules.js'
import { onsiteDrawingPrompts } from './onsite-drawing.mjs'
import { randomElbowQuestion } from './elbow-questions.mjs'

export function drawingQuestions() {
  return [...onsiteDrawingPrompts(), randomElbowQuestion(randomInt)]
}
export const drawingCategories = ['支架材料 / Supports', '平面走向 / Plan routing', '阴影走向 / Hatched isometrics', '弯头计算 / Elbow calculations', '英文材料表 / English BOM', 'PID流程 / P&ID process flow']
export function selectDrawingQuestions(pool = drawingQuestions(), choose = randomInt) {
  if (new Set(pool.map(q => q.id)).size !== pool.length || pool.some(q => !drawingCategories.includes(q.category))) throw new Error('Invalid drawing bank categories or duplicate IDs')
  return drawingCategories.flatMap(category => {
    const group = pool.filter(q => q.category === category)
    if (!group.length) throw new Error(`Insufficient drawing questions: ${category}`)
    if (category === '弯头计算 / Elbow calculations') {
      return [group[choose(0,group.length)]]
    }
    if (group.every(q => q.type === 'onsite')) return group.slice(0,1)
    if (group.length < 2) throw new Error(`Insufficient drawing questions: ${category}`)
    for (let i = 0; i < 2; i++) {
      const j = choose(i, group.length)
      ;[group[i], group[j]] = [group[j], group[i]]
    }
    return group.slice(0, 2)
  })
}
export function normalizeFields(question, value, partial = false) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid answer fields')
  if (Object.keys(value).some(key => !question.fields.some(f => f.key === key))) throw new Error('Invalid answer field')
  const answer = {}
  for (const field of question.fields) {
    const raw = value[field.key]
    if (raw === undefined || raw === null || raw === '') {
      if (!partial) throw new Error('Invalid answer: missing field')
      continue
    }
    if (field.type === 'select') {
      if (!field.options.some(o => o.value === raw)) throw new Error('Invalid answer option')
      answer[field.key] = raw
    } else {
      if (!['number', 'string'].includes(typeof raw) || !String(raw).trim() || !/^\d+(?:\.\d+)?$/.test(String(raw).trim())) throw new Error('Invalid answer number')
      const number = Number(raw)
      if (!Number.isFinite(number) || number < 0 || number > 1e8) throw new Error('Invalid answer number')
      answer[field.key] = number
    }
  }
  return answer
}
export function correctAnswer(question, answer) {
  if (['onsite','text'].includes(question.type)) return null
  if (question.type !== 'fields') return answer === question.answer
  return question.fields.every(f => answer?.[f.key] !== undefined && (typeof question.answer[f.key] === 'number' ? Math.abs(Number(answer[f.key]) - question.answer[f.key]) <= (question.tolerances?.[f.key] || 0) + 1e-9 : answer[f.key] === question.answer[f.key]))
}
export function earnedPoints(question, answer) {
  if (['onsite','text'].includes(question.type) || questionPoints(question) === 0) return 0
  return correctAnswer(question, answer) ? questionPoints(question) : 0
}
