import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paperFigures,paperStem,figureIsLandscape } from '../src/paperFigures.js'
import { rivetQuestions } from '../server/rivet-questions.mjs'

test('compact papers number shared figures once and map all practical stems to the same attachment numbers',()=>{
  const questions=rivetQuestions(),original=structuredClone(questions)
  const {figures,references}=paperFigures({questions})
  assert.equal(figures.length,8)
  assert.deepEqual(references.slice(0,6),[[1],[2],[2],[2],[3,4],[5]])
  assert.deepEqual(references.slice(10),[[6],[7],[8]])
  assert.deepEqual(figures[1].questionNumbers,[2,3,4])
  assert.deepEqual(figures.map(f=>f.number),[1,2,3,4,5,6,7,8])
  assert.match(paperStem(questions[10],references[10]).zh,/查看图6/)
  assert.match(paperStem(questions[10],references[10]).en,/figure 6/)
  assert.match(paperStem(questions[5],references[5]).zh,/查看图5/)
  assert.deepEqual(questions,original,'PDF wording must not alter frozen online papers or grading references')
})

test('different PDF pages receive different figure numbers and image/model attachments share one numbering sequence',()=>{
  const q=asset=>({id:'q',asset,stem:{zh:'查看本图',en:'Study this figure'}})
  const paper={questions:[q({views:[{url:'/page1.webp',pdfUrl:'/atlas.pdf#page=1'}]}),q({views:[{url:'/page2.webp',pdfUrl:'/atlas.pdf#page=2'}]}),q({views:[{url:'/page1.webp',pdfUrl:'/atlas.pdf#page=1'}]}),q({type:'image',url:'/model.png'}),q({type:'json',url:'/model.json.gz'})]}
  const result=paperFigures(paper)
  assert.deepEqual(result.references,[[1],[2],[1],[3],[4]])
  assert.deepEqual(result.figures.map(f=>f.kind),['pdf','pdf','image','model'])
})

test('paper attachment orientation follows the actual drawing dimensions and treats model views as landscape',()=>{
  assert.equal(figureIsLandscape({kind:'image',view:{width:1600,height:900}}),true)
  assert.equal(figureIsLandscape({kind:'image',view:{width:900,height:1600}}),false)
  assert.equal(figureIsLandscape({kind:'image',view:{}},2400,1600),true)
  assert.equal(figureIsLandscape({kind:'model',view:{}}),true)
})
