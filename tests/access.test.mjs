import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer, request as httpRequest } from 'node:http'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer as createViteServer } from 'vite'

const root=resolve(import.meta.dirname,'..')
async function freePort(){ const s=createServer();await new Promise(done=>s.listen(0,'127.0.0.1',done));const p=s.address().port;await new Promise(done=>s.close(done));return p }
test('admin sessions protect codes; single-use redemption is atomic and survives restart; NJNCC is reusable',async()=>{
 const data=mkdtempSync(join(tmpdir(),'pipe-access-')),codeFile=join(data,'codes.json')
 let child,base,cookie
 async function api(path,method='GET',payload,auth=false,origin){
  const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(auth?{Cookie:cookie}:{}),...(origin?{Origin:origin}:{})},...(payload===undefined?{}:{body:JSON.stringify(payload)})})
  return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]}
 }
 async function start(){
  const port=await freePort();base=`http://127.0.0.1:${port}`
  child=spawn(process.execPath,['server/index.mjs'],{cwd:root,stdio:'ignore',env:{...process.env,PORT:String(port),EXAM_DATA_DIR:join(data,'attempts'),EXAM_ACCESS_FILE:codeFile,EXAM_ADMIN_PASSWORD:'njncc123',H3_API_URL:'http://127.0.0.1:1'}})
  let ready=false
  for(let i=0;i<50;i++){try{if((await api('/api/health')).status===200){ready=true;break}}catch{}await new Promise(done=>setTimeout(done,100))}
  assert.ok(ready)
 }
 async function stop(){if(child){const exited=new Promise(done=>child.once('exit',done));child.kill();await exited;child=null}}
 try{
  await start()
  assert.equal((await api('/api/admin/codes')).status,401)
  assert.equal((await api('/api/admin/codes','POST',{count:1})).status,401)
  assert.equal((await api('/api/admin/login','POST',{password:'bad'})).status,401)
  const login=await api('/api/admin/login','POST',{password:'njncc123'});assert.equal(login.status,200);cookie=login.cookie;assert.ok(cookie)
  // Exercise the actual development proxy config, not only the direct Node API.
  const backend=base
  const vite=await createViteServer({configFile:resolve(root,'vite.config.js'),root,logLevel:'silent',server:{host:'127.0.0.1',port:0,strictPort:false},plugins:[{
   name:'test-api-target',configResolved(config){
    const proxy=config.server.proxy['/api']
    config.server.proxy['/api']=typeof proxy==='string'?backend:{...proxy,target:backend}
   },
  }]})
  try{
   await vite.listen()
   const browserOrigin=`http://127.0.0.1:${vite.httpServer.address().port}`
   const proxyPost=(path,headers,payload)=>new Promise((done,reject)=>{
    const request=httpRequest(browserOrigin+path,{method:'POST',headers},response=>{
     let text='';response.on('data',chunk=>{text+=chunk});response.on('end',()=>done({status:response.statusCode,headers:response.headers,text}))
    });request.on('error',reject);request.end(JSON.stringify(payload))
   })
   // Also model a phone using a LAN address: browser Origin and Host must survive together.
   for(const origin of [browserOrigin,`http://192.168.1.88:${vite.httpServer.address().port}`]){
    const host=new URL(origin).host
    const signedIn=await proxyPost('/api/admin/login',{Origin:origin,Host:host,'Content-Type':'application/json'},{password:'njncc123'})
    assert.equal(signedIn.status,200,`same-origin admin login through Vite (${origin}): ${signedIn.text}`)
    const proxyCookie=signedIn.headers['set-cookie'][0].split(';')[0]
    const headers={Origin:origin,Host:host,Cookie:proxyCookie,'Content-Type':'application/json'}
    const generated=await proxyPost('/api/admin/codes',headers,{count:1})
    assert.equal(generated.status,201,'authenticated code generation must work through Vite')
    assert.equal((await proxyPost('/api/admin/codes',{...headers,Origin:'https://invalid.example'},{count:1})).status,403)
    await proxyPost('/api/admin/logout',headers,{})
   }
  }finally{await vite.close()}
  assert.equal((await api('/api/admin/codes','POST',{count:1},true,'https://invalid.example')).status,403)
  assert.equal((await api('/api/admin/codes','POST',{count:101},true)).status,400)
  const generated=await api('/api/admin/codes','POST',{count:3},true)
  assert.equal(generated.status,201)
  const codes=generated.data.codes.map(r=>r.code)
  assert.equal(new Set(codes).size,3)
  for(const code of codes){assert.match(code,/^[A-Z0-9]{5}$/);assert.match(code,/[A-Z]/);assert.match(code,/[0-9]/);assert.notEqual(code,'NJNCC')}
  assert.equal((await api('/api/attempts','POST',{name:'Missing code'})).status,403)
  assert.equal((await api('/api/attempts','POST',{name:'Wrong code',code:'AAAAA'})).status,403)
  assert.equal((await api('/api/attempts','POST',{name:'',code:codes[0]})).status,400)
  const first=await api('/api/attempts','POST',{name:'First candidate',code:codes[0].toLowerCase()})
  assert.equal(first.status,201)
  assert.equal((await api('/api/attempts','POST',{name:'Reuse',code:codes[0]})).status,403)
  const concurrent=await Promise.all([1,2].map(i=>api('/api/attempts','POST',{name:`Concurrent ${i}`,code:codes[1]})))
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,403])
  for(const code of ['njncc','NJNCC'])assert.equal((await api('/api/attempts','POST',{name:'Permanent',code})).status,201)
  const listed=(await api('/api/admin/codes','GET',undefined,true)).data.codes
  assert.equal(listed.filter(r=>r.usedAt).length,2)
  assert.equal(listed.find(r=>r.code===codes[0]).candidateName,'First candidate')
  assert.equal(JSON.parse(readFileSync(codeFile,'utf8')).codes.find(r=>r.code===codes[0]).attemptId,first.data.id)
  await api('/api/admin/logout','POST',{},true)
  assert.equal((await api('/api/admin/codes','GET',undefined,true)).status,401)
  for(let i=0;i<5;i++)assert.equal((await api('/api/admin/login','POST',{password:'bad'})).status,401)
  assert.equal((await api('/api/admin/login','POST',{password:'njncc123'})).status,429)
  await stop();await start()
  assert.equal((await api(`/api/attempts/${first.data.id}`)).status,200)
  assert.equal((await api('/api/attempts','POST',{name:'Reuse after restart',code:codes[0]})).status,403)
  assert.equal((await api('/api/attempts','POST',{name:'Unused after restart',code:codes[2]})).status,201)
  assert.equal((await api('/api/attempts','POST',{name:'Permanent after restart',code:'NJNCC'})).status,201)
 }finally{await stop()}
})
