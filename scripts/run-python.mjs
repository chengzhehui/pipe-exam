import { spawn,spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { appRoot,supervise } from './runtime.mjs'

export function pythonCandidates(platform=process.platform,env=process.env) {
  if (env.PYTHON)return [{command:env.PYTHON,args:[]}]
  return (platform==='win32'?['python','python3','py']:['python3','python']).map(command=>({command,args:command==='py'?['-3']:[]}))
}
export function findPython({platform=process.platform,env=process.env,probe=spawnSync}={}) {
  for(const candidate of pythonCandidates(platform,env)) {
    const result=probe(candidate.command,[...candidate.args,'-c','import sys; sys.exit(0 if sys.version_info.major == 3 else 1)'],{env,windowsHide:true,stdio:'ignore',timeout:5000})
    if(!result.error && result.status===0)return candidate
  }
  throw new Error('素材重建需要Python 3；可通过PYTHON指定解释器路径。 / Asset preparation needs Python 3; set PYTHON to its executable path.')
}
if (process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) {
  try {
    const env={...process.env,PYTHONIOENCODING:'utf-8',PYTHONUTF8:'1'},python=findPython({env})
    const args=process.argv.slice(2)
    if(!args.length)throw new Error('Missing Python script')
    supervise([spawn(python.command,[...python.args,...args],{cwd:appRoot,env,stdio:'inherit',windowsHide:true})])
  }catch(error){console.error(error.message);process.exitCode=1}
}
