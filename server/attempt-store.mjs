import { existsSync,mkdirSync,readFileSync,readdirSync,renameSync,writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

export const attemptDir=process.env.EXAM_DATA_DIR || join(process.cwd(),'data/runtime/attempts')
function fileFor(id){if(!/^[a-f0-9-]{36}$/.test(id))throw new Error('Invalid attempt ID');return join(attemptDir,`${id}.json`)}
export function readAttempt(id){const file=fileFor(id);return existsSync(file)?JSON.parse(readFileSync(file,'utf8')):null}
export function writeAttempt(attempt){mkdirSync(attemptDir,{recursive:true});const file=fileFor(attempt.id),temp=`${file}.${randomUUID()}.tmp`;writeFileSync(temp,JSON.stringify(attempt),{encoding:'utf8',mode:0o600});renameSync(temp,file)}
export function attemptIds(){return existsSync(attemptDir)?readdirSync(attemptDir).filter(n=>/^[a-f0-9-]{36}\.json$/.test(n)).map(n=>n.slice(0,-5)):[]}
export const attemptStore={read:readAttempt,write:writeAttempt,ids:attemptIds}
