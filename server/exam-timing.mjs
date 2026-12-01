import { questionSeconds } from '../src/examRules.js'
export { questionSeconds }

export function startTiming(attempt, now = Date.now()) {
  const limits = attempt.questions.map((q, i) => questionSeconds(q, attempt.examType, i))
  return { version: 1, index: 0, limits, deadline: now + limits[0] * 1000, history: [] }
}

// Advance from the original deadline, including time spent offline or with the server stopped.
export function expireQuestions(attempt, now = Date.now()) {
  const timing = attempt.timing
  if (!timing || attempt.status !== 'in_progress') return false
  let changed = false
  while (timing.index < attempt.questions.length && now >= timing.deadline) {
    nextTimedQuestion(attempt, timing.deadline, 'timeout')
    changed = true
  }
  return changed
}

export function nextTimedQuestion(attempt, now = Date.now(), reason = 'next') {
  const timing = attempt.timing
  timing.history.push({ questionId: attempt.questions[timing.index].id, endedAt: new Date(now).toISOString(), reason })
  timing.index++
  timing.deadline = timing.index < timing.limits.length ? now + timing.limits[timing.index] * 1000 : null
}
