import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { mkdtempSync,readFileSync } from 'node:fs'
import { join,resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { lanUrls } from '../scripts/runtime.mjs'

const root=resolve(import.meta.dirname,'..')
async function freePort(){const s=createServer();await new Promise(done=>s.listen(0,'0.0.0.0',done));const p=s.address().port;await new Promise(done=>s.close(done));return p}
function start(web,api,data){
  const args=process.platform==='win32'?['--input-type=module','-e',`await import(${JSON.stringify(pathToFileURL(join(root,'scripts/dev.mjs')).href)});process.on('message',message=>{if(message==='stop-test')process.emit('SIGTERM')});const monitor=setInterval(()=>{if(process.exitCode!==undefined){clearInterval(monitor);if(process.connected)process.disconnect();setTimeout(()=>process.exit(process.exitCode||0),500)}},50);monitor.unref()`]:['scripts/dev.mjs']
  const child=spawn(process.execPath,args,{cwd:root,stdio:process.platform==='win32'?['ignore','pipe','pipe','ipc']:['ignore','pipe','pipe'],env:{...process.env,EXAM_DEV_WEB_PORT:String(web),EXAM_DEV_API_PORT:String(api),EXAM_DATA_DIR:join(data,'attempts'),EXAM_ACCESS_FILE:join(data,'codes.json')}})
  let output='';child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>output+=chunk)
  const ended=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})))
  return {child,ended,output:()=>output}
}
async function stop(run){
  if(run.child.exitCode===null && !run.child.signalCode){
    // Windows kill(SIGTERM) bypasses JS handlers; ask the harness to emit the
    // same event a console signal delivers. POSIX exercises the OS signal path.
    if(process.platform==='win32')run.child.send('stop-test')
    else run.child.kill('SIGTERM')
  }
  await run.ended
}
async function waitFor(url,run){for(let i=0;i<140;i++){try{const r=await fetch(url);if(r.ok)return r}catch{}if(run.child.exitCode!==null)break;await new Promise(done=>setTimeout(done,50))}throw new Error('Development startup failed: '+run.output())}
async function isReleased(port){
  // Windows TIME_WAIT may prevent immediate rebind even after the listener is
  // gone. Check for an accepting listener rather than confusing it with a leak.
  const listening=await new Promise((done,fail)=>{
    const socket=connect({port,host:'127.0.0.1'})
    socket.once('connect',()=>{socket.destroy();done(true)})
    socket.once('error',error=>{if(error.code==='ECONNREFUSED')done(false);else fail(error)})
  })
  assert.equal(listening,false,`port ${port} still has a listener`)
}

test('dev runner serves LAN pages and API proxy, saves locally and releases both ports on exit',{timeout:25000},async()=>{
  const web=await freePort(),api=await freePort(),data=mkdtempSync(join(tmpdir(),'pipe-dev-')),run=start(web,api,data)
  try{
    const base=`http://127.0.0.1:${web}`
    await waitFor(base+'/api/health',run)
    assert.match(await (await fetch(base)).text(),/src\/main.js/)
    for(const route of ['/pipe-exam','/pipe-exam/','/rivet-exam','/rivet-exam/'])assert.match(await (await fetch(base+route)).text(),/src\/main.js/)
    assert.equal((await (await fetch(base+'/api/health')).json()).resultStorage,'local')
    const keyResponse=await fetch(base+'/.exam-sync.key')
    assert.ok(keyResponse.status===403 || keyResponse.status===404,'sync decryption keys must never be served by Vite')
    const lan=lanUrls(undefined,web)[0]
    if(lan)assert.equal((await fetch(lan+'api/health')).status,200)
    const origin=lan?new URL(lan).origin:base
    const startExam=await fetch(origin+'/api/attempts',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({name:'LAN local candidate',code:'njncc'})})
    assert.equal(startExam.status,201)
    const attempt=await startExam.json();assert.equal(attempt.questions.length,16)
    for(const [i,q] of attempt.questions.slice(0,-1).entries()) {
      const next=await fetch(origin+`/api/attempts/${attempt.id}/next`,{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({questionId:q.id,...(i===0?{answer:{response:'通过局域网本地交卷'}}:{})})})
      assert.equal(next.status,200)
    }
    const response=await fetch(origin+`/api/attempts/${attempt.id}/submit`,{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({drafts:{}})})
    assert.equal(response.status,200);assert.equal((await response.json()).storageStatus,'saved')
    assert.equal(JSON.parse(readFileSync(join(data,'attempts',attempt.id+'.json'),'utf8')).answers['FT-01'].response,'通过局域网本地交卷')
    assert.match(run.output(),/Python is not required/)
  }finally{await stop(run)}
  await isReleased(web);await isReleased(api)
})
test('a busy development web port stops the companion API instead of leaving an orphan',{timeout:20000},async()=>{
  const busy=createServer();await new Promise(done=>busy.listen(0,'0.0.0.0',done))
  const web=busy.address().port,api=await freePort(),run=start(web,api,mkdtempSync(join(tmpdir(),'pipe-dev-busy-')))
  try{
    const result=await run.ended
    assert.notEqual(result.code,0)
    assert.match(run.output(),/already in use|EADDRINUSE/)
  }finally{await stop(run);await new Promise(done=>busy.close(done))}
  await isReleased(api)
})
