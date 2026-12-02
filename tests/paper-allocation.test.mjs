import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseRoster, rosterCsv } from '../src/roster.js'
import { drawingSheets, appendDrawingSheets } from '../server/paper-pdf.mjs'
import { PDFDocument } from 'pdf-lib'

test('roster paste and CSV preserve full names and neutralize spreadsheet formulas', () => {
  assert.deepEqual(parseRoster('\uFEFF姓名\r\n张三\t1001\r\n李四\r\nJohn Smith\n'), ['张三','李四','John Smith'])
  assert.deepEqual(parseRoster('Name\n"Smith, John",001\n"O""Brien",002'), ['Smith, John','O"Brien'])
  const csv=rosterCsv([{candidateName:'=SUM(1,2)',examType:'pipe',code:'A234B',batchName:'"一班"',preparedAttemptId:'id'}])
  assert.ok(csv.startsWith('\uFEFF'));assert.match(csv, /"'=SUM\(1,2\)"/);assert.match(csv,/""一班""/)
  assert.deepEqual(parseRoster(rosterCsv([{candidateName:'张三',examType:'pipe',code:'ABC23'}])),['张三'])
})

test('PDF annexes include only assigned original drawing pages and preserve their dimensions', async () => {
  const paper={questions:[{asset:{views:[{pdfUrl:'/iso-material-atlas/isometric-materials-10-pages.pdf#page=3'}]}},{asset:{views:[]}}]}
  const sheets=drawingSheets(paper)
  assert.equal(sheets.length,1);assert.equal(sheets[0].page,3);assert.equal(sheets[0].questionNumber,1)
  const original=await PDFDocument.load(readFileSync(sheets[0].path)),merged=await PDFDocument.create()
  await appendDrawingSheets(merged,paper,'ABC23')
  assert.equal(merged.getPageCount(),1)
  assert.deepEqual(merged.getPage(0).getSize(),original.getPage(2).getSize())
  for(const url of ['https://invalid.example/a.pdf','/..%2f..%2foutside.pdf','/iso-material-atlas/isometric-materials-10-pages.pdf#page=0']) assert.throws(()=>drawingSheets({questions:[{asset:{views:[{pdfUrl:url}]}}]}))
})

