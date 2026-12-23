import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createClipboardTask,CLIPBOARD_ERROR} from '../.test-build/clipboardTask.mjs';
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return{promise,resolve,reject};};
test('success appears only after exact Unicode saved text write acknowledgement',async()=>{const t=createClipboardTask(),d=deferred(),states=[],input='Është 中文 😀\nSaved';let sent;const pending=t.copy(input,text=>{sent=text;return d.promise;},()=>true,s=>states.push(s));assert.equal(sent,input);assert.deepEqual(states.map(s=>s.kind),['pending']);d.resolve();await pending;assert.deepEqual(states.map(s=>s.kind),['pending','success']);});
test('missing API/empty text/rejection produce safe failure and explicit retry can succeed',async()=>{for(const [text,write] of [['saved',undefined],['',async()=>{}],['saved',async()=>{throw Error('permission secret');}]]){const states=[];await createClipboardTask().copy(text,write,()=>true,s=>states.push(s));assert.equal(states.at(-1).message,CLIPBOARD_ERROR);}const t=createClipboardTask(),states=[];await t.copy('saved',async()=>{throw Error();},()=>true,s=>states.push(s));await t.copy('saved',async()=>{},()=>true,s=>states.push(s));assert.equal(states.at(-1).kind,'success');});
test('duplicate/other-control write cannot overlap a pending physical write',async()=>{const t=createClipboardTask(),d=deferred();let calls=0;const original=t.copy('transcript',()=>{calls++;return d.promise;},()=>true,()=>{});const other=[];await t.copy('summary',async()=>{calls++;},()=>true,s=>other.push(s));assert.equal(calls,1);assert.match(other.at(-1).message,/still finishing/);d.resolve();await original;await t.copy('summary',async()=>{calls++;},()=>true,()=>{});assert.equal(calls,2);});
test('source invalidation suppresses old feedback but keeps physical write lock until settled',async()=>{const t=createClipboardTask(),d=deferred(),old=[];let calls=0;const pending=t.copy('old',()=>{calls++;return d.promise;},()=>true,s=>old.push(s));t.invalidate();await t.copy('new',async()=>{calls++;},()=>true,()=>{});assert.equal(calls,1);d.resolve();await pending;assert.deepEqual(old.map(s=>s.kind),['pending']);await t.copy('new',async()=>{calls++;},()=>true,()=>{});assert.equal(calls,2);});
test('unmount or text ownership change suppresses success/error without blocking later settled retry',async()=>{for(const outcome of ['resolve','reject']){const t=createClipboardTask(),d=deferred(),states=[];let current=true;const pending=t.copy('old',()=>d.promise,()=>current,s=>states.push(s));current=false;d[outcome]();await pending;assert.deepEqual(states.map(s=>s.kind),['pending']);current=true;await t.copy('new',async()=>{},()=>current,s=>states.push(s));assert.equal(states.at(-1).kind,'success');}});
test('transcript/summary publish independent outcomes and no timer can clear newer feedback',async()=>{const t=createClipboardTask(),transcript=[],summary=[];await t.copy('saved transcript',async()=>{},()=>true,s=>transcript.push(s));await t.copy('saved summary',async()=>{throw Error();},()=>true,s=>summary.push(s));assert.equal(transcript.at(-1).kind,'success');assert.equal(summary.at(-1).kind,'error');});
test('inactive source never calls clipboard or publishes',async()=>{await createClipboardTask().copy('old',async()=>assert.fail(),()=>false,()=>assert.fail());});
test('actual App binds two saved-source controls, invalidates source/summary and removes shared timer state',()=>{const s=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');assert.ok(s.includes('<ConfirmedCopy text={currentResult.transcription} scope={currentResult} label="Copy Text"'));assert.ok(s.includes('<ConfirmedCopy text={currentSummary} scope={currentResult} label="Copy Summary"'));assert.ok(s.includes('clipboardTask.current.invalidate();setCurrentSummary(null)'));assert.ok(!s.includes('setCopiedState'));assert.ok(!s.includes('handleCopyText'));});

for (const outcome of ['resolve','reject']) {
 test(`a stalled write reports an unconfirmed copy, ignores late ${outcome}, and releases only on settlement`, {timeout:1000}, async () => {
  const task=createClipboardTask(10);
  const stalled=deferred();
  const states=[];
  const blocked=[];
  let calls=0;
  const old=task.copy('Old transcript',()=>{calls++;return stalled.promise;},()=>true,state=>states.push(state));
  await old;
  assert.deepEqual(states.map(state=>state.kind),['pending','error']);
  assert.match(states[1].message,/copy was not confirmed/i);
  assert.match(states[1].message,/select.*text/i);

  await task.copy('New transcript',async()=>{calls++;},()=>true,state=>blocked.push(state));
  assert.equal(calls,1);
  assert.equal(blocked[0].kind,'error');
  assert.match(blocked[0].message,/still finishing/);

  stalled[outcome](Error('late private detail'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(states.map(state=>state.kind),['pending','error']);
  const retry=[];
  await task.copy('New transcript',async text=>{assert.equal(text,'New transcript');calls++;},()=>true,state=>retry.push(state));
  assert.equal(calls,2);
  assert.deepEqual(retry.map(state=>state.kind),['pending','success']);
 });
}
