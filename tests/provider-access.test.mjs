import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {AI_PATHS,providerEnabled,requireProviderAccess,callProviderOnce,parsedTranscript} from '../.test-build/server/providerAccess.mjs';
import {readTranscriptionResponse} from '../.test-build/src/lib/transcriptionResponse.mjs';
import {createHistoryStore} from '../.test-build/transcriptHistory.mjs';
test('AI access is default off and needs explicit flag plus nonempty server key',()=>{
 for(const env of [{},{GEMINI_API_KEY:'fixture'},{TRANSCRIBER_AI_ENABLED:'true'},{TRANSCRIBER_AI_ENABLED:'TRUE',GEMINI_API_KEY:'fixture'}])assert.equal(providerEnabled(env),false);
 assert.equal(providerEnabled({TRANSCRIBER_AI_ENABLED:'true',GEMINI_API_KEY:'fixture'}),true);
});
async function fixture(run){let enabled=false,downloads=0,provider=0,output='LANGUAGE: English\nFixture speech';const app=express();app.use(AI_PATHS,requireProviderAccess(()=>enabled,{verifyIdentity:async()=>({uid:'fixture'}),reserveUsage:async()=>true,limits:()=>({user:2,global:3})}));app.use(express.json());
 app.post(['/api/transcribe','/api/transcribe-file','/api/summarize','/api/ai/chat'],async(_q,r)=>{downloads++;try{const response=await callProviderOnce(async()=>{provider++;return{text:output,candidates:[{finishReason:'STOP'}]};},{model:'fixture'});r.json({success:true,title:'Fixture clip',...parsedTranscript(response.text,response.candidates[0].finishReason)});}catch{r.status(502).json({success:false,error:'secret-provider-details'});}});
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');const post=(path,body='{}')=>fetch(`http://127.0.0.1:${server.address().port}${path}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer fixture'},body});
 try{await run({post,enable:()=>enabled=true,output:t=>output=t,counts:()=>({downloads,provider})});}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
}
test('all AI route families stop before body parsing/download/provider work while unavailable',()=>fixture(async({post,counts})=>{
 for(const path of ['/api/transcribe','/api/transcribe-file','/api/summarize','/api/ai/chat'])assert.equal((await post(path,'{invalid')).status,503);
 assert.deepEqual(counts(),{downloads:0,provider:0});
}));
test('transient provider failure has one application attempt and no model fallback',async()=>{
 let calls=0;await assert.rejects(callProviderOnce(async p=>{calls++;assert.equal(p.model,'primary');throw Error('503 unavailable');},{model:'primary'}));assert.equal(calls,1);
});
test('provider output bound clamps caller limits and preserves existing config',async()=>{
 for(const requested of [undefined,32768,512,0,-1]){const result=await callProviderOnce(async p=>p,{config:{maxOutputTokens:requested,temperature:0}});assert.equal(result.config.maxOutputTokens,requested===512?512:8192);assert.equal(result.config.temperature,0);}
});
test('transcript parsing rejects empty, header-only, oversized, safety and truncated output',()=>{
 for(const text of ['',null,'  ','LANGUAGE: English','LANGUAGE: English\n  ','x'.repeat(1000001)])assert.throws(()=>parsedTranscript(text));
 for(const finish of ['MAX_TOKENS','SAFETY','OTHER'])assert.throws(()=>parsedTranscript('Partial speech',finish));
 assert.deepEqual(parsedTranscript('LANGUAGE: Albanian\n\nActual fixture speech','STOP'),{transcription:'Actual fixture speech',detectedLanguage:'Albanian'});
 assert.deepEqual(parsedTranscript('No voice activity detected in this recording.','STOP'),{transcription:'No voice activity detected in this recording.',detectedLanguage:'Unknown'});
});
test('client rejects malformed success responses and never displays raw provider errors',async()=>{
 for(const data of [{success:true,transcription:''},{success:true,transcription:{}},{success:'true',transcription:'x'},{success:true,transcription:'x',title:{}},{success:true,transcription:'x',detectedLanguage:123}])await assert.rejects(readTranscriptionResponse(Response.json(data)));
 for(const status of [400,500,503])await assert.rejects(readTranscriptionResponse(Response.json({error:'secret-key-detail'},{status})),e=>!e.message.includes('secret'));
});
test('unavailable URL attempt preserves result/history/input; explicit retry validates, saves and reloads a fixture transcript',()=>fixture(async({post,enable,counts})=>{
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};const store=createHistoryStore(storage);let history=store.load();history=store.save([{id:'previous',title:'Previous',transcription:'Saved speech',url:'https://example.test/old',timestamp:'12:00'}]);const before=JSON.stringify(history);const url='https://example.test/clip';let visible=history[0];
 await assert.rejects(async()=>{visible=await readTranscriptionResponse(await post('/api/transcribe'));});assert.equal(visible.id,'previous');assert.equal(JSON.stringify(history),before);assert.deepEqual(counts(),{downloads:0,provider:0});assert.equal(url,'https://example.test/clip');
 enable();const result=await readTranscriptionResponse(await post('/api/transcribe'));store.save([{id:'next',title:result.title,transcription:result.transcription,url,timestamp:'12:01'},...history]);assert.equal(createHistoryStore(storage).load()[0].transcription,'Fixture speech');assert.equal(counts().provider,1);
}));
test('empty provider output cannot become a successful transcript or add history',()=>fixture(async({post,enable,output})=>{
 enable();output('');let history=['previous'];await assert.rejects(async()=>{const next=await readTranscriptionResponse(await post('/api/transcribe'));history=[next,...history];});assert.deepEqual(history,['previous']);
}));
test('production gates before body parsing, configures SDK one attempt and validates before history replacement',()=>{
 const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');assert.ok(server.indexOf('app.use(AI_PATHS')<server.indexOf('app.use(express.json'));assert.match(server,/retryOptions:\{attempts:1\}/);assert.doesNotMatch(server,/maxRetries|fallbackModel/);assert.equal((server.match(/await client.models.generateContent/g)||[]).length,0);
 const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');const handlers=app.slice(app.indexOf('const handleUrlSubmit'),app.indexOf('// Drag-and-Drop Handlers'));assert.doesNotMatch(handlers,/setCurrentResult\(null\)/);assert.equal((handlers.match(/read:readTranscriptionResponse/g)||[]).length,2);assert.equal((handlers.match(/if\(!ownsIntake\(\)\|\|transcriptionBusy.current\)return/g)||[]).length,2);
});
