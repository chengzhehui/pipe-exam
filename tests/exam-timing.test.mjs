import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startTiming, expireQuestions, upgradeTiming } from '../server/exam-timing.mjs'

test('deadlines retain elapsed time offline and advance at the exact boundary', () => {
  const a = { status: 'in_progress', examType: 'pipe', questions: [{ id: 'a', module: 'theory' }, { id: 'b', module: 'drawing' }, { id: 'c', module: 'prefab' }] }
  a.timing = startTiming(a, 1000)
  assert.deepEqual(a.timing.limits, [180,240,300])
  assert.equal(expireQuestions(a, 180999), false)
  assert.equal(expireQuestions(a, 181000), true)
  assert.equal(a.timing.index, 1)
  assert.equal(a.timing.deadline, 421000)
  const restored = JSON.parse(JSON.stringify(a))
  expireQuestions(restored, 721000)
  assert.equal(restored.timing.index, 3)
  assert.equal(restored.timing.history.length, 3)
  assert.equal(restored.timing.deadline, null)
})

test('active old exams receive current limits once, retaining elapsed time, answers and completed history', () => {
  const a={status:'in_progress',examType:'pipe',questions:[{id:'a',module:'theory'},{id:'b',module:'drawing'},{id:'c',module:'prefab'}],answers:{a:{response:'Existing answer'}},timing:{version:1,index:1,limits:[60,90,120],deadline:151000,history:[{questionId:'a',reason:'next',endedAt:'1970-01-01T00:01:01Z'}]}}
  const history=structuredClone(a.timing.history),answers=structuredClone(a.answers)
  assert.equal(upgradeTiming(a),true)
  assert.deepEqual(a.timing.limits,[180,240,300])
  assert.equal(a.timing.deadline,301000)
  assert.deepEqual(a.timing.history,history);assert.deepEqual(a.answers,answers)
  assert.equal(upgradeTiming(a),false);assert.equal(a.timing.deadline,301000)
  a.status='submitted';a.timing.version=1
  assert.equal(upgradeTiming(a),false)
})

test('version two exams gain sixty seconds on their current question without resetting elapsed time',()=>{
  const a={status:'in_progress',examType:'rivet',questions:[{id:'a',module:'theory'}],timing:{version:2,index:0,limits:[120],deadline:121000,history:[]}}
  assert.equal(upgradeTiming(a),true)
  assert.equal(a.timing.version,3)
  assert.deepEqual(a.timing.limits,[180])
  assert.equal(a.timing.deadline,181000)
  assert.equal(upgradeTiming(a),false)
  assert.equal(a.timing.deadline,181000)
})

test('server enforces ordered answers, persists deadlines, rejects late edits and submits without a browser', async () => {
  process.env.EXAM_DATA_DIR = mkdtempSync(join(tmpdir(), 'timed-exams-'))
  process.env.EXAM_AUTO_GRADE = 'false'
  process.env.PORT = '0'
  const { createAttempt, getAttempt, saveAnswer, advanceAttempt, submitAttempt } = await import('../server/exam.mjs')
  const { readAttempt, writeAttempt } = await import('../server/attempt-store.mjs')
  const { startServer } = await import('../server/index.mjs')
  const pipe = createAttempt('Timed pipe', 'pipe'), rivet = createAttempt('Timed rivet', 'rivet')
  assert.deepEqual(pipe.timing.limits, [180,180,180,180,180,240,240,180,180,180,240,240,240,300,300,240])
  assert.deepEqual(rivet.timing.limits, [...Array(10).fill(180),240,240,240])
  const id = pipe.id, first = pipe.questions[0].id, second = pipe.questions[1].id
  assert.throws(() => saveAnswer(id, second, { response: 'future edit' }, true), /locked/)
  await assert.rejects(submitAttempt(id, {}), /in order/)
  saveAnswer(id, first, { response: 'saved before timeout' }, true)
  assert.equal(getAttempt(id).timing.deadline, pipe.timing.deadline)
  const advanced = advanceAttempt(id, first, { response: 'final first answer' })
  assert.equal(advanced.timing.index, 1)
  assert.equal(advanced.answers[first].response, 'final first answer')
  assert.equal(advanceAttempt(id, first).timing.index, 1, 'duplicate next is idempotent')
  assert.throws(() => saveAnswer(id, first, { response: 'back edit' }, true), /locked/)
  const stored = readAttempt(id)
  stored.timing.deadline = Date.now() - 1
  writeAttempt(stored)
  const afterTimeout = advanceAttempt(id, second, { response: 'late answer' })
  assert.equal(afterTimeout.timing.index, 2, 'late next cannot skip the new question')
  assert.equal(afterTimeout.answers[second], undefined)
  const beforeOffline = readAttempt(id)
  beforeOffline.timing.deadline = Date.now() - 24 * 60 * 60 * 1000
  writeAttempt(beforeOffline)
  const server = startServer()
  try {
    if (!server.listening) await new Promise(done => server.once('listening', done))
    const submitted = readAttempt(id)
    assert.equal(submitted.status, 'submitted', 'startup recovers deadlines without a connected browser')
    assert.equal(submitted.timing.index, 16)
    assert.equal(submitted.answers[first].response, 'final first answer')
    const live = readAttempt(rivet.id)
    live.timing.deadline = Date.now() - 24 * 60 * 60 * 1000
    writeAttempt(live)
    await new Promise(done => setTimeout(done, 1250))
    assert.equal(readAttempt(rivet.id).status, 'submitted', 'background timer submits the final question')
  } finally { await new Promise(done => server.close(done)) }
})
