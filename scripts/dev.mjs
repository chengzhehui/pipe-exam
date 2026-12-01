import { join } from 'node:path'
import { apiNodeArgs,appRoot,assertNode,lanUrls,launchNode,supervise } from './runtime.mjs'
import { devHost,devPorts } from './dev-settings.mjs'

assertNode()
const ports=devPorts()
console.log(`本机 / Local: http://localhost:${ports.web}/`)
console.log(`管工 / Pipefitter: http://localhost:${ports.web}/pipe-exam`)
console.log(`铆工 / Structural & platework: http://localhost:${ports.web}/rivet-exam`)
for(const url of lanUrls(undefined,ports.web))console.log(`局域网 / LAN: ${url}`)
console.log('启动服务无需Python / Python is not required to run the server.')
supervise([
  launchNode(apiNodeArgs(),{...process.env,PORT:String(ports.api),EXAM_PDF_WEB_PORT:String(ports.web)}),
  launchNode([join(appRoot,'node_modules/vite/bin/vite.js'),'--host',devHost,'--port',String(ports.web),'--strictPort']),
])
