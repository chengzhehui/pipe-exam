import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, renameSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync, gunzipSync } from 'node:zlib'
import { runtimeIsRunning } from '../server/runtime-lock.mjs'

const appRoot = fileURLToPath(new URL('..', import.meta.url))
const uuid = /^[a-f0-9-]{36}$/
const canonical = value => JSON.stringify(value && typeof value === 'object' ? Array.isArray(value) ? value.map(v=>JSON.parse(canonical(v))) : Object.fromEntries(Object.keys(value).sort().map(k=>[k,JSON.parse(canonical(value[k]))])) : value)
const digest = value => createHash('sha256').update(canonical(value)).digest('hex')
function locations(root=appRoot, env=process.env) {
  const attempts = resolve(root, env.EXAM_DATA_DIR || 'data/runtime/attempts')
  return { root, attempts, codes: resolve(root, env.EXAM_ACCESS_FILE || 'data/runtime/access/codes.json'), runtime: dirname(attempts),
    key: resolve(root, env.EXAM_SYNC_KEY_FILE || '.exam-sync.key'), bundle: join(root,'sync-data/exam-runtime.enc.json'), state: join(dirname(attempts),'sync-state.json') }
}
function atomic(file, value) {
  mkdirSync(dirname(file), { recursive:true })
  const temp = `${file}.${randomUUID()}.tmp`
  writeFileSync(temp, typeof value === 'string' ? value : JSON.stringify(value), { mode:0o600 })
  renameSync(temp,file)
}
function readJson(file) { return JSON.parse(readFileSync(file,'utf8')) }
function keyAt(path, create=false) {
  if (!existsSync(path) && create) { mkdirSync(dirname(path),{recursive:true});writeFileSync(path,randomBytes(32).toString('hex')+'\n',{flag:'wx',mode:0o600}) }
  if (!existsSync(path)) throw new Error('缺少解密密钥，请将本机 .exam-sync.key 单独拷贝到服务器项目根目录；密钥不会上传GitHub。 / Copy .exam-sync.key separately to the server project root.')
  const text=readFileSync(path,'utf8').trim()
  if (!/^[a-f0-9]{64}$/i.test(text)) throw new Error('同步密钥文件格式无效。 / Invalid synchronization key file.')
  return Buffer.from(text,'hex')
}
export function encryptSnapshot(payload, key) {
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
  const ciphertext=Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(payload)))),cipher.final()])
  return {version:1,algorithm:'AES-256-GCM',keyId:createHash('sha256').update(key).digest('hex').slice(0,16),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')}
}
export function decryptSnapshot(bundle,key) {
  try {
    if (bundle.version!==1 || bundle.algorithm!=='AES-256-GCM') throw new Error('format')
    const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(bundle.iv,'base64'))
    decipher.setAuthTag(Buffer.from(bundle.tag,'base64'))
    return JSON.parse(gunzipSync(Buffer.concat([decipher.update(Buffer.from(bundle.ciphertext,'base64')),decipher.final()]),{maxOutputLength:256*1024*1024}).toString('utf8'))
  } catch { throw new Error('密钥不匹配或加密数据包已损坏，未修改本地考试数据。 / Wrong key or damaged archive; local exam data was not changed.') }
}
function validate(payload) {
  if (payload.version!==1 || !uuid.test(payload.id) || !payload.files || typeof payload.files!=='object' || Array.isArray(payload.files)) throw new Error('Invalid encrypted snapshot')
  for (const [path,value] of Object.entries(payload.files)) {
    if (path==='access/codes.json') {
      if (value.version!==1 || !Array.isArray(value.codes) || value.codes.some(row=>!(/^[A-Z0-9]{5}$/.test(row.code))) || new Set(value.codes.map(row=>row.code)).size!==value.codes.length) throw new Error('Invalid access code snapshot')
    } else {
      const match=path.match(/^attempts\/([a-f0-9-]{36})\.json$/)
      if (!match || value.id!==match[1] || !Array.isArray(value.questions) || !['prepared','in_progress','submitted'].includes(value.status)) throw new Error('Invalid attempt snapshot path or content')
    }
  }
  for (const row of payload.files['access/codes.json']?.codes || []) if(row.preparedAttemptId && !payload.files[`attempts/${row.preparedAttemptId}.json`]) throw new Error('Assigned paper is missing from snapshot')
  return payload
}
function localFiles(paths) {
  const files={}
  if(existsSync(paths.codes)) files['access/codes.json']=readJson(paths.codes)
  if(existsSync(paths.attempts)) for(const name of readdirSync(paths.attempts).filter(name=>/^[a-f0-9-]{36}\.json$/.test(name))) files[`attempts/${name}`]=readJson(join(paths.attempts,name))
  return files
}
function filePath(paths,key) { return key==='access/codes.json' ? paths.codes : join(paths.attempts,key.slice('attempts/'.length)) }
function ensureStopped(paths) { if(runtimeIsRunning(paths.runtime)) throw new Error('请先停止考试服务，再导入或导出数据；操作完成后重新启动。 / Stop the exam service before importing or exporting data.') }
function saveState(paths,payload) { atomic(paths.state,{version:1,snapshotId:payload.id,hashes:Object.fromEntries(Object.entries(payload.files).map(([k,v])=>[k,digest(v)]))}) }

