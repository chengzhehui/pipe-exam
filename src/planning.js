export function planComplete(a) {
  return Boolean(a && ['crews','fitters','welders','helpers','hours','assemblyRate','weldRate','durationDays'].every(k => Number(a[k]) > 0) && a.reason?.trim() && a.craneReason?.trim() && (a.craneUnknown || a.cranes?.length) && [1,2,3].every(day => a.idleDays?.includes(day) || a.assignments?.some(t => t.day === day)))
}
export function planMetrics(question, answer, targets = []) {
  const byId = targets instanceof Map ? targets : new Map(targets.map(t => [t.id, t]))
  const daily = new Map(), warnings = []
  let assignedInch = 0
  for (const a of answer.assignments || []) {
    const t = byId.get(a.weldId)
    const key = `${a.day}-${a.crew}`
    const row = daily.get(key) || { day:a.day, crew:a.crew, count:0, inch:0, cs:0, ss:0 }
    row.count++; row.inch += t?.nps || 0; row.cs += t?.material === 'CS' ? t.nps : 0; row.ss += t?.material === 'SS' ? t.nps : 0
    assignedInch += t?.nps || 0; daily.set(key, row)
  }
  for (const r of daily.values()) if (r.inch > Number(answer.weldRate || Infinity)) warnings.push(`D${r.day}/G${r.crew}: 焊接超日产量 / above welding output`)
  for (const r of daily.values()) if (r.inch > Number(answer.assemblyRate || Infinity)) warnings.push(`D${r.day}/G${r.crew}: 组对超日产量 / above fit-up output`)
  if (answer.idleDays?.length) warnings.push('设有无作业日，请核对前置条件及理由 / No-work days need prerequisite justification')
  const minimumDays = Number(answer.crews) * Number(answer.weldRate) > 0 ? Math.ceil((question.summary?.fieldInch || 0) / (Number(answer.crews) * Number(answer.weldRate))) : null
  if (minimumDays && answer.durationDays < minimumDays) warnings.push('预计天数低于所填产能推算值 / duration below stated welding capacity')
  const load = (question.craneCase?.liftWeightT || 0) + (question.craneCase?.riggingT || 0)
  for (const c of answer.cranes || []) {
    const card = question.craneCase?.options.find(o => o.classT === Number(c.classT))
    if (card && (card.ratedAtRadiusT < load || card.maxHookM < question.craneCase.hookHeightM)) warnings.push(`${c.classT}t: 题设幅度/高度不满足 / teaching load or height unmet`)
  }
  return { assignedCount:(answer.assignments || []).length, assignedInch, daily:[...daily.values()].sort((a,b)=>a.day-b.day || a.crew-b.crew), minimumDays, warnings }
}
