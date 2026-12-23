import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {pdfFont,transcriptPdf,downloadText,PDF_FONT_MAX,PDF_TEXT_MAX,exportFailure} from '../.test-build/transcriptExport.mjs';
import {createExportAttempt} from '../.test-build/exportAttempt.mjs';
const bytes=readFileSync(new URL('../src/assets/DejaVuSans.ttf',import.meta.url));
test('bundled font valid stream roundtrips inside byte/time budget',async()=>assert.equal(await pdfFont('local',async()=>new Response(bytes)),bytes.toString('base64')));
test('font declared/actual overflow and invalid stream signature reject and cancel',async()=>{for(const mode of ['header','actual','signature']){let cancelled=false;const stream=new ReadableStream({start(c){c.enqueue(mode==='actual'?new Uint8Array(PDF_FONT_MAX+1):new Uint8Array(1001));if(mode==='signature')c.close();},cancel(){cancelled=true;}});const response=new Response(stream,{headers:mode==='header'?{'Content-Length':String(PDF_FONT_MAX+1)}:{}});await assert.rejects(pdfFont('local',async()=>response,{timeoutMs:5}));if(mode!=='signature')assert.equal(cancelled,true);}});
test('request ignoring abort and never-ending body are stopped by deadline with cleanup',async()=>{await assert.rejects(pdfFont('local',()=>new Promise(()=>{}),{timeoutMs:5}));let cancelled=false;await assert.rejects(pdfFont('local',async()=>new Response(new ReadableStream({cancel(){cancelled=true;}})),{timeoutMs:5}));assert.equal(cancelled,true);});
test('explicit cancellation aborts preparation and stale finish cannot clear new export',async()=>{const guard=createExportAttempt(),old=guard.begin();assert.equal(guard.begin(),null);let received;const pending=pdfFont('local',async(url,init)=>{received=init.signal;return new Promise(()=>{});},{signal:old.signal});guard.cancel();await assert.rejects(pending);assert.equal(received.aborted,true);const fresh=guard.begin();assert.equal(old.current(),false);assert.equal(old.finish(),false);assert.equal(fresh.current(),true);assert.equal(fresh.finish(),true);});
test('PDF text limit refuses complete oversized snapshot before PDF generation, leaving TXT lossless',()=>{const source='ë'.repeat(PDF_TEXT_MAX+1);assert.throws(()=>transcriptPdf({title:'fixture',transcription:source},bytes.toString('base64')),/Export TXT/);assert.equal(source.length,PDF_TEXT_MAX+1);});
test('TXT anchor removal and scheduler failures still revoke URL',()=>{for(const fail of ['remove','schedule','append']){let revoked=0;const link={click(){},remove(){if(fail==='remove')throw Error('remove');}};const env={document:{createElement:()=>link,body:{appendChild(){if(fail==='append')throw Error('append');}}},url:{createObjectURL:()=> 'blob:fixture',revokeObjectURL:()=>revoked++},later(cb){if(fail==='schedule')throw Error('schedule');cb();}};if(fail==='schedule')downloadText('exact','fixture.txt',env);else assert.throws(()=>downloadText('exact','fixture.txt',env));assert.equal(revoked,1);}});
test('actual App replaces saved source through cancellation wrapper and checks ownership before handoff',()=>{const s=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');assert.ok(s.includes('exportGuard.current.cancel();setExportPending(false);setExportError(null);commitCurrentResult(value)'));assert.ok(s.includes('signal:attempt.signal'));assert.ok(s.includes('if(!attempt.current())return;'));assert.ok(s.includes('attempt.finish()&&exportAlive.current'));assert.ok(s.includes('Cancel PDF preparation'));assert.ok(!s.includes('exportBusy.current'));});

test('page budget rejects oversized layout without truncation and technical exceptions are sanitized',()=>{assert.throws(()=>transcriptPdf({title:'fixture',transcription:'line\n'.repeat(9000)},bytes.toString('base64')),/too many PDF pages/);assert.equal(exportFailure(Error('internal font parser secret')),'PDF export could not be prepared. Export TXT or try again.');});

test('late font responses after deadline or explicit cancel release their unread bodies even when transport ignores abort',async()=>{
 for(const mode of ['deadline','cancel']){
  let resolve,cancelled=0,signal;const controller=new AbortController();
  const pending=pdfFont('local',async(u,init)=>{signal=init.signal;return new Promise(r=>resolve=r);},{signal:controller.signal,timeoutMs:mode==='deadline'?5:8000});
  const rejected=assert.rejects(pending);if(mode==='cancel')controller.abort();await rejected;assert.equal(signal.aborted,true);
  resolve(new Response(new ReadableStream({cancel(){cancelled++;}})));await new Promise(setImmediate);assert.equal(cancelled,1);
 }
});
test('late cancelled response cleanup failure is contained and cannot cancel or corrupt a fresh export',async()=>{
 const guard=createExportAttempt(),old=guard.begin();let resolve,cancels=0;
 const pending=pdfFont('local',()=>new Promise(r=>resolve=r),{signal:old.signal});const rejected=assert.rejects(pending);guard.cancel();await rejected;
 const fresh=guard.begin();assert.equal(await pdfFont('local',async()=>new Response(bytes),{signal:fresh.signal}),bytes.toString('base64'));
 resolve(new Response(new ReadableStream({cancel(){cancels++;return Promise.reject(Error('cleanup denied'));}})));await new Promise(setImmediate);
 assert.equal(cancels,1);assert.equal(old.finish(),false);assert.equal(fresh.current(),true);assert.equal(fresh.finish(),true);
});