export function exportRuntime({root=appRoot,env=process.env}={}) {
  const paths=locations(root,env);ensureStopped(paths)
  // Reconcile a newly pulled snapshot before publishing this machine's state.
  if(existsSync(paths.bundle)) importRuntime({root,env})
  const files=localFiles(paths),payload=validate({version:1,id:randomUUID(),createdAt:new Date().toISOString(),files})
  const bundle=encryptSnapshot(payload,keyAt(paths.key,true))
  atomic(paths.bundle,bundle);saveState(paths,payload)
  return {snapshotId:payload.id,codes:files['access/codes.json']?.codes.length || 0,attempts:Object.keys(files).filter(k=>k.startsWith('attempts/')).length,bundle:paths.bundle,keyFile:paths.key}
}

// Usage is monotonic: an unused copy can never reactivate a consumed code.
function mergeCodes(local,remote) {
  const rows=new Map(local.codes.map(row=>[row.code,row]))
  for(const incoming of remote.codes) {
    const current=rows.get(incoming.code)
    if (!current) {rows.set(incoming.code,incoming);continue}
    if (current.createdAt!==incoming.createdAt || current.preparedAttemptId!==incoming.preparedAttemptId || current.batchId!==incoming.batchId) throw new Error('验证码碰撞或绑定冲突 / Access-code assignment conflict')
    if (current.usedAt && incoming.usedAt && current.attemptId!==incoming.attemptId) throw new Error('同一验证码在两端被用于不同试卷 / Code consumed by different exams on two machines')
    if (incoming.usedAt && !current.usedAt) rows.set(incoming.code,incoming)
    else if (current.usedAt && !incoming.usedAt) continue
    else if (digest(current)!==digest(incoming)) throw new Error('验证码信息存在冲突 / Access-code data conflict')
  }
  return {version:1,codes:[...rows.values()]}
}

export function planRuntimeImport(local,remote,base={}) {
  const writes={},conflicts=[]
  for (const [path,incoming] of Object.entries(remote)) {
    const current=local[path],incomingHash=digest(incoming),currentHash=current===undefined?null:digest(current)
    if(currentHash===incomingHash || base[path]===incomingHash) continue
    if(current===undefined) {writes[path]=incoming;continue}
    if(path==='access/codes.json') {
      try {const merged=mergeCodes(current,incoming);if(digest(merged)!==currentHash)writes[path]=merged} catch(error) {conflicts.push(`${path}: ${error.message}`)}
      continue
    }
    const samePaper=current.name===incoming.name && current.examType===incoming.examType && digest(current.questions)===digest(incoming.questions)
    if(!samePaper) {conflicts.push(path);continue}
    const rank={prepared:0,in_progress:1,submitted:2}
    if(samePaper && rank[current.status]>rank[incoming.status]) continue
    if(samePaper && current.grading?.status==='completed' && incoming.grading?.status!=='completed') continue
    if(samePaper && current.cloudSync?.status==='synced' && incoming.cloudSync?.status!=='synced') continue
    if(currentHash===base[path]) {writes[path]=incoming;continue}
    if(samePaper && incoming.status==='prepared' && current.status!=='prepared') continue
    if(samePaper && current.status==='prepared') {writes[path]=incoming;continue}
    conflicts.push(path)
  }
  return {writes,conflicts}
}

export function importRuntime({root=appRoot,env=process.env}={}) {
  const paths=locations(root,env)
  if(!existsSync(paths.bundle)) return {status:'no-snapshot',changed:0}
  const payload=validate(decryptSnapshot(readJson(paths.bundle),keyAt(paths.key)))
  const state=existsSync(paths.state)?readJson(paths.state):{hashes:{}}
  if(state.snapshotId===payload.id) return {status:'already-imported',changed:0}
  ensureStopped(paths)
  const plan=planRuntimeImport(localFiles(paths),payload.files,state.hashes)
  if(plan.conflicts.length) throw new Error(`同步存在冲突，未覆盖任何文件。请保留两端数据后处理。 / Sync conflicts; no files were overwritten:\n${plan.conflicts.join('\n')}`)
  const backup=join(paths.runtime,'sync-backups',new Date().toISOString().replace(/[:.]/g,'-')+'-'+payload.id)
  for(const path of Object.keys(plan.writes)) {
    const file=filePath(paths,path)
    if(existsSync(file)) atomic(join(backup,path),readFileSync(file,'utf8'))
  }
  for(const [path,value] of Object.entries(plan.writes)) atomic(filePath(paths,path),value)
  saveState(paths,payload)
  return {status:'imported',snapshotId:payload.id,changed:Object.keys(plan.writes).length}
}

export function autoImportRuntime(options={}) {
  const env=options.env || process.env
  if(env.EXAM_RUNTIME_AUTO_SYNC==='false' || ((env.EXAM_DATA_DIR || env.EXAM_ACCESS_FILE) && env.EXAM_RUNTIME_AUTO_SYNC!=='true')) return {status:'disabled',changed:0}
  const result=importRuntime(options)
  if(result.status==='imported') console.log(`已导入加密考试数据 / Imported encrypted exam data: ${result.changed} files`)
  return result
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    if(existsSync(join(appRoot,'.env.local'))) process.loadEnvFile(join(appRoot,'.env.local'))
    const command=process.argv[2]
    const result=command==='export'?exportRuntime():command==='import'?importRuntime():command==='status'?(()=>{
      const paths=locations(),payload=validate(decryptSnapshot(readJson(paths.bundle),keyAt(paths.key)))
      return {snapshotId:payload.id,createdAt:payload.createdAt,codes:payload.files['access/codes.json']?.codes.length || 0,attempts:Object.keys(payload.files).filter(k=>k.startsWith('attempts/')).length}
    })():null
    if(!result)throw new Error('Usage: node scripts/sync-runtime.mjs export|import|status')
    console.log(JSON.stringify(result,null,2))
  } catch(error) {console.error(error.message);process.exitCode=1}
}
