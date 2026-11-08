export const isPractical = q => ['prefab', 'schedule'].includes(q.module)
export const questionPoints = q => isPractical(q) ? 0 : (q.points ?? 10)
