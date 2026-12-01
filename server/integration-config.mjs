import { readFileSync,existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { referenceReleaseStatus } from './assessment-reference.mjs'
const root=fileURLToPath(new URL('..',import.meta.url))

export function deepseekConfig(env=process.env){
  let key=env.DEEPSEEK_API_KEY || ''
  const file=resolve(root,env.DEEPSEEK_KEY_FILE || 'docs/api.txt')
  if(!key && existsSync(file))key=readFileSync(file,'utf8').match(/sk-[A-Za-z0-9_-]+/)?.[0] || ''
  return {enabled:env.EXAM_AUTO_GRADE==='true' || (env.EXAM_AUTO_GRADE!=='false' && !env.NODE_TEST_CONTEXT && Boolean(key)),key,baseUrl:env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',model:env.DEEPSEEK_MODEL || 'deepseek-flash',timeoutMs:Number(env.DEEPSEEK_TIMEOUT_MS || 90000)}
}
export function h3Config(env=process.env){
  const path=resolve(root,env.H3_RESULT_MAPPING_FILE || 'data/h3-result-mapping.json')
  let mapping
  try{mapping=JSON.parse(readFileSync(path,'utf8'))}catch{return {ready:false,missing:['mapping_file']}}
  const missing=[]
  if(!mapping.enabled)missing.push('mapping_enabled')
  if(!mapping.schemaCode)missing.push('schemaCode')
  try{new Intl.DateTimeFormat('en-CA',{timeZone:mapping.timeZone || 'Asia/Shanghai'})}catch{missing.push('invalid_timezone')}
  for(const [key,value] of Object.entries(mapping.valueFormats || {}))if(!['main.needsReview','child.needsReview'].includes(key) || !['yes_no','boolean'].includes(value))missing.push('invalid_value_format')
  if(!env.H3_ENGINE_CODE || !env.H3_ENGINE_SECRET)missing.push('credentials')
  for(const key of ['examId','name','examType','score','total','questionCount','submittedAt','gradedAt','gradeStatus','model','referenceVersion'])if(!mapping.main?.[key])missing.push(`main.${key}`)
  if(!mapping.child?.control)missing.push('child.control')
  for(const key of ['number','questionId','module','question','reference','maxScore','answer','score','explanation','criteria','needsReview','reviewReason'])if(!mapping.child?.fields?.[key])missing.push(`child.${key}`)
  const scopes=[[...Object.values(mapping.main || {}),mapping.child?.control],Object.values(mapping.child?.fields || {})]
  if(scopes.some(scope=>{const codes=scope.filter(Boolean);return codes.some(code=>typeof code!=='string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(code)) || new Set(codes).size!==codes.length}))missing.push('invalid_or_duplicate_control_codes')
  return {ready:!missing.length,missing,mapping,url:env.H3_API_URL || 'https://www.h3yun.com/OpenApi/Invoke',engineCode:env.H3_ENGINE_CODE,engineSecret:env.H3_ENGINE_SECRET}
}
export function integrationStatus(){const d=deepseekConfig(),h=h3Config();return {autoGrading:d.enabled,deepseekConfigured:Boolean(d.key),model:d.model,h3Ready:h.ready,h3Missing:h.missing,reference:referenceReleaseStatus()}}
