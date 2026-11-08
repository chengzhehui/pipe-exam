import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAnswerAutosave } from '../src/answerAutosave.js'

test('autosave serializes writes, drops stale acknowledgements, and flushes edits across questions',async()=>{
 const calls=[],acks=[];let release
 const first=new Promise(done=>{release=done})
 const queue=createAnswerAutosave({delay:60000,save:async(id,answer)=>{calls.push([id,answer]);if(calls.length===1)await first;return answer},onSaved:(id,answer)=>acks.push([id,answer]),onError:()=>assert.fail('unexpected save failure')})
 try{
  queue.enqueue('A',{response:'old'})
  const writing=queue.flush()
  queue.enqueue('A',{response:'new'})
  queue.enqueue('B',{height:'124'})
  const submitting=queue.flush()
  release()
  await Promise.all([writing,submitting])
  assert.deepEqual(calls,[['A',{response:'old'}],['A',{response:'new'}],['B',{height:'124'}]])
  assert.deepEqual(acks,[['A',{response:'new'}],['B',{height:'124'}]])
  queue.enqueue('B',{height:''});await queue.flush()
  assert.deepEqual(acks.at(-1),['B',{height:''}])
 }finally{queue.dispose()}
})

test('autosave reports network failure without retrying forever and accepts subsequent edits',async()=>{
 let offline=true,calls=0;const failed=[],saved=[]
 const queue=createAnswerAutosave({delay:60000,save:async(id,answer)=>{calls++;if(offline)throw new Error('offline');return answer},onSaved:(id,a)=>saved.push([id,a]),onError:id=>failed.push(id)})
 try{
  queue.enqueue('A',{response:'retained in local draft'});queue.enqueue('B',{height:300})
  await queue.flush();assert.equal(calls,1);assert.deepEqual(failed,['A','B'])
  offline=false;queue.enqueue('A',{response:'new edit'});await queue.flush()
  assert.deepEqual(saved,[['A',{response:'new edit'}]])
 }finally{queue.dispose()}
})
