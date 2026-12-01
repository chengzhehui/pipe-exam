import { fixedTheoryQuestions } from '../server/fixed-theory.mjs'
import { drawingQuestions } from '../server/drawing.mjs'
import { practicalQuestions } from '../server/practical.mjs'
import { rivetQuestions } from '../server/rivet-questions.mjs'
const scenarios = practicalQuestions().map(({pipelines,...q})=>q)
process.stdout.write(JSON.stringify({pipe:[...fixedTheoryQuestions(),...drawingQuestions()],rivet:rivetQuestions(),scenarios}))
