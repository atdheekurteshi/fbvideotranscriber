import {test} from 'node:test';import assert from 'node:assert/strict';
import {createTranscriptionAttempts,readTranscriptionAttempt} from '../.test-build/transcriptionAttempt.mjs';
import {readTranscriptionResponse} from '../.test-build/src/lib/transcriptionResponse.mjs';
import {createHistoryStore,HISTORY_KEY} from '../.test-build/transcriptHistory.mjs';
const result=()=>new Response(JSON.stringify({success:true,title:'Fixture',transcription:'Confirmed text'}),{headers:{'content-type':'application/json'}});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
const deps={request:async()=>result(),read:readTranscriptionResponse};
test('current successful attempt can persist and reopen one validated transcript',async()=>{const a=createTranscriptionAttempts(),op=a.begin();const out=await readTranscriptionAttempt(op,deps);op.check();const data=new Map(),store=createHistoryStore({getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)});store.load();store.save([{id:'one',title:out.title,url:'fixture',transcription:out.transcription,timestamp:'fixture'}]);assert.equal(JSON.parse(data.get(HISTORY_KEY))[0].transcription,'Confirmed text');assert.equal(op.finish(),true);});
test('pending owner rejects duplicate URL/file work; explicit finish releases it',()=>{const a=createTranscriptionAttempts(),op=a.begin();assert.throws(()=>a.begin(),/pending/);assert.equal(op.finish(),true);assert.equal(a.begin().current(),true);});
test('cancel during file preparation stops request before bytes are sent and keeps captured file',async()=>{const a=createTranscriptionAttempts(),op=a.begin(),wait=deferred(),file={name:'fixture.wav'};let calls=0;const p=readTranscriptionAttempt(op,{prepare:()=>wait.promise,request:async()=>{calls++;return result();},read:readTranscriptionResponse});a.cancel();wait.resolve(file);await assert.rejects(p,/no longer current/);assert.equal(calls,0);assert.equal(file.name,'fixture.wav');});
test('cancel aborts transport; ignored abort and late response cannot parse or publish',async()=>{const a=createTranscriptionAttempts(),op=a.begin(),wait=deferred();let reads=0,visible='Previous';const p=readTranscriptionAttempt(op,{request:()=>wait.promise,read:async r=>{reads++;return readTranscriptionResponse(r);}}).then(out=>{op.check();visible=out.transcription;});a.cancel();assert.equal(op.signal.aborted,true);wait.resolve(result());await assert.rejects(p,/no longer current/);assert.equal(reads,0);assert.equal(visible,'Previous');});
test('cancel while response JSON is pending rejects late decoded output',async()=>{const a=createTranscriptionAttempts(),op=a.begin(),wait=deferred(),entered=deferred();let visible='Previous';const p=readTranscriptionAttempt(op,{request:async()=>result(),read:async()=>{entered.resolve();return wait.promise;}}).then(out=>{op.check();visible=out.transcription;});await entered.promise;a.cancel();wait.resolve({transcription:'Late'});await assert.rejects(p,/no longer current/);assert.equal(visible,'Previous');});
test('old finalizer after cancel/unmount cannot unlock a replacement request',()=>{const a=createTranscriptionAttempts(),old=a.begin();a.cancel();const fresh=a.begin();assert.equal(old.finish(),false);assert.equal(fresh.current(),true);assert.throws(()=>a.begin(),/pending/);assert.equal(fresh.finish(),true);});
test('unavailable response leaves old result/input and explicit retry is the only new request',async()=>{const a=createTranscriptionAttempts(),input='https://example.test/media';let visible='Previous',calls=0;const op=a.begin();await assert.rejects(readTranscriptionAttempt(op,{request:async()=>{calls++;return new Response('',{status:503});},read:readTranscriptionResponse}),/unavailable/);op.finish();assert.equal(calls,1);assert.equal(visible,'Previous');assert.equal(input,'https://example.test/media');const retry=a.begin();visible=(await readTranscriptionAttempt(retry,{...deps,request:async()=>{calls++;return result();}})).transcription;assert.equal(calls,2);assert.equal(visible,'Confirmed text');retry.finish();});
test('cancelled owner rejects before starting any preparation/network work',async()=>{const a=createTranscriptionAttempts(),op=a.begin();a.cancel();let calls=0;await assert.rejects(readTranscriptionAttempt(op,{...deps,prepare:async()=>{calls++;}}));assert.equal(calls,0);});

test('captured cancellation only owns its request; current default cleanup still aborts',()=>{const a=createTranscriptionAttempts();assert.equal(a.cancel(null),false);const first=a.begin(),old=a.current();assert.equal(a.cancel(old),true);assert.equal(first.signal.aborted,true);const second=a.begin();assert.notEqual(a.current(),old);assert.equal(a.cancel(old),false);assert.equal(second.signal.aborted,false);assert.equal(a.cancel(),true);assert.equal(second.signal.aborted,true);});

