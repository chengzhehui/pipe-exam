import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,copyFileSync,existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join,dirname } from 'node:path'
import { randomBytes,randomUUID } from 'node:crypto'
import { encryptSnapshot,decryptSnapshot,exportRuntime,importRuntime,autoImportRuntime,planRuntimeImport } from '../scripts/sync-runtime.mjs'
import { acquireRuntimeLock } from '../server/runtime-lock.mjs'

const fresh=()=>mkdtempSync(join(tmpdir(),'exam-secure-sync-'))
const write=(file,value)=>{mkdirSync(dirname(file),{recursive:true});writeFileSync(file,JSON.stringify(value))}
const read=file=>JSON.parse(readFileSync(file,'utf8'))
function fixture(root) {
  const id=randomUUID(),paper={id,name:'加密测试考生',examType:'pipe',status:'prepared',questions:[{id:'Q1',stem:{zh:'试题',en:'Question'}}],answers:{}}
  const row={code:'A2BCD',createdAt:'2026-12-01',candidateName:paper.name,usedAt:null,preparedAttemptId:id,batchId:randomUUID(),attemptId:null}
  write(join(root,'data/runtime/attempts',id+'.json'),paper)
  write(join(root,'data/runtime/access/codes.json'),{version:1,codes:[row]})
  return {id,paper,row}
}
function transfer(from,to) {
  mkdirSync(join(to,'sync-data'),{recursive:true})
  copyFileSync(join(from,'sync-data/exam-runtime.enc.json'),join(to,'sync-data/exam-runtime.enc.json'))
  copyFileSync(join(from,'.exam-sync.key'),join(to,'.exam-sync.key'))
}

test('AES-GCM hides names and codes and authenticates every encrypted snapshot',()=>{
  const key=randomBytes(32),payload={name:'加密测试考生',code:'A2BCD'}
  const bundle=encryptSnapshot(payload,key)
  assert.deepEqual(decryptSnapshot(bundle,key),payload)
  assert.ok(!JSON.stringify(bundle).includes(payload.name));assert.ok(!JSON.stringify(bundle).includes(payload.code))
  assert.throws(()=>decryptSnapshot(bundle,randomBytes(32)),/Wrong key/)
  const corrupted=structuredClone(bundle),bytes=Buffer.from(corrupted.ciphertext,'base64');bytes[0]^=1;corrupted.ciphertext=bytes.toString('base64')
  assert.throws(()=>decryptSnapshot(corrupted,key),/damaged/)
})

test('exports only code/paper records, imports at startup once, and never packages keys, config or logs',()=>{
  const source=fresh(),server=fresh(),{id}=fixture(source)
  write(join(source,'data/runtime/secret.json'),{key:'DO-NOT-PACK'})
  write(join(source,'.env.local'),{password:'DO-NOT-PACK'})
  const exported=exportRuntime({root:source,env:{}})
  assert.equal(exported.codes,1);assert.equal(exported.attempts,1)
  const payload=decryptSnapshot(read(join(source,'sync-data/exam-runtime.enc.json')),Buffer.from(readFileSync(join(source,'.exam-sync.key'),'utf8').trim(),'hex'))
  assert.equal(Object.keys(payload.files).length,2);assert.ok(!JSON.stringify(payload).includes('DO-NOT-PACK'))
  transfer(source,server)
  const result=autoImportRuntime({root:server,env:{}})
  assert.equal(result.changed,2)
  assert.deepEqual(read(join(server,'data/runtime/attempts',id+'.json')),read(join(source,'data/runtime/attempts',id+'.json')))
  assert.equal(autoImportRuntime({root:server,env:{}}).status,'already-imported')
  assert.equal(autoImportRuntime({root:server,env:{EXAM_DATA_DIR:'/test/isolated'}}).status,'disabled')
})

test('live services block exports, missing/wrong keys block imports before any record changes',()=>{
  const source=fresh(),server=fresh();fixture(source)
  const release=acquireRuntimeLock(join(source,'data/runtime'))
  try {assert.throws(()=>exportRuntime({root:source,env:{}}),/Stop the exam service/)} finally {release()}
  exportRuntime({root:source,env:{}})
  mkdirSync(join(server,'sync-data'),{recursive:true});copyFileSync(join(source,'sync-data/exam-runtime.enc.json'),join(server,'sync-data/exam-runtime.enc.json'))
  assert.throws(()=>importRuntime({root:server,env:{}}),/Copy .exam-sync.key/)
  writeFileSync(join(server,'.exam-sync.key'),randomBytes(32).toString('hex'))
  assert.throws(()=>importRuntime({root:server,env:{}}),/Wrong key/)
  assert.equal(existsSync(join(server,'data/runtime/access/codes.json')),false)
})

test('imports back up replaced records and abort the entire operation on concurrent response edits',()=>{
  const source=fresh(),server=fresh(),{id}=fixture(source)
  const sourceFile=join(source,'data/runtime/attempts',id+'.json'),serverFile=join(server,'data/runtime/attempts',id+'.json')
  exportRuntime({root:source,env:{}});transfer(source,server);importRuntime({root:server,env:{}})
  const progressed=read(sourceFile);progressed.status='in_progress';progressed.answers.Q1={response:'来源一'};write(sourceFile,progressed)
  exportRuntime({root:source,env:{}});transfer(source,server);importRuntime({root:server,env:{}})
  assert.equal(read(serverFile).status,'in_progress');assert.equal(existsSync(join(server,'data/runtime/sync-backups')),true)
  const local=read(serverFile);local.answers.Q1.response='服务器本地修改';write(serverFile,local)
  progressed.answers.Q1.response='本机同时修改';write(sourceFile,progressed)
  const codes=read(join(source,'data/runtime/access/codes.json'));codes.codes.push({code:'A3BCD',createdAt:'new',usedAt:null});write(join(source,'data/runtime/access/codes.json'),codes)
  exportRuntime({root:source,env:{}});transfer(source,server)
  assert.throws(()=>importRuntime({root:server,env:{}}),/Sync conflicts/)
  assert.equal(read(serverFile).answers.Q1.response,'服务器本地修改')
  assert.equal(read(join(server,'data/runtime/access/codes.json')).codes.length,1,'a conflict prevents code-store changes too')
})

test('merges never reactivate consumed codes, roll back submitted exams or discard synced grades',()=>{
  const row={code:'A2BCD',createdAt:'same',usedAt:null,attemptId:null}
  const used={...row,usedAt:'used',attemptId:randomUUID(),candidateName:'Name'}
  const paper={name:'Name',examType:'pipe',questions:[],status:'submitted',answers:{}}
  const path='attempts/'+randomUUID()+'.json'
  const plan=planRuntimeImport({'access/codes.json':{version:1,codes:[used]},[path]:paper},{'access/codes.json':{version:1,codes:[row]},[path]:{...paper,status:'in_progress'}})
  assert.deepEqual(plan,{writes:{},conflicts:[]})
  const collision=planRuntimeImport({'access/codes.json':{version:1,codes:[used]}},{'access/codes.json':{version:1,codes:[{...used,attemptId:randomUUID()}]}})
  assert.equal(collision.conflicts.length,1)
  const graded={...paper,grading:{status:'completed'},cloudSync:{status:'synced'}}
  assert.deepEqual(planRuntimeImport({[path]:graded},{[path]:paper}).writes,{})
})
