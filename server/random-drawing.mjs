import { randomInt } from 'node:crypto'

// Make the choice once, before persisting the attempt. Refreshing never redraws.
export function selectAttemptDrawings(questions, choose = randomInt) {
  const used = new Set()
  return questions.map(original => {
    const question = structuredClone(original)
    const asset = question.asset
    if (asset?.type !== 'drawing-pages' || !asset.views?.length) return question
    const available = asset.views.filter(view => !used.has(view.url))
    const pool = available.length ? available : asset.views
    const view = pool[choose(0, pool.length)]
    used.add(view.url)
    question.asset = {
      ...asset, url: view.url, views: [view], manualSelection: false, randomSelection: true,
      atlasLabel: { zh: '本场随机抽取图纸', en: 'Drawing selected for this exam' },
      hint: { zh: '本题图纸由系统随机抽取，本场考试保持不变。点击图片可放大、拖动和缩放。', en: 'The system randomly selects one drawing for this question and keeps it for this exam. Tap to enlarge, pan and zoom.' },
    }
    question.stem.zh = question.stem.zh.replaceAll('考官选择的', '本题所示的')
    question.stem.en = question.stem.en.replaceAll('selected by the examiner', 'shown for this question')
    if (question.onsiteInstructions) question.onsiteInstructions = { zh: '查看本场随机抽取的图纸，以口述或现场演示作答，可记录要点。', en: 'Study the drawing selected for this exam. Respond orally or demonstrate and record key points.' }
    return question
  })
}

export function fixedDrawingAnswer(question, answer) {
  return question.asset?.randomSelection && answer && typeof answer === 'object'
    ? { ...answer, drawingRef: question.asset.views[0].drawingRef }
    : answer
}
