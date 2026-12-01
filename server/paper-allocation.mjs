import { randomUUID } from 'node:crypto'
import { AccessError, generateExamCodes, listExamCodes } from './access.mjs'
import { createAttempt, preparedPaper } from './exam.mjs'
import { examTypes } from '../src/examTypes.js'

export function allocatePapers({ names, examType, batchName = '' } = {}) {
  if (!Object.hasOwn(examTypes, examType) || !Array.isArray(names) || names.length < 1 || names.length > 100 || typeof batchName !== 'string' || batchName.trim().length > 80) {
    throw new AccessError(400, '请选择工种，每批提供1—100个姓名，批次名称不超过80字。', 'Select a trade and provide 1–100 names; batch names allow up to 80 characters.')
  }
  if (names.some(name => typeof name !== 'string' || !name.trim() || name.trim().length > 80 || /[\r\n\t\x00-\x1f]/.test(name))) {
    throw new AccessError(400, '姓名不能为空、包含换行或超过80字，请每行填写一个姓名。', 'Names must be 1–80 characters without line breaks. Enter one name per line.')
  }
  const normalized = names.map(name => name.trim().replace(/\s+/g, ' '))
  if (new Set(normalized.map(name => name.toLowerCase())).size !== normalized.length) {
    throw new AccessError(400, '本批存在重复姓名；同名考生请在姓名后加上工号以区分，并以该完整姓名开考。', 'Duplicate names found. Add an employee ID to distinguish names and use that full name at exam entry.')
  }
  const batchId = randomUUID()
  const assignments = normalized.map((name, batchIndex) => ({
    batchId, batchName: batchName.trim() || new Date().toISOString().slice(0, 10),
    examType, candidateName: name, batchIndex, preparedAttemptId: createAttempt(name, examType, { prepared: true }).id,
  }))
  return { batchId, codes: generateExamCodes(assignments.length, assignments) }
}

export function allocatedPaper(id) {
  const assignment = listExamCodes().find(row => row.preparedAttemptId === id)
  const paper = assignment && preparedPaper(id)
  if (!paper) throw new AccessError(404, '预分配试卷不存在。', 'Assigned exam paper not found.')
  // Printable papers never expose candidate responses, grades or reference answers.
  return { assignment, paper: { id: paper.id, name: paper.name, examType: paper.examType, questions: paper.questions, createdAt: paper.createdAt } }
}

export function selectedPapers(codes) {
  if (!Array.isArray(codes) || codes.length < 1 || codes.length > 100 || new Set(codes).size !== codes.length || codes.some(code => typeof code !== 'string')) {
    throw new AccessError(400, '请选择1—100份预分配试卷。', 'Select 1–100 assigned papers.')
  }
  const assigned = listExamCodes()
  return codes.map(code => {
    const row = assigned.find(row => row.code === code && row.preparedAttemptId)
    if (!row) throw new AccessError(404, '所选验证码未绑定预分配试卷。', 'A selected code has no assigned paper.')
    return allocatedPaper(row.preparedAttemptId)
  })
}
