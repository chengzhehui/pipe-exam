import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { randomInt } from 'node:crypto'
import { planComplete, planMetrics } from '../src/planning.js'
import { answerComplete } from '../src/answerStatus.js'

export function practicalQuestions() {
  return JSON.parse(readFileSync(new URL('../data/scenario-questions.json', import.meta.url), 'utf8'))
}

export function selectPracticalQuestions() {
  const bank = practicalQuestions()
  return ['prefab', 'schedule'].map(module => { const pool = bank.filter(q => q.module === module); if (!pool.length) throw new Error('Missing scenario bank'); return pool[randomInt(pool.length)] })
}
const catalogs = new Map()
export function practicalTargets(question) {
  if (!question.catalogAsset) return question.targets || []
  const url = question.catalogAsset.url
  if (!/^\/exam-assets\/[a-z0-9-]+\.json\.gz$/.test(url)) throw new Error('Invalid answer catalog')
  if (!catalogs.has(url)) {
    if (catalogs.size >= 4) catalogs.delete(catalogs.keys().next().value)
    catalogs.set(url, JSON.parse(gunzipSync(readFileSync(new URL('../public' + url, import.meta.url))).toString('utf8')).targets)
  }
  return catalogs.get(url)
}
export function normalizePracticalAnswer(question, value, partial = false) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid answer')
  const reason = String(value.reason || '').trim()
  if ((!partial && !reason) || reason.length > 4000) throw new Error('Invalid answer: reason required (max 4000)')
  if (question.module === 'schedule' && question.scenarioVersion >= 2) return normalizePlan(question, value, partial)
  const allowed = new Set(question.targets.map(t => t.id))
  if (question.module === 'prefab') {
    const choices = value.choices
    if (!choices || typeof choices !== 'object' || Array.isArray(choices) ||
      (!partial && Object.keys(choices).length !== allowed.size) ||
      Object.entries(choices).some(([id, choice]) => !allowed.has(id) || !['S', 'F'].includes(choice))) throw new Error('Invalid answer: classify every weld')
    return { choices: Object.fromEntries(question.targets.filter(t => choices[t.id]).map(t => [t.id, choices[t.id]])), reason }
  }
  if (!Array.isArray(value.selected) || (!partial && !value.selected.length) ||
    value.selected.some(id => !allowed.has(id)) || new Set(value.selected).size !== value.selected.length) throw new Error('Invalid answer: choose valid pipelines')
  return { selected: value.selected, reason }
}

export function practicalSummary(question, answer) {
  if (!answer) return '未作答 / Unanswered'
  if (question.module === 'schedule' && question.scenarioVersion >= 2) { const m = planMetrics(question, answer, practicalTargets(question)); return `${answerComplete(question, answer) ? '' : '未完成 / Incomplete · '}${answer.crews || 0} 班组/crews · ${answer.durationDays || 0} 天/days · 前3天/first 3 days: ${m.assignedCount} 口/joints, ${m.assignedInch.toFixed(2)} 寸口/diameter-inches · ${m.warnings.join('; ')}` }
  const prefix = answerComplete(question, answer) ? '' : '未完成 / Incomplete · '
  if (question.module === 'prefab') {
    const shop = Object.values(answer.choices).filter(v => v === 'S').length
    return `${prefix}预制 / Shop ${shop}；现场 / Field ${Object.values(answer.choices).filter(v => v === 'F').length}`
  }
  return prefix + answer.selected.map((id, i) => `${i + 1}. ${question.targets.find(t => t.id === id)?.label || id}`).join('\n')
}

function normalizePlan(question, value, partial) {
  const number = (key, max, integer = false) => {
    const raw = value[key]
    if ((raw === '' || raw === undefined || raw === null) && partial) return null
    if (!['string','number'].includes(typeof raw) || !String(raw).trim()) throw new Error('Invalid answer ' + key)
    const n = Number(raw)
    if (!Number.isFinite(n) || n <= 0 || n > max || (integer && !Number.isInteger(n))) throw new Error('Invalid answer ' + key)
    return n
  }
  const answer = { crews: number('crews',20,true), fitters: number('fitters',20,true), welders: number('welders',20,true), helpers: number('helpers',20,true), hours: number('hours',24), assemblyRate: number('assemblyRate',10000), weldRate: number('weldRate',10000), durationDays: number('durationDays',3650), reason: String(value.reason || '').trim(), craneReason: String(value.craneReason || '').trim(), craneUnknown: value.craneUnknown === true }
  if (answer.reason.length > 4000 || answer.craneReason.length > 2000) throw new Error('Invalid answer reason')
  if (!Array.isArray(value.cranes) || value.cranes.length > 10 || !Array.isArray(value.assignments) || value.assignments.length > 20000 || !Array.isArray(value.idleDays || [])) throw new Error('Invalid answer plan')
  answer.cranes = value.cranes.map(c => {
    const classT=Number(c.classT),count=Number(c.count),days=Number(c.days)
    if (![25,50,80].includes(classT) || !Number.isInteger(count) || count<1 || count>20 || !Number.isFinite(days) || days<=0 || days>3650) throw new Error('Invalid answer crane')
    return {classT,count,days}
  })
  answer.idleDays = [...new Set(value.idleDays || [])]
  if (answer.idleDays.some(day => ![1,2,3].includes(day))) throw new Error('Invalid answer day')
  const allowed = new Map(practicalTargets(question).filter(t=>t.sf==='F').map(t=>[t.id,t]))
  const used = new Set()
  answer.assignments = value.assignments.map(a => {
    if (!allowed.has(a.weldId) || used.has(a.weldId) || ![1,2,3].includes(a.day) || answer.idleDays.includes(a.day) || !Number.isInteger(a.crew) || a.crew<1 || a.crew>(answer.crews || 20)) throw new Error('Invalid answer assignment: duplicate, invalid crew or shop weld')
    used.add(a.weldId)
    return {weldId:a.weldId,day:a.day,crew:a.crew}
  })
  if (!partial && !planComplete(answer)) throw new Error('Invalid answer: complete the planning steps')
  return answer
}
