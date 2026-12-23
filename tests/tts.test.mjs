import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {pcmToWav,registerTts,ttsInput} from '../.test-build/server/tts.mjs';
import {readTtsResponse,validateWav,MAX_PCM_BYTES} from '../.test-build/src/lib/ttsAudio.mjs';
const pcm=Buffer.alloc(480);for(let i=0;i<240;i++)pcm.writeInt16LE(Math.round(5000*Math.sin(i/10)),i*2);
const inline=()=>({mimeType:'audio/L16;codec=pcm;rate=24000',data:pcm.toString('base64')});
const output=(overrides={})=>({candidates:[{finishReason:'STOP',content:{parts:[{inlineData:inline()}]}}],...overrides});
async function fixture(run){let calls=0,response=output(),fail=false;const app=express();registerTts(app,async params=>{calls++;assert.equal(params.model,'gemini-3.1-flash-tts-preview');if(fail)throw Error('secret');return response;});const server=app.listen(0,'127.0.0.1');await once(server,'listening');const post=(body={text:'Fixture narration',voice:'Kore'})=>fetch(`http://127.0.0.1:${server.address().port}/api/ai/tts`,{method:'POST',headers:{'Content-Type':'application/json'},body:typeof body==='string'?body:JSON.stringify(body)});
 try{await run({post,calls:()=>calls,set:r=>response=r,fail:v=>fail=v});}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}}
test('PCM bytes remain exact under a mono24kHz LE16 WAV header',()=>{
 const bytes=Buffer.from(pcmToWav(inline()),'base64');validateWav(bytes);assert.equal(bytes.readUInt32LE(24),24000);assert.equal(bytes.readUInt16LE(22),1);assert.equal(bytes.readUInt16LE(34),16);assert.deepEqual(bytes.subarray(44),pcm);assert.equal(bytes.readUInt32LE(40),pcm.length);
});
test('unknown/compressed/missing-rate/duplicate or conflicting MIME rejects instead of labeling MP3',()=>{
 for(const mimeType of [undefined,'audio/mp3','audio/wav','audio/L16','audio/L16;rate=16000','audio/L16;rate=24000;channels=2','audio/L16;rate=24000;codec=opus','audio/L16;rate=24000;rate=24000','audio/L16;rate=24000;unexpected=x'])assert.throws(()=>pcmToWav({...inline(),mimeType}));
 assert.doesNotThrow(()=>pcmToWav({...inline(),mimeType:'audio/L16;rate=24000;channels=1'}));
});
test('canonical/positive/even bounded PCM only; invalid payloads fail closed',()=>{
 for(const data of ['',null,'AB==','data:audio/mp3;base64,AAAA','AAAA ','AAA','AA==',Buffer.alloc(MAX_PCM_BYTES+2).toString('base64')])assert.throws(()=>pcmToWav({...inline(),data}));
});
test('no silent truncation: reject oversized/empty/timestamp-only text and unsupported voice before provider',()=>fixture(async({post,calls})=>{
 for(const body of [{text:'x'.repeat(1501)},{text:' '},{text:{}},{text:'[00:15]'},{text:'sample',voice:'unexpected'},{text:'sample',voice:{}}])assert.equal((await post(body)).status,400);assert.equal(calls(),0);assert.equal(ttsInput({text:'x'.repeat(1500)}).text.length,1500);
 assert.equal((await post('{invalid')).status,400);assert.equal((await post({text:'x'.repeat(16001)})).status,413);assert.equal(calls(),0);
}));
test('production route → validated client WAV URL uses reported voice and one provider call',()=>fixture(async({post,calls})=>{
 const result=await readTtsResponse(await post({text:'Sample speech',voice:'Puck'}));assert.match(result.url,/^data:audio\/wav;base64,/);assert.equal(result.voice,'Puck');assert.equal(calls(),1);
}));
test('missing/ambiguous/empty/truncated/safety audio cannot become success',()=>fixture(async({post,set})=>{
 for(const response of [{},output({candidates:[]}),output({candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{inlineData:inline()}]}}]}),output({candidates:[{finishReason:'SAFETY',content:{parts:[{inlineData:inline()}]}}]}),output({candidates:[{content:{parts:[{inlineData:inline()},{text:'extra'}]}}]}),output({candidates:[{content:{parts:[{inlineData:{...inline(),data:''}}]}}]})]){set(response);assert.equal((await post()).status,502);}
}));
test('unavailable/malformed audio retains previous playback; explicit retry replaces only after validation',()=>fixture(async({post,calls,fail})=>{
 let current='data:audio/wav;base64,old';fail(true);await assert.rejects(async()=>{current=(await readTtsResponse(await post())).url;},e=>!e.message.includes('secret'));assert.equal(current,'data:audio/wav;base64,old');assert.equal(calls(),1);fail(false);current=(await readTtsResponse(await post())).url;assert.notEqual(current,'data:audio/wav;base64,old');assert.equal(calls(),2);
}));
test('client rejects mislabeled/invalid WAV and corrupted header fields',async()=>{
 const audioBase64=pcmToWav(inline());for(const payload of [{success:true,audioBase64,mimeType:'audio/mp3',voiceUsed:'Kore'},{success:true,audioBase64:'AAAA',mimeType:'audio/wav',voiceUsed:'Kore'},{success:true,audioBase64,mimeType:'audio/wav',voiceUsed:'Unknown'}])await assert.rejects(readTtsResponse(Response.json(payload)));
 for(const offset of [0,4,8,12,16,20,22,24,28,32,34,36,40]){const changed=Buffer.from(audioBase64,'base64');changed[offset]^=255;assert.throws(()=>validateWav(changed));}
});
