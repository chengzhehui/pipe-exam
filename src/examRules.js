export const isPractical = q => ['prefab', 'schedule'].includes(q.module)
export const questionPoints = q => q.points ?? (isPractical(q) ? 0 : 10)
export function questionSeconds(question, examType, index) {
  if (examType === 'rivet') return index < 10 ? 120 : 180
  if (['prefab', 'schedule'].includes(question.module)) return 240
  return question.module === 'drawing' ? 180 : 120
}
