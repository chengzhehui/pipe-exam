export function paperFigures(paper) {
  const figures = [], bySource = new Map(), references = []
  for (const [index, question] of paper.questions.entries()) {
    const views = question.asset.views?.length ? question.asset.views : question.asset.type === 'image' ? [question.asset] : []
    const sources = ['json','tiles'].includes(question.asset.type) ? [{ model: true }] : views
    references[index] = sources.map(view => {
      const source = view.model ? `model:${question.id}:${question.asset.url}` : view.pdfUrl || view.url
      let figure = bySource.get(source)
      if (!figure) {
        figure = { number: figures.length + 1, kind: view.model ? 'model' : view.pdfUrl ? 'pdf' : 'image', view, question, questionNumbers: [] }
        figures.push(figure); bySource.set(source, figure)
      }
      figure.questionNumbers.push(index + 1)
      return figure.number
    })
  }
  return { figures, references }
}

export function paperStem(question, numbers) {
  if (!numbers.length) return question.stem
  return {
    zh: question.stem.zh.replace(/实操图\s*\d+|下图/g, `图${numbers[0]}`),
    en: question.stem.en.replace(/practical figure\s*\d+/gi, `figure ${numbers[0]}`),
  }
}

export function figureIsLandscape(figure, width = figure.view.width, height = figure.view.height) {
  return figure.kind === 'model' || (Number(width) > 0 && Number(height) > 0 && Number(width) > Number(height))
}
