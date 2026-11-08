import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixedTheoryQuestions } from '../server/fixed-theory.mjs'
import { earnedPoints } from '../server/drawing.mjs'

test('eight fixed bilingual questions preserve standard order and combine the pressure-test item', () => {
  const questions=fixedTheoryQuestions()
  assert.equal(questions.length,8)
  assert.deepEqual(questions.map(q=>q.standardItem),[1,2,3,4,5,7,8,9])
  assert.equal(new Set(questions.map(q=>q.stem.zh)).size,8)
  assert.equal(new Set(questions.map(q=>q.category)).size,8)
  assert.ok(questions.slice(0,5).every(q=>q.paperAnswer))
  assert.equal(questions[2].stem.zh,'法兰螺栓怎样紧固？注意哪些要点？')
  for (const q of questions) {
    assert.equal(q.module,'theory'); assert.equal(q.type,'text'); assert.equal(q.points,0)
    assert.equal(q.asset.type,q.standardItem>=7?'drawing-pages':'none')
    assert.ok(q.stem.zh && q.stem.en)
    assert.deepEqual(q.options,[])
    assert.equal(earnedPoints(q,{response:'考生回答 / Candidate response'}),0)
  }
  assert.equal(questions[0].stem.zh,'泵口法兰配管有哪些要求？')
  assert.doesNotMatch(JSON.stringify(questions[0]),/电机|联轴器|找正数据|灌浆/)
  assert.match(questions[5].stem.zh,/试压前.*准备/)
  assert.match(questions[5].stem.zh,/压力表.*盲板/)
  questions[0].stem.zh='modified'
  assert.notEqual(fixedTheoryQuestions()[0].stem.zh,'modified')
})
