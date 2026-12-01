import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { apiNodeArgs,lanUrls,supportedNode } from '../scripts/runtime.mjs'
import { devPorts,devHost } from '../scripts/dev-settings.mjs'
import { pythonCandidates,findPython } from '../scripts/run-python.mjs'
import { planCleanup,applyCleanup } from '../scripts/clean-unused-assets.mjs'

test('Mac/Windows startup uses portable paths, optional configuration and default LAN port 8117',()=>{
  assert.deepEqual(devPorts({}),{web:8117,api:8118});assert.equal(devHost,'0.0.0.0')
  assert.throws(()=>devPorts({EXAM_DEV_WEB_PORT:'8118'}));assert.throws(()=>devPorts({EXAM_DEV_WEB_PORT:'invalid'}))
  for(const version of ['20.19.0','22.12.0','24.11.1'])assert.ok(supportedNode(version))
  for(const version of ['18.20.0','20.18.0','21.7.0','22.11.0'])assert.equal(supportedNode(version),false)
  const root=mkdtempSync(join(tmpdir(),'pipe runtime 空格 '))
  assert.deepEqual(apiNodeArgs({root,env:{}}),[join(root,'server/index.mjs')])
  writeFileSync(join(root,'.env.local'),'EXAM_ADMIN_PASSWORD=fixture\n')
  assert.deepEqual(apiNodeArgs({root,env:{}}),[`--env-file=${join(root,'.env.local')}`,join(root,'server/index.mjs')])
  assert.deepEqual(lanUrls({loop:[{family:'IPv4',address:'127.0.0.1',internal:true}],lan:[{family:'IPv4',address:'192.168.1.30',internal:false},{family:'IPv6',address:'::1',internal:false}]}),['http://192.168.1.30:8117/'])
})
test('Python preparation prefers python3 on macOS, supports PYTHON paths and never retries a failed script',()=>{
  assert.equal(pythonCandidates('darwin',{})[0].command,'python3')
  assert.equal(pythonCandidates('win32',{})[0].command,'python')
  assert.deepEqual(pythonCandidates('darwin',{PYTHON:'/Mac Python/bin/python3'}),[{command:'/Mac Python/bin/python3',args:[]}])
  const calls=[]
  assert.equal(findPython({platform:'darwin',env:{},probe:(command)=>{calls.push(command);return {status:command==='python'?0:1}}}).command,'python')
  assert.deepEqual(calls,['python3','python'])
  assert.throws(()=>findPython({platform:'darwin',env:{},probe:()=>({error:new Error('ENOENT')})}),/Python 3/)
})
test('asset cleanup keeps current/shared files and codes; history removal needs an explicit flag',()=>{
  const root=mkdtempSync(join(tmpdir(),'pipe-cleanup-'))
  for(const dir of ['data/runtime/access','data/runtime/attempts','public'])mkdirSync(join(root,dir),{recursive:true})
  for(const bank of ['scenario-questions','support-atlas','iso-material-atlas','plan-layout-atlas','pid-atlas','hatched-iso-atlas','model-screenshot-atlas','rivet-exam-assets'])writeFileSync(join(root,`data/${bank}.json`),JSON.stringify({asset:{url:'/current.webp?v=2#part'}}))
  writeFileSync(join(root,'public/current.webp'),'active');writeFileSync(join(root,'public/retired.svg'),'retired')
  writeFileSync(join(root,'data/runtime/attempts/old.json'),JSON.stringify({id:'old',questions:[{asset:{url:'/retired.svg'}}]}))
  writeFileSync(join(root,'data/runtime/access/codes.json'),'keep-codes')
  assert.equal(planCleanup(root).files.length,0)
  const result=applyCleanup(root,{voidHistory:true})
  assert.equal(result.removedFiles,2)
  assert.ok(existsSync(join(root,'public/current.webp')))
  assert.equal(readFileSync(join(root,'data/runtime/access/codes.json'),'utf8'),'keep-codes')
  assert.equal(planCleanup(root).files.length,0)
  writeFileSync(join(root,'data/scenario-questions.json'),JSON.stringify({asset:{url:'/../outside.txt'}}))
  assert.throws(()=>planCleanup(root),/outside project/)
})
