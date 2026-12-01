import { existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,rmdirSync,statSync,unlinkSync,writeFileSync } from 'node:fs'
import { dirname,isAbsolute,join,relative,resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appRoot } from './runtime.mjs'

const activeBanks=['scenario-questions.json','support-atlas.json','iso-material-atlas.json','plan-layout-atlas.json','pid-atlas.json','hatched-iso-atlas.json','model-screenshot-atlas.json','rivet-exam-assets.json']
const obsolete=[
  'data/advanced-theory.json','data/drawing-questions.json','data/iso-source-audit.json','data/practical-questions.json',
  'data/管工考试理论题基础库_氚云全量.xlsx',
  'tools/build_advanced_bank.py','tools/build_question_bank.py','tools/build_real_iso_bank.py','tools/create_drawing_questions.py',
  'tools/expand_drawing_questions.py','tools/fetch_h3_question_bank.py','tools/prepare_practical_models.py',
  'server/h3.mjs',
]
function inside(root,path) {
  const part=relative(root,path)
  if(!part || part==='..' || part.startsWith(`..${process.platform==='win32'?'\\':'/'}`) || isAbsolute(part))throw new Error(`Cleanup path outside project: ${path}`)
  return path
}
function filesIn(directory) {
  if(!existsSync(directory))return []
  return readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
    if(entry.isSymbolicLink())throw new Error(`Cleanup refuses symbolic links: ${join(directory,entry.name)}`)
    return entry.isDirectory()?filesIn(join(directory,entry.name)):entry.isFile()?[join(directory,entry.name)]:[]
  })
}
function collectUrls(value,root,refs) {
  if(typeof value==='string' && value.startsWith('/') && !value.startsWith('//')) {
    const path=resolve(root,'public',decodeURIComponent(value.split(/[?#]/)[0]).slice(1))
    inside(join(root,'public'),path);refs.add(path)
  } else if(Array.isArray(value))for(const child of value)collectUrls(child,root,refs)
  else if(value && typeof value==='object')for(const child of Object.values(value))collectUrls(child,root,refs)
}
export function planCleanup(root=appRoot,{voidHistory=false}={}) {
  root=resolve(root)
  const refs=new Set()
  for(const bank of activeBanks)collectUrls(JSON.parse(readFileSync(join(root,'data',bank),'utf8')),root,refs)
  for(const path of refs)if(!existsSync(path))throw new Error(`Current material is missing: ${path}`)
  const runtimeFiles=filesIn(join(root,'data/runtime'))
  if(!voidHistory)for(const path of runtimeFiles.filter(path=>path.endsWith('.json'))) {
    let data
    try{data=JSON.parse(readFileSync(path,'utf8'))}catch{continue}
    if(Array.isArray(data.questions))collectUrls(data.questions,root,refs)
  }
  const removed=filesIn(join(root,'public')).filter(path=>!refs.has(path)).map(path=>({path,kind:'unused-asset'}))
  for(const path of obsolete.map(file=>join(root,file)))if(existsSync(path))removed.push({path,kind:'retired-bank-or-tool'})
  // The user explicitly voided all previous exams. Keep access codes/config.
  for(const path of voidHistory?runtimeFiles:[]) {
    const rel=relative(join(root,'data/runtime'),path).replaceAll('\\','/')
    if(rel.startsWith('access/'))continue
    let remove=rel.startsWith('attempts/') || rel.startsWith('test-') || /^question-bank[^/]*\.json$/.test(rel)
    if(!remove && path.endsWith('.json')) {
      try{const data=JSON.parse(readFileSync(path,'utf8'));remove=Array.isArray(data.questions)}catch{/* Keep unrecognized runtime data. */}
    }
    if(remove)removed.push({path,kind:'voided-exam-or-test'})
  }
  const unique=[...new Map(removed.map(item=>[item.path,item])).values()]
  for(const item of unique){inside(root,item.path);if(!lstatSync(item.path).isFile())throw new Error('Cleanup only deletes regular files')}
  return {root,keptAssets:refs.size,files:unique.map(item=>({...item,bytes:statSync(item.path).size})),bytes:unique.reduce((sum,item)=>sum+statSync(item.path).size,0)}
}
export function applyCleanup(root=appRoot,options={}) {
  // Recompute references immediately before deletion; do not apply a stale plan.
  const plan=planCleanup(root,options)
  for(const file of plan.files)unlinkSync(inside(plan.root,file.path))
  const directories=new Set(plan.files.map(file=>dirname(file.path)))
  for(const directory of [...directories].sort((a,b)=>b.length-a.length)) {
    let path=directory
    while(path!==plan.root && existsSync(path) && readdirSync(path).length===0) {
      inside(plan.root,path);rmdirSync(path);path=dirname(path)
    }
  }
  const report={keptAssets:plan.keptAssets,removedFiles:plan.files.length,removedBytes:plan.bytes,
    files:plan.files.map(file=>({path:relative(plan.root,file.path).replaceAll('\\','/'),kind:file.kind,bytes:file.bytes}))}
  const reportPath=join(plan.root,'data/asset-cleanup-report.json')
  mkdirSync(dirname(reportPath),{recursive:true});writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n')
  return report
}
if(process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) {
  const apply=process.argv.includes('--apply'),options={voidHistory:process.argv.includes('--void-history')},result=apply?applyCleanup(appRoot,options):planCleanup(appRoot,options)
  console.log(JSON.stringify(apply?result:{keptAssets:result.keptAssets,removableFiles:result.files.length,removableBytes:result.bytes,files:result.files.map(f=>relative(result.root,f.path).replaceAll('\\','/'))},null,2))
}
