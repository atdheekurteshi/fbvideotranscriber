import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import http from 'node:http';
import express from 'express';
import {uploadCapacity,uploadBudgetBytes,holdUpload} from '../.test-build/capacity/server/uploadCapacity.mjs';
import {staticSite} from '../.test-build/capacity/server/staticSite.mjs';
import {readTranscriptionResponse} from '../.test-build/capacity/src/lib/transcriptionResponse.mjs';
import {MAX_MEDIA_BASE64,SERVER_BUSY,mediaIntakeError} from '../.test-build/capacity/src/lib/mediaIntake.mjs';
async function serve(app,run){const s=app.listen(0,'127.0.0.1');await once(s,'listening');try{await run(`http://127.0.0.1:${s.address().port}`,s.address().port);}finally{s.closeAllConnections();await new Promise(r=>s.close(r));}}
const tick=()=>new Promise(r=>setTimeout(r,30));
test('the largest accepted file fits in a 32 MiB request',()=>assert.ok(MAX_MEDIA_BASE64+4096<32*1024*1024));
test('budget reads a positive whole number and always fits one full upload',()=>{
 for(const v of [undefined,'','0','-5','x','1.5'])assert.equal(uploadBudgetBytes({UPLOAD_MEMORY_BUDGET_MB:v}),150_000_000);
 assert.equal(uploadBudgetBytes({UPLOAD_MEMORY_BUDGET_MB:'300'}),300_000_000);assert.ok(uploadBudgetBytes({UPLOAD_MEMORY_BUDGET_MB:'1'})>=MAX_MEDIA_BASE64+4096);
});
test('uploads beyond the budget get a busy answer, and room returns when work ends',async()=>{
 const app=express();const waiting=[];app.use('/up',uploadCapacity(250));app.post('/up',(_q,r)=>{waiting.push(r);});
 await serve(app,async url=>{
  const send=()=>fetch(url+'/up',{method:'POST',body:'x'.repeat(100)});
  const first=send(),second=send();while(waiting.length<2)await tick();
  const busy=await send();assert.equal(busy.status,429);assert.equal(busy.headers.get('retry-after'),'30');assert.equal((await busy.json()).code,'SERVER_BUSY');
  waiting[0].json({});await first;await tick();const third=send();while(waiting.length<3)await tick();
  waiting[1].json({});waiting[2].json({});assert.equal((await second).status,200);assert.equal((await third).status,200);
 });
});
test('a disconnected browser keeps its room until the provider call ends, including a failure',async()=>{
 const app=express();let fail;app.use('/up',uploadCapacity(150));app.post('/up',async(_q,r)=>{try{await holdUpload(r,()=>new Promise((_,no)=>{fail=no;}));}catch{}r.end();});
 await serve(app,async(url,port)=>{
  const q=http.request({port,host:'127.0.0.1',path:'/up',method:'POST'});q.on('error',()=>{});q.setHeader('content-length',100);q.end('x'.repeat(100));while(!fail)await tick();
  q.destroy();await tick();const body='x'.repeat(100);assert.equal((await fetch(url+'/up',{method:'POST',body})).status,429);
  const old=fail;old(Error('stub'));await tick();const next=fetch(url+'/up',{method:'POST',body});while(fail===old)await tick();fail(Error('stub'));assert.equal((await next).status,200);
 });
});
test('the browser shows the busy message, but not for the daily limit',async()=>{
 const read=(body,status=429)=>readTranscriptionResponse(new Response(body,{status}));
 for(const body of [JSON.stringify({code:'SERVER_BUSY'}),'Rate exceeded.'])await assert.rejects(read(body),e=>mediaIntakeError(e)===SERVER_BUSY);
 await assert.rejects(read(JSON.stringify({code:'USAGE_LIMIT'})),e=>e.message!==SERVER_BUSY);
});
test('assets are compressed and cached; the page itself is always rechecked',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'site-'));mkdirSync(path.join(dir,'assets'));const js='console.log(1);'.repeat(100);
 writeFileSync(path.join(dir,'index.html'),'<p>hi</p>');writeFileSync(path.join(dir,'assets','a-1.js'),js);writeFileSync(path.join(dir,'assets','a-1.js.gz'),gzipSync(js));
 const app=express();app.use(...staticSite(dir));
 try{await serve(app,async url=>{
  const zipped=await fetch(url+'/assets/a-1.js?v=1',{headers:{'accept-encoding':'gzip'}});assert.equal(zipped.headers.get('content-encoding'),'gzip');assert.match(zipped.headers.get('content-type'),/javascript/);assert.match(zipped.headers.get('cache-control'),/immutable/);assert.equal(zipped.headers.get('vary'),'Accept-Encoding');assert.equal(await zipped.text(),js);
  const plain=await fetch(url+'/assets/a-1.js',{headers:{'accept-encoding':'identity'}});assert.equal(plain.headers.get('content-encoding'),null);assert.equal(await plain.text(),js);
  const page=await fetch(url+'/');assert.doesNotMatch(page.headers.get('cache-control'),/immutable/);
 });}finally{rmSync(dir,{recursive:true});}
});
