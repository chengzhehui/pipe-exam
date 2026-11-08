import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawingQuestions, selectDrawingQuestions, drawingCategories } from '../server/drawing.mjs'

test('stratified sampling selects one on-site entry per category and one elbow without mutating the bank', () => {
  const bank = drawingQuestions(), snapshot = JSON.stringify(bank)
  const first = selectDrawingQuestions(bank, min => min)
  const last = selectDrawingQuestions(bank, (_, max) => max-1)
  assert.deepEqual(first.map(q => q.id), last.map(q => q.id))
  for (const selected of [first, last, selectDrawingQuestions(bank)]) {
    assert.equal(selected.length, 6)
    assert.equal(new Set(selected.map(q => q.id)).size, 6)
    for (const category of drawingCategories) assert.equal(selected.filter(q => q.category === category).length, 1)
  }
  assert.equal(JSON.stringify(bank), snapshot)
  assert.throws(() => selectDrawingQuestions(bank.filter(q => q.category !== drawingCategories[0])))
  assert.throws(() => selectDrawingQuestions([...bank, bank[0]]))
})