test('stalled local file read times out before upload and retry alone can submit the selected file', {timeout:1000}, async () => {
 const attempts = createTranscriptionAttempts();
 const selected = {filename:'fixture.wav',fileBytes:'synthetic'};
 const stalled = deferred();
 const uploaded = [];
 const request = async (_signal,payload) => { uploaded.push(payload); return result(); };
 const first = attempts.begin();
 await assert.rejects(readTranscriptionAttempt(first, {
  prepare: () => stalled.promise,
  prepareTimeoutMs: 20,
  request,
  read: readTranscriptionResponse,
 }), /selected file took too long to read/);
 assert.equal(first.finish(),true);
 assert.deepEqual(uploaded,[]);

 const retry = attempts.begin();
 const opened = await readTranscriptionAttempt(retry, {
  prepare: async () => selected,
  request,
  read: readTranscriptionResponse,
 });
 stalled.resolve({filename:'late.wav'});
 await new Promise(setImmediate);
 assert.equal(opened.transcription,'Confirmed text');
 assert.deepEqual(uploaded,[selected]);
 assert.equal(retry.finish(),true);
});

test('cancel during a stalled local read settles before that read returns and never uploads', {timeout:1000}, async () => {
 const attempts = createTranscriptionAttempts();
 const active = attempts.begin(), stalled = deferred();
 const pending = readTranscriptionAttempt(active, {
  prepare: () => stalled.promise,
  request: () => assert.fail('cancelled file must never upload'),
  read: readTranscriptionResponse,
 });
 attempts.cancel();
 await assert.rejects(pending,/no longer current/);
 const next = attempts.begin();
 stalled.resolve({filename:'late.wav'});
 await new Promise(setImmediate);
 assert.equal(next.current(),true);
 assert.equal(next.finish(),true);
});


for(const stalledStage of ['headers','body'])test(`transcription response deadline covers stalled ${stalledStage} and enables explicit retry`,{timeout:1000},async t=>{
 const keepAlive=setInterval(()=>{},100);
 t.after(()=>clearInterval(keepAlive));
 const attempts=createTranscriptionAttempts();
 const stalled=deferred(),entered=deferred();
 let requestSignal,oldReads=0,requests=0,visible='Previous transcript';
 let cancelledBodies=0;
 const attempt=attempts.begin();
 const pending=readTranscriptionAttempt(attempt,{
  requestTimeoutMs:20,
  request:signal=>{
   requests++;
   requestSignal=signal;
   if(stalledStage==='headers'){entered.resolve();return stalled.promise;}
   return Promise.resolve(result());
  },
  read:()=>{
   oldReads++;
   entered.resolve();
   return stalled.promise;
  },
 }).then(out=>{visible=out.transcription;});
 const outcome=assert.rejects(pending,/Transcription took too long/);
 await entered.promise;
 await outcome;
 assert.equal(requestSignal.aborted,true);
 assert.equal(attempt.finish(),true);
 assert.equal(requests,1);
 assert.equal(visible,'Previous transcript');

 const retry=attempts.begin();
 const fresh=await readTranscriptionAttempt(retry,{...deps,request:async()=>{requests++;return result();}});
 if(stalledStage==='headers'){
  stalled.resolve(new Response(new ReadableStream({cancel(){cancelledBodies++;}})));
 }else stalled.resolve({transcription:'Late body'});
 await new Promise(setImmediate);
 assert.equal(oldReads,stalledStage==='headers'?0:1);
 assert.equal(cancelledBodies,stalledStage==='headers'?1:0);
 assert.equal(visible,'Previous transcript');
 assert.equal(fresh.transcription,'Confirmed text');
 assert.equal(requests,2);
 assert.equal(retry.finish(),true);
});

test('cancellation releases a stalled network response before the transport acknowledges abort',{timeout:1000},async t=>{
 const keepAlive=setInterval(()=>{},100);
 t.after(()=>clearInterval(keepAlive));
 const attempts=createTranscriptionAttempts();
 const stalled=deferred(),started=deferred();
 const attempt=attempts.begin();
 let received;
 const pending=readTranscriptionAttempt(attempt,{
  request:signal=>{received=signal;started.resolve();return stalled.promise;},
  read:()=>assert.fail('Cancelled response must not be parsed'),
 });
 const rejected=assert.rejects(pending,/no longer current/);
 await started.promise;
 assert.equal(attempts.cancel(),true);
 await rejected;
 assert.equal(received.aborted,true);
 const retry=attempts.begin();
 stalled.resolve(result());
 assert.equal(attempt.finish(),false);
 assert.equal(retry.finish(),true);
});
