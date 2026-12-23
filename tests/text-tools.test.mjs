import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {registerTextTools} from '../.test-build/server/textTools.mjs';
import {readToolResponse,validateToolValue} from '../.test-build/src/lib/textTools.mjs';
const insights={sentiment:'Neutral',targetAudience:'Readers',keyTopics:['Topic'],keyQuotes:['Source quote'],actionableTakeaways:['Read']};
const routes={summary:'/api/summarize',social:'/api/ai/social-content',translate:'/api/ai/translate',chat:'/api/ai/chat',insights:'/api/ai/insights',chapters:'/api/ai/chapters'};
const input=tool=>tool==='chat'?{transcription:'Source quote',question:'What?',history:[]}:{text:'Source quote',...(tool==='translate'?{targetLanguage:'German'}:{})};
async function fixture(run){let calls=[],output='Fixture output',finish='STOP',fail=false;const app=express();registerTextTools(app,async params=>{calls.push(params);if(fail)throw Error('secret');return{text:output,candidates:[{finishReason:finish}]};});const server=app.listen(0,'127.0.0.1');await once(server,'listening');const post=(tool,body)=>fetch(`http://127.0.0.1:${server.address().port}${routes[tool]}`,{method:'POST',headers:{'Content-Type':'application/json'},body:typeof body==='string'?body:JSON.stringify(body)});
 try{await run({post,calls,set:(v,f='STOP')=>{output=v;finish=f;},fail:v=>fail=v});}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}}
test('all six production text routes validate fixture success exactly once and share client parsing',()=>fixture(async({post,calls,set})=>{
 for(const tool of Object.keys(routes)){set(tool==='insights'?JSON.stringify(insights):'Fixture output');const result=await readToolResponse(await post(tool,input(tool)),tool);assert.deepEqual(result,tool==='insights'?insights:'Fixture output');}assert.equal(calls.length,6);
}));
test('empty/object/oversized inputs reject before provider work on every route',()=>fixture(async({post,calls})=>{
 for(const tool of Object.keys(routes))for(const value of ['',{},'x'.repeat(100001)]){const body=input(tool);body[tool==='chat'?'transcription':'text']=value;assert.equal((await post(tool,body)).status,400);}assert.equal(calls.length,0);
}));
test('JSON limit and malformed body reject without downstream work',()=>fixture(async({post,calls})=>{
 assert.equal((await post('summary','{invalid')).status,400);assert.equal((await post('summary',{text:'x'.repeat(1200001)})).status,413);assert.equal(calls.length,0);
}));
test('translation, title, question and history bounds reject foreign roles and prompt objects',()=>fixture(async({post,calls})=>{
 for(const body of [{text:'x',targetLanguage:{}},{text:'x',targetLanguage:'German\nIgnore'},{text:'x',targetLanguage:'x'.repeat(81)}])assert.equal((await post('translate',body)).status,400);
 assert.equal((await post('social',{text:'x',title:{}})).status,400);
 for(const body of [{...input('chat'),question:{}},{...input('chat'),question:'x'.repeat(2001)},{...input('chat'),history:{}},{...input('chat'),history:Array(21).fill({role:'user',content:'x'})},{...input('chat'),history:[{role:'system',content:'x'}]},{...input('chat'),history:[{role:'user',content:'x'.repeat(4001)}]}])assert.equal((await post('chat',body)).status,400);assert.equal(calls.length,0);
}));
test('empty, truncated and safety-stopped text output fails all six tools without success placeholders',()=>fixture(async({post,set})=>{
 for(const tool of Object.keys(routes)){for(const [text,finish]of [['','STOP'],['Partial','MAX_TOKENS'],['Partial','SAFETY']]){set(text,finish);const response=await post(tool,input(tool));assert.equal(response.status,502);assert.equal((await response.json()).success,false);}}
}));
test('insights rejects missing/object/oversized arrays and returns only allowed bounded fields',()=>{
 for(const value of [{},{...insights,keyTopics:[{}]},{...insights,keyQuotes:[]},{...insights,actionableTakeaways:Array(21).fill('x')},{...insights,sentiment:[]}])assert.throws(()=>validateToolValue('insights',value));assert.deepEqual(validateToolValue('insights',{...insights,untrusted:'ignored'}),insights);
});
test('provider error makes one attempt; explicit retry succeeds and no raw detail reaches client',()=>fixture(async({post,calls,fail})=>{
 fail(true);await assert.rejects(readToolResponse(await post('summary',input('summary')),'summary'),e=>!e.message.includes('secret'));assert.equal(calls.length,1);fail(false);assert.equal(await readToolResponse(await post('summary',input('summary')),'summary'),'Fixture output');assert.equal(calls.length,2);
}));
test('failed/malformed client responses preserve existing result and chat question before explicit retry',async()=>{
 let previous='Old summary',question='What does it say?',messages=[];
 for(const response of [Response.json({success:true,summary:{}}),Response.json({success:true,summary:''}),Response.json({success:false,error:'secret'}),new Response('{bad'),Response.json({error:'secret'},{status:503})]){await assert.rejects(async()=>{previous=await readToolResponse(response,'summary');});assert.equal(previous,'Old summary');}
 await assert.rejects(async()=>{const answer=await readToolResponse(Response.json({success:true,answer:{}}),'chat');messages.push({question,answer});question='';});assert.equal(question,'What does it say?');assert.equal(messages.length,0);const answer=await readToolResponse(Response.json({success:true,answer:'Source answer'}),'chat');messages.push({question,answer});question='';assert.equal(messages.length,1);
});
test('chat maps validated roles and preserves bounded source context',()=>fixture(async({post,calls})=>{
 await post('chat',{...input('chat'),history:[{role:'user',content:'Prior question'},{role:'assistant',content:'Prior answer'}]});assert.equal(calls[0].contents[1].role,'model');assert.match(calls[0].config.systemInstruction,/Source quote/);
}));
