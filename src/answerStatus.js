import { planComplete } from './planning.js'
import { isPractical } from './examRules.js'
export function answerComplete(question, answer) {
  if (question.type === 'text') return Boolean(answer?.response?.trim())
  if (question.type === 'onsite') return Boolean((!question.recordOnly && answer?.performed === true) || answer?.response?.trim())
  if (question.type === 'fields') return question.fields.every(f => { const v = answer?.[f.key]; return f.type === 'select' ? f.options.some(o => o.value === v) : v !== undefined && v !== null && String(v).trim() !== '' && /^\d+(?:\.\d+)?$/.test(String(v).trim()) && Number(v) <= 1e8 })
  if (!isPractical(question)) return typeof answer === 'string' && /^[ABCD]$/.test(answer)
  if (question.module === 'schedule' && question.scenarioVersion >= 2) return planComplete(answer)
  if (!answer?.reason?.trim()) return false
  return question.module === 'prefab'
    ? question.targets.every(t => ['S', 'F'].includes(answer.choices?.[t.id]))
    : Boolean(answer.selected?.length)
}
