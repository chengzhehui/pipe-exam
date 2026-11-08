import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prefabColors } from '../src/model/prefabColors.js'

test('shop connections form spools, field welds alternate colors, installation parts keep original', () => {
  const welds = [
    { id: 'w1', connectedComponentIds: ['a', 'b'] },
    { id: 'w2', connectedComponentIds: ['b', 'c'] },
    { id: 'w3', connectedComponentIds: ['c', 'd'] },
    { id: 'w4', connectedComponentIds: ['d', 'e'] },
  ]
  const colors = prefabColors(welds, { w1: 'S', w2: 'F', w3: 'S', w4: 'F' })
  assert.equal(colors.get('a'), colors.get('b'))
  assert.equal(colors.get('c'), colors.get('d'))
  assert.notEqual(colors.get('b'), colors.get('c'))
  assert.equal(colors.has('e'), false)
  const merged = prefabColors(welds, { w1: 'S', w2: 'S', w3: 'S' })
  assert.equal(new Set(merged.values()).size, 1)
  assert.equal(prefabColors(welds, {}).size, 0)
})
