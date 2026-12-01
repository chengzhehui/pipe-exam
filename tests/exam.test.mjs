import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { practicalTargets } from '../server/practical.mjs'

const root=resolve(import.meta.dirname,'..')
async function listen(server){return new Promise(done=>server.listen(0,'127.0.0.1',()=>done(server.address().port)))}
async function close(server){await new Promise(done=>server.close(done))}
async function freePort(){const s=createServer();const port=await listen(s);await close(s);return port}

test('all 16 responses save locally, survive restart and never call an external question/result API',async()=>{
 const data=mkdtempSync(join(tmpdir(),'pipe-local-results-')),attemptDir=join(data,'attempts')
 let externalCalls=0
 const trap=createServer((req,res)=>{externalCalls++;res.writeHead(500);res.end('External service is disabled')})
 const trapPort=await listen(trap),port=await freePort(),base=`http://127.0.0.1:${port}`
 let child
 async function api(path,method='GET',payload){const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{})});return {status:r.status,data:await r.json()}}
 async function start(){
  child=spawn(process.execPath,['server/index.mjs'],{cwd:root,stdio:'ignore',env:{...process.env,PORT:String(port),EXAM_DATA_DIR:attemptDir,EXAM_ACCESS_FILE:join(data,'codes.json'),H3_API_URL:`http://127.0.0.1:${trapPort}`,H3_ENGINE_CODE:'unused',H3_ENGINE_SECRET:'unused'}})
  for(let i=0;i<70;i++){try{if((await api('/api/health')).status===200)return}catch{}await new Promise(done=>setTimeout(done,50))}
  throw new Error('Server did not start')
 }
 async function stop(){if(child && child.exitCode===null){const ended=new Promise(done=>child.once('exit',done));child.kill();await ended}}
 try{
  await start()
  assert.equal((await api('/api/health')).data.resultStorage,'local')
  const created=await api('/api/attempts','POST',{name:'Local candidate',code:'NJNCC'})
  assert.equal(created.status,201)
  const attempt=created.data,id=attempt.id,questions=attempt.questions
  assert.equal(questions.length,16)
  assert.equal(attempt.examType,'pipe')
  for(const q of questions.filter(q=>q.asset.type==='drawing-pages')) {
   assert.equal(q.asset.views.length,1);assert.equal(q.asset.manualSelection,false)
   assert.equal(q.asset.randomSelection,true);assert.equal(q.asset.url,q.asset.views[0].url)
  }
  assert.equal(new Set(questions.slice(7,10).map(q=>q.asset.url)).size,3)
  assert.equal(new Set(questions.map(q=>q.id)).size,16)
  assert.equal(questions[5].id,'EC-EXAMINER');assert.equal(questions[6].id,'OS-B1')
  assert.deepEqual(questions.slice(10,13).map(q=>q.id),['OS-S1','OS-P1','OS-I1'])
  assert.deepEqual(questions.slice(13,15).map(q=>q.module),['prefab','schedule'])
  assert.equal(questions[15].id,'OS-PID1')
  assert.ok(questions.every(q=>!('answer' in q) && !('explanation' in q)))
  const drafts={}
  for(const q of questions){
   drafts[q.id]=q.type==='fields'?{height90:382,height45:159}:q.type==='onsite'?{drawingRef:'client cannot replace the assigned drawing',response:'现场作答记录 / Drawing response'}:q.type==='text'?{response:'请写在答卷上 / Written response',...(q.asset.views?{drawingRef:q.asset.views[0].drawingRef}:{})}:q.module==='prefab'?{choices:{[q.targets[0].id]:'S'},reason:'预制划分依据 / Prefabrication reason'}:{crews:3,fitters:2,welders:2,helpers:2,hours:8,assemblyRate:'',weldRate:'',durationDays:'',cranes:[],craneUnknown:false,craneReason:'',reason:'先主线后支线 / Main lines first',idleDays:[],assignments:[]}
  }
  assert.equal((await api(`/api/attempts/${id}/answers`,'PUT',{questionId:'OS-S1',answer:drafts['OS-S1'],draft:true})).status,400)
  assert.equal((await api(`/api/attempts/${id}/submit`,'POST',{drafts:{}})).status,400)
  for(const q of questions.slice(0,-1)) {
    const advanced=await api(`/api/attempts/${id}/next`,'POST',{questionId:q.id,answer:drafts[q.id]})
    assert.equal(advanced.status,200)
  }
  const submitted=await api(`/api/attempts/${id}/submit`,'POST',{drafts:{[questions.at(-1).id]:drafts[questions.at(-1).id]}})
  assert.equal(submitted.status,200);assert.equal(submitted.data.storageStatus,'saved')
  for(const key of ['score','total','moduleScores','details','syncStatus','h3ResultId'])assert.ok(!(key in submitted.data))
  assert.equal(submitted.data.answers['EC-EXAMINER'].height90,382)
  for(const q of questions.filter(q=>q.asset.randomSelection))assert.equal(submitted.data.answers[q.id].drawingRef,q.asset.views[0].drawingRef)
  const stored=JSON.parse(readFileSync(join(attemptDir,id+'.json'),'utf8'))
  assert.equal(stored.questions.length,16);assert.equal(Object.keys(stored.answers).length,16)
  assert.equal(questions.reduce((sum,q)=>sum+q.points,0),100)
  assert.ok(questions.every(q=>!('assessmentReference' in q)))
  assert.ok(stored.questions.every(q=>q.assessmentReference.status==='approved'))
  assert.equal(stored.storageStatus,'saved');assert.equal(stored.status,'submitted')
  for(const id of ['FT-07','FT-09','FT-10'])assert.equal(stored.answers[id].drawingRef,questions.find(q=>q.id===id).asset.views[0].drawingRef)
  assert.deepEqual((await api(`/api/attempts/${id}/submit`,'POST',{drafts:{}})).data,submitted.data)
  assert.deepEqual(JSON.parse(readFileSync(join(attemptDir,id+'.json'),'utf8')),stored)
  await stop();await start();assert.deepEqual((await api(`/api/attempts/${id}`)).data,submitted.data)
  const incomplete=await api('/api/attempts','POST',{name:'Incomplete candidate',code:'NJNCC'})
  for(const [i,q] of incomplete.data.questions.slice(0,-1).entries()) await api(`/api/attempts/${incomplete.data.id}/next`,'POST',{questionId:q.id,...(i===0?{answer:{response:'Only one response'}}:{})})
  const result=await api(`/api/attempts/${incomplete.data.id}/submit`,'POST',{drafts:{}})
  assert.equal(result.status,200);assert.equal(result.data.storageStatus,'saved');assert.equal(Object.keys(result.data.answers).length,1)
  assert.match(result.data.practicalDetails[0].summary,/Unanswered/)
  assert.equal(externalCalls,0)
 }finally{await stop();await close(trap)}
})
