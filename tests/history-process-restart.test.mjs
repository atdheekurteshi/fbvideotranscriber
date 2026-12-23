import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const moduleUrl=new URL('../.test-build/transcriptHistory.mjs',import.meta.url).href;
// Fresh OS processes execute the actual helper against a synthetic file-backed key/value adapter.
// This is not browser localStorage, native storage, crash/fsync or account acceptance.
const child=`import {readFileSync,writeFileSync} from 'node:fs';
import {createHistoryStore,editHistoryDraft,recoverHistoryItem,confirmedHistoryEdit,transcriptText,HISTORY_KEY} from ${JSON.stringify(moduleUrl)};
const [file,action,arg]=process.argv.slice(1);const read=()=>JSON.parse(readFileSync(file,'utf8'));
const storage={getItem:k=>read()[k]??null,setItem(k,v){if(action==='drop')return;const all=read();all[k]=v;writeFileSync(file,JSON.stringify(all));if(action==='lost')throw Error('Fixture lost acknowledgement');}};
const store=createHistoryStore(storage,{kind:'local-demo'});let rows=store.load(),error=null,confirmed=null;
try{if(action==='seed'||action==='drop'||action==='lost')store.save(recoverHistoryItem(rows,JSON.parse(arg)));
if(action==='edit'){const original=rows[0];rows=editHistoryDraft(rows,original,arg);store.save(rows);}
if(action==='recover')store.save(recoverHistoryItem(rows,JSON.parse(arg)));
if(action==='confirm')confirmed=!!confirmedHistoryEdit(rows,JSON.parse(arg),JSON.parse(arg).transcription);
if(action==='conflict'){const original=rows[0],other=JSON.parse(arg);const all=read();all[HISTORY_KEY]=JSON.stringify([other]);writeFileSync(file,JSON.stringify(all));store.save(editHistoryDraft(rows,original,'Stale draft'));}
if(action==='clear')store.save([]);}catch(e){error=e.message;}
rows=createHistoryStore(storage,{kind:'local-demo'}).load();console.log(JSON.stringify({rows,error,confirmed,text:rows[0]?transcriptText(rows[0]):null,all:read()}));`;
const sample={id:'fixture',title:'Reviewed ünicode',url:'https://example.invalid/fixture',transcription:'Line one\nShqip ë ç — text',timestamp:'12:00'};
function fixture(fn){const dir=mkdtempSync(join(tmpdir(),'transcriber-restart-')),file=join(dir,'storage.json');writeFileSync(file,JSON.stringify({unrelated:'retain-me'}));
 const run=(action,arg='')=>{const p=spawnSync(process.execPath,['--input-type=module','-e',child,file,action,typeof arg==='string'?arg:JSON.stringify(arg)],{encoding:'utf8',timeout:10000});assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);};
 try{fn(run,file);}finally{rmSync(dir,{recursive:true,force:true});}}
test('fresh processes save/edit/reopen/export/clear/reopen preserve exact Unicode text and unrelated data',()=>fixture(run=>{
 assert.equal(run('seed',sample).error,null);assert.deepEqual(run('read').rows,[sample]);const edited='Edited ë\nSecond line';assert.equal(run('edit',edited).error,null);const reopened=run('read');assert.equal(reopened.text,'Title: '+sample.title+'\n\n'+edited);assert.equal(reopened.rows[0].transcription,edited);assert.equal(run('clear').error,null);const empty=run('read');assert.deepEqual(empty.rows,[]);assert.equal(empty.text,null);assert.equal(empty.all.unrelated,'retain-me');}));
test('lost acknowledgement and dropped write recover after process exit without duplicating saved transcript',()=>{for(const mode of ['lost','drop'])fixture((run,file)=>{
 assert.ok(run(mode,sample).error);const before=readFileSync(file,'utf8');const check=run('confirm',sample);assert.equal(check.confirmed,mode==='lost');assert.equal(readFileSync(file,'utf8'),before);assert.equal(run('recover',sample).error,null);assert.deepEqual(run('read').rows,[sample]);assert.equal(run('recover',sample).error,null);assert.deepEqual(run('read').rows,[sample]);});});
test('external saved change rejects stale writer and conflicted recovery across fresh processes',()=>fixture(run=>{
 run('seed',sample);const external={...sample,transcription:'Externally reviewed'};assert.match(run('conflict',external).error,/History changed/);assert.deepEqual(run('read').rows,[external]);assert.match(run('recover',sample).error,/will not overwrite/);assert.deepEqual(run('read').rows,[external]);assert.equal(run('read').all.unrelated,'retain-me');}));
