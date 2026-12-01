import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { examTypeForPath } from '../src/examTypes.js'
import { rivetQuestions } from '../server/rivet-questions.mjs'
import { selectAttemptDrawings } from '../server/random-drawing.mjs'
import { fixedTheoryQuestions } from '../server/fixed-theory.mjs'

test('exam routes are exact and pipe drawing choices are fixed snapshots without repeated screenshots', () => {
  assert.equal(examTypeForPath('/pipe-exam').id,'pipe')
  assert.equal(examTypeForPath('/rivet-exam/').id,'rivet')
  for(const path of ['/','/not-an-exam','/pipe-exam/file']) assert.equal(examTypeForPath(path),null)
  const source=fixedTheoryQuestions()
  const first=selectAttemptDrawings(source,()=>0).filter(q=>q.asset.randomSelection)
  const last=selectAttemptDrawings(source,(start,end)=>end-1).filter(q=>q.asset.randomSelection)
  assert.equal(new Set(first.map(q=>q.asset.url)).size,3)
  assert.notEqual(first[0].asset.url,last[0].asset.url)
  assert.equal(source.find(q=>q.asset.views).asset.views.length,10)
  assert.ok(first.every(q=>q.asset.views.length===1 && q.asset.url===q.asset.views[0].url))
})

test('rivet questions preserve document figure associations, both column-base figures, and all three practical sources',()=>{
  const questions=rivetQuestions()
  assert.equal(questions.length,13)
  assert.equal(questions.filter(q=>q.module==='theory').length,10)
  assert.equal(questions.filter(q=>q.module==='workshop').length,3)
  assert.deepEqual(questions.slice(0,6).map(q=>q.asset.views?.map(v=>v.label.zh)),[['文档图1'],['文档图2'],['文档图2'],['文档图2'],['文档图3','文档图4'],['文档图5']])
  assert.ok(questions.every(q=>q.stem.zh && q.stem.en && q.points===0 && q.recordOnly && !q.options.length))
  const manifest=JSON.parse(readFileSync(new URL('../data/rivet-exam-assets.json',import.meta.url),'utf8'))
  for(const view of [...manifest.theory,...manifest.practical]) {
    const image=readFileSync(new URL(`../public${view.url}`,import.meta.url))
    assert.equal(createHash('sha256').update(image).digest('hex'),view.imageSha256)
  }
  assert.match(questions[10].asset.views[0].pdfUrl,/SD19EQ5902A0.pdf/)
  assert.deepEqual(questions.slice(10).map(q=>q.id),['RV-P3','RV-P1','RV-P2'])
  assert.deepEqual(questions.slice(10).map(q=>q.asset.views[0].source),['SD19EQ5902A0 带放水管排污孔(DN50~DN200)(不锈钢系列).pdf','2.png','3.png'])
  questions.slice(10).forEach((q,index)=>{
    assert.match(q.stem.zh,new RegExp(`实操图${index+1}`))
    assert.match(q.stem.en,new RegExp(`practical figure ${index+1}`))
  })
})

test('both exam types start through one server, refresh and submit independently with a persisted trade', {timeout:15000}, async()=>{
  const probe=createServer();await new Promise(done=>probe.listen(0,'127.0.0.1',done));const port=probe.address().port;await new Promise(done=>probe.close(done))
  const data=mkdtempSync(join(tmpdir(),'trade-exams-')),base=`http://127.0.0.1:${port}`
  const child=spawn(process.execPath,['server/index.mjs'],{cwd:new URL('..',import.meta.url),stdio:'ignore',env:{...process.env,PORT:String(port),EXAM_DATA_DIR:join(data,'attempts'),EXAM_ACCESS_FILE:join(data,'codes.json')}})
  async function api(path,method='GET',payload){const res=await fetch(base+path,{method,headers:{'Content-Type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{})});return {status:res.status,data:await res.json()}}
  try {
    let ready=false
    for(let i=0;i<100;i++){try{if((await api('/api/health')).status===200){ready=true;break}}catch{}await new Promise(done=>setTimeout(done,30))}
    assert.ok(ready)
    for(const route of ['/','/pipe-exam','/pipe-exam/','/rivet-exam','/rivet-exam/']) {
      const response=await fetch(base+route);assert.equal(response.status,200);assert.match(await response.text(),/id="app"/)
    }
    assert.equal((await fetch(base+'/unknown-exam')).status,404)
    assert.equal((await api('/api/attempts','POST',{name:'test',code:'NJNCC',examType:'invalid'})).status,400)
    const pipe=(await api('/api/attempts','POST',{name:'pipe',code:'NJNCC',examType:'pipe'})).data
    const rivet=(await api('/api/attempts','POST',{name:'rivet',code:'NJNCC',examType:'rivet'})).data
    assert.equal(pipe.questions.length,16);assert.equal(rivet.questions.length,13)
    assert.equal(rivet.examType,'rivet');assert.notEqual(pipe.id,rivet.id)
    assert.deepEqual((await api(`/api/attempts/${pipe.id}`)).data.questions,pipe.questions)
    const saved=await api(`/api/attempts/${rivet.id}/answers`,'PUT',{questionId:'RV-T01',draft:true,answer:{response:'材料识别记录'}})
    assert.equal(saved.status,200)
    for(const q of rivet.questions.slice(0,-1)) await api(`/api/attempts/${rivet.id}/next`,'POST',{questionId:q.id,...(q.id==='RV-P1'?{answer:{response:'实操记录'}}:{})})
    const result=(await api(`/api/attempts/${rivet.id}/submit`,'POST',{drafts:{}})).data
    assert.equal(result.status,'submitted');assert.equal(result.examType,'rivet');assert.equal(result.storageStatus,'saved')
    assert.equal(result.answers['RV-T01'].response,'材料识别记录');assert.equal(result.answers['RV-P1'].response,'实操记录')
    assert.equal((await api(`/api/attempts/${pipe.id}`)).data.status,'in_progress')
    assert.equal(JSON.parse(readFileSync(join(data,'attempts',rivet.id+'.json'),'utf8')).examType,'rivet')
  } finally {if(child.exitCode===null){const ended=new Promise(done=>child.once('exit',done));child.kill();await ended}}
})