test('assigned codes bind frozen papers, remain dormant until entry, and survive restart without reuse', {timeout:20000}, async () => {
  const dir=mkdtempSync(join(tmpdir(),'paper-allocation-')),root=resolve(import.meta.dirname,'..')
  const probe=createServer();await new Promise(done=>probe.listen(0,'127.0.0.1',done));const port=probe.address().port;await new Promise(done=>probe.close(done))
  const base=`http://127.0.0.1:${port}`;let child,cookie
  async function api(path, method='GET', payload, auth=false) {
    const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(auth?{Cookie:cookie}: {})},...(payload===undefined?{}:{body:JSON.stringify(payload)})})
    return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]}
  }
  async function start() {
    child=spawn(process.execPath,['server/index.mjs'],{cwd:root,stdio:'ignore',env:{...process.env,PORT:String(port),EXAM_DATA_DIR:join(dir,'attempts'),EXAM_ACCESS_FILE:join(dir,'codes.json'),EXAM_ADMIN_PASSWORD:'paper-test',EXAM_AUTO_GRADE:'false'}})
    for(let i=0;i<100;i++){try{if((await api('/api/health')).status===200)return}catch{}await new Promise(done=>setTimeout(done,40))}
    throw new Error('Server did not start')
  }
  async function stop(){if(child?.exitCode===null){const ended=new Promise(done=>child.once('exit',done));child.kill();await ended}}
  async function login(){const response=await api('/api/admin/login','POST',{password:'paper-test'});assert.equal(response.status,200);cookie=response.cookie}
  const file=id=>join(dir,'attempts',id+'.json'),stored=id=>JSON.parse(readFileSync(file(id),'utf8'))
  try {
    await start()
    assert.equal((await api('/api/admin/papers','POST',{names:['A'],examType:'pipe'})).status,401)
    assert.equal((await api('/api/admin/papers/export','POST',{codes:['ABCDE']})).status,401)
    await login()
    for(const payload of [{names:['A','a'],examType:'pipe'},{names:[''],examType:'pipe'},{names:['A'],examType:'other'},{names:Array(101).fill('A'),examType:'pipe'}]) assert.equal((await api('/api/admin/papers','POST',payload,true)).status,400)
    const assigned=await api('/api/admin/papers','POST',{names:['张三','John Smith'],examType:'pipe',batchName:'第一批'},true)
    assert.equal(assigned.status,201)
    const [first,second]=assigned.data.codes
    const rivet=(await api('/api/admin/papers','POST',{names:['铆工甲'],examType:'rivet',batchName:'铆工批次'},true)).data.codes[0]
    assert.equal(new Set([first.code,second.code,rivet.code]).size,3)
    for(const row of [first,second,rivet]) {
      assert.equal(row.usedAt,null);assert.ok(row.preparedAttemptId)
      assert.equal(stored(row.preparedAttemptId).status,'prepared')
      assert.equal(stored(row.preparedAttemptId).timing,undefined)
      assert.equal((await api(`/api/attempts/${row.preparedAttemptId}`)).status,404)
      assert.equal((await api(`/api/attempts/${row.preparedAttemptId}/submit`,'POST',{})).status,404)
      assert.equal((await api(`/api/admin/papers/${row.preparedAttemptId}`)).status,401)
    }
    const snapshot=(await api(`/api/admin/papers/${first.preparedAttemptId}`,'GET',undefined,true)).data
    assert.equal(snapshot.paper.questions.length,16)
    assert.ok(snapshot.paper.questions.every(q=>!q.assessmentReference && !q.answer))
    assert.equal(snapshot.paper.answers,undefined)
    const dormant=stored(first.preparedAttemptId);dormant.createdAt='2020-01-01T00:00:00Z';writeFileSync(file(dormant.id),JSON.stringify(dormant))
    await new Promise(done=>setTimeout(done,1150))
    assert.equal(stored(dormant.id).status,'prepared')
    assert.equal((await api('/api/attempts','POST',{name:'拿错验证码',code:first.code,examType:'pipe'})).status,403)
    assert.equal((await api('/api/attempts','POST',{name:'张三',code:first.code,examType:'rivet'})).status,403)
    assert.equal(stored(dormant.id).status,'prepared')
    await stop();await start();await login()
    assert.deepEqual((await api(`/api/admin/papers/${first.preparedAttemptId}`,'GET',undefined,true)).data.paper.questions,snapshot.paper.questions)
    const beforeStart=Date.now()
    const entered=await api('/api/attempts','POST',{name:'张三',code:first.code.toLowerCase(),examType:'pipe'})
    assert.equal(entered.status,201);assert.equal(entered.data.id,first.preparedAttemptId)
    assert.deepEqual(entered.data.questions,snapshot.paper.questions)
    assert.ok(entered.data.timing.deadline>=beforeStart+119900)
    assert.ok(entered.data.timing.deadline<=Date.now()+120100)
    assert.equal((await api('/api/attempts','POST',{name:'张三',code:first.code,examType:'pipe'})).status,403)
    const concurrent=await Promise.all([1,2].map(()=>api('/api/attempts','POST',{name:'  john   smith  ',code:second.code,examType:'pipe'})))
    assert.deepEqual(concurrent.map(value=>value.status).sort(),[201,403])
    assert.equal(concurrent.find(value=>value.status===201).data.name,'John Smith')
    const rivetPaper=(await api(`/api/admin/papers/${rivet.preparedAttemptId}`,'GET',undefined,true)).data.paper
    const rivetEntry=(await api('/api/attempts','POST',{name:'铆工甲',code:rivet.code,examType:'rivet'})).data
    assert.deepEqual(rivetEntry.questions,rivetPaper.questions);assert.equal(rivetEntry.questions.length,13)
    const listed=(await api('/api/admin/codes','GET',undefined,true)).data.codes
    assert.ok(listed.every(row=>row.usedAt && row.attemptId===row.preparedAttemptId))
    const afterPrint=(await api(`/api/admin/papers/${first.preparedAttemptId}`,'GET',undefined,true)).data.paper
    assert.deepEqual(afterPrint.questions,snapshot.paper.questions)
    assert.equal(afterPrint.answers,undefined)
  } finally { await stop() }
})
