export const examTypes = {
  pipe: { id: 'pipe', path: '/pipe-exam', zh: '管工考试', en: 'Pipefitter Exam', mark: 'PF', modules: { theory: '理论知识 / Theory', drawing: '识图与计算 / Drawings & calculations', prefab: '预制思路 / Prefabrication', schedule: '排产思路 / Installation planning' } },
  rivet: { id: 'rivet', path: '/rivet-exam', zh: '铆工考试', en: 'Structural & Platework Fitter Exam', mark: 'SF', modules: { theory: '结构与储罐 / Structures & tanks', workshop: '实操识图 / Practical drawings' } },
}

export function examTypeForPath(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/'
  return Object.values(examTypes).find(exam => exam.path === path) || null
}
