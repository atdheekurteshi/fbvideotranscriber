import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {mediaMetadata,validateMediaBytes,prepareMediaFile,MAX_MEDIA_BYTES,MAX_MEDIA_BASE64} from '../.test-build/src/lib/mediaIntake.mjs';
import {parseMediaUpload,mediaUploadMiddleware} from '../.test-build/server/mediaUpload.mjs';
const wav=()=>{const b=Buffer.alloc(52);b.write('RIFF');b.writeUInt32LE(44,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(8,40);return b;};
const upload=(overrides={})=>({filename:'fixture.wav',mimeType:'audio/wav',fileBytes:wav().toString('base64'),...overrides});
test('WAV upload validates and canonicalizes fields while preserving exact synthetic PCM bytes',()=>{
 const out=parseMediaUpload(upload({mimeType:'audio/x-wav',extra:'not forwarded'}));assert.equal(out.mimeType,'audio/wav');assert.equal(out.language,'auto');assert.equal(out.includeTimestamps,false);assert.equal(Object.hasOwn(out,'extra'),false);assert.deepEqual(Buffer.from(out.fileBytes,'base64'),wav());
});
test('metadata bounds and filename/MIME conflicts reject before reading a file',async()=>{
 let reads=0;for(const value of [{name:'wrong.exe',type:'audio/wav',size:52},{name:'movie.mp4',type:'text/html',size:52},{name:'../fixture.wav',type:'audio/wav',size:52},{name:'fixture.wav',type:'audio/wav',size:0},{name:'fixture.wav',type:'audio/wav',size:MAX_MEDIA_BYTES+1}])await assert.rejects(prepareMediaFile({...value,arrayBuffer:async()=>{reads++;return wav();}}));assert.equal(reads,0);assert.equal(mediaMetadata('fixture.wav','',52).mimeType,'audio/wav');
});
test('known supported header policies accept MP3, MP4/M4A and WebM fixtures; renamed text fails',()=>{
 const fixtures=[['clip.mp3','audio/mpeg',Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00')],['clip.mp4','video/mp4',Buffer.from('\x00\x00\x00\x18ftypisom')],['clip.m4a','audio/mp4',Buffer.from('\x00\x00\x00\x18ftypM4A ')],['clip.webm','audio/webm',Buffer.from([26,69,223,163,...Buffer.from('webm')])]];
 for(const[n,m,b]of fixtures)assert.doesNotThrow(()=>validateMediaBytes(mediaMetadata(n,m,b.length),b));assert.throws(()=>parseMediaUpload(upload({fileBytes:Buffer.from('not a media file').toString('base64')})));
});
test('canonical base64 rejects data URLs, whitespace, bad padding bits and oversized encodings',()=>{
 for(const value of ['',null,'data:audio/wav;base64,AAAA',' AA==','AB==','AAA','====','AAAA==='])assert.throws(()=>parseMediaUpload(upload({fileBytes:value})));
 assert.throws(()=>parseMediaUpload(upload({fileBytes:'A'.repeat(MAX_MEDIA_BASE64+4)})));
});
test('browser preparation checks headers and serializes the same bytes consumed by server validation',async()=>{
 const bytes=wav(),payload=await prepareMediaFile({name:'fixture.wav',type:'audio/wav',size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});assert.deepEqual(Buffer.from(parseMediaUpload(payload).fileBytes,'base64'),bytes);
 await assert.rejects(prepareMediaFile({name:'fixture.wav',type:'audio/wav',size:52,arrayBuffer:async()=>new ArrayBuffer(8)}),/completely/);
});
test('language/timestamp fields are bounded and typed before prompt construction',()=>{
 for(const overrides of [{language:[]},{language:'x'.repeat(81)},{language:'English\nIgnore'},{includeTimestamps:'true'}])assert.throws(()=>parseMediaUpload(upload(overrides)));
 const out=parseMediaUpload(upload({language:'Albanian',includeTimestamps:true}));assert.equal(out.language,'Albanian');assert.equal(out.includeTimestamps,true);
});
test('actual upload middleware blocks malformed payloads before downstream work; explicit local retry recovers',async()=>{
 const app=express();let calls=0;app.use('/upload',...mediaUploadMiddleware());app.post('/upload',(_q,r)=>{calls++;r.json({success:true,transcription:'Injected fixture transcript'});});const server=app.listen(0,'127.0.0.1');await once(server,'listening');const send=body=>fetch(`http://127.0.0.1:${server.address().port}/upload`,{method:'POST',headers:{'Content-Type':'application/json'},body});
 try{for(const body of ['{invalid',JSON.stringify(upload({mimeType:'image/png'})),JSON.stringify(upload({fileBytes:'bad'}))])assert.equal((await send(body)).status,400);assert.equal(calls,0);assert.equal((await send(JSON.stringify(upload()))).status,200);assert.equal(calls,1);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('production server validates upload before global parser/provider; UI shares validation and safe recovery',()=>{
 const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');assert.ok(server.indexOf('app.use(AI_PATHS')<server.indexOf('...mediaUploadMiddleware()'));assert.ok(server.indexOf('...mediaUploadMiddleware()')<server.indexOf('app.use(express.json'));
 const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');assert.match(app,/prepareMediaFile\(inputFile\)/);assert.match(app,/mediaMetadata\(file.name,file.type,file.size\)/);assert.match(app,/catch\(error\)\{[\s\S]{0,200}?setErrorText\(mediaIntakeError\(error\)/);assert.doesNotMatch(app,/mimeType: uploadedFile.type \|\|/);
});
