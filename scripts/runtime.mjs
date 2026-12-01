import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const appRoot=fileURLToPath(new URL('..',import.meta.url))

export function supportedNode(version=process.versions.node) {
  const [major,minor]=version.split('.').map(Number)
  return major===20 && minor>=19 || major===22 && minor>=12 || major>=23
}
export function assertNode() {
  if (!supportedNode()) throw new Error('需要 Node.js 20.19+ 或 22.12+ / Requires Node.js ^20.19.0 or >=22.12.0')
}
export function apiNodeArgs({root=appRoot,env=process.env}={}) {
  const args=[]
  if((env.HTTP_PROXY || env.HTTPS_PROXY) && process.allowedNodeEnvironmentFlags.has('--use-env-proxy'))args.push('--use-env-proxy')
  const envFile=join(root,'.env.local')
  if (existsSync(envFile))args.push(`--env-file=${envFile}`)
  return [...args,join(root,'server/index.mjs')]
}
export function lanUrls(interfaces=networkInterfaces(),port=8117) {
  const addresses=Object.values(interfaces).flat().filter(i=>i && !i.internal && (i.family==='IPv4' || i.family===4)).map(i=>i.address)
  return [...new Set(addresses)].map(address=>`http://${address}:${port}/`)
}
export function launchNode(args,env=process.env) {
  return spawn(process.execPath,args,{cwd:appRoot,env,stdio:'inherit',windowsHide:true})
}
export function supervise(children) {
  let stopping=false
  function stop(code=0) {
    if (stopping)return
    stopping=true;process.exitCode=code
    for(const child of children)if(child.exitCode===null && !child.signalCode)child.kill('SIGTERM')
    const timer=setTimeout(()=>{
      for(const child of children)if(child.exitCode===null && !child.signalCode)child.kill('SIGKILL')
    },3000)
    timer.unref()
  }
  process.once('SIGINT',()=>stop())
  process.once('SIGTERM',()=>stop())
  for(const child of children) {
    child.once('error',error=>{console.error('启动失败 / Startup failed:',error.message);stop(1)})
    child.once('exit',(code,signal)=>{if(!stopping)stop(code ?? (signal?1:0))})
  }
}
