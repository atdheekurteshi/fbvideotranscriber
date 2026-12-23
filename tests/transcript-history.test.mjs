import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHistoryStore,editHistory,transcriptText,HISTORY_KEY} from '../.test-build/transcriptHistory.mjs';
const item={id:'one',url:'https://example.test/video',title:'Meeting',transcription:'Original text',timestamp:'12:00'};
function storage(seed={}) { const data=new Map(Object.entries(seed));return {data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)}; }
test('receive → save → edit → export → fresh history reload retains edits',()=>{
 const s=storage(),a=createHistoryStore(s);assert.deepEqual(a.load(),[]);a.save([item]);
 const edited=editHistory(a.load(),'one','Përshëndetje\nReviewed text');a.save(edited);
 const restored=createHistoryStore(s).load();assert.equal(restored[0].transcription,edited[0].transcription);
 assert.equal(transcriptText(restored[0]),'Title: Meeting\n\nPërshëndetje\nReviewed text');
});
test('unreadable history blocks saves without replacing original bytes',()=>{
 for(const raw of ['{bad','{}','[null]',JSON.stringify([{...item,transcription:4}]),JSON.stringify([item,item])]) {
 const s=storage({[HISTORY_KEY]:raw}),a=createHistoryStore(s);assert.throws(()=>a.load());assert.throws(()=>a.save([]));assert.equal(s.data.get(HISTORY_KEY),raw);
 }});
test('read denial blocks writes and can recover by reload',()=>{
 const s=storage();let deny=true;const a=createHistoryStore({...s,getItem:k=>{if(deny)throw Error('denied');return s.getItem(k);}});
 assert.throws(()=>a.load());assert.throws(()=>a.save([item]));deny=false;assert.deepEqual(a.load(),[]);a.save([item]);
});
test('quota failure keeps saved transcript; reload permits a deliberate retry',()=>{
 const s=storage({[HISTORY_KEY]:JSON.stringify([item])});let deny=true;
 const a=createHistoryStore({...s,setItem:(k,v)=>{if(deny)throw Error('quota');s.setItem(k,v);}});a.load();
 assert.throws(()=>a.save(editHistory([item],'one','edited')));assert.equal(createHistoryStore(s).load()[0].transcription,'Original text');
 deny=false;assert.throws(()=>a.save([]));a.load();a.save(editHistory([item],'one','edited'));assert.equal(createHistoryStore(s).load()[0].transcription,'edited');
});
test('lost acknowledgment reconciles by reload instead of overwriting',()=>{
 const s=storage(),a=createHistoryStore({...s,setItem:(k,v)=>{s.setItem(k,v);throw Error('lost acknowledgment');}});a.load();assert.throws(()=>a.save([item]));assert.throws(()=>a.save([]));assert.deepEqual(a.load(),[item]);
});
test('external-tab change refuses stale save',()=>{
 const s=storage(),a=createHistoryStore(s),b=createHistoryStore(s);a.load();b.load();a.save([item]);assert.throws(()=>b.save([]));assert.deepEqual(b.load(),[item]);
});
test('legacy fallback is read only; empty canonical history never resurrects legacy',()=>{
 const legacy=JSON.stringify([item]),s=storage({fb_transcription_history_v2:legacy}),a=createHistoryStore(s);assert.deepEqual(a.load(),[item]);assert.equal(s.getItem(HISTORY_KEY),null);
 a.save([]);assert.deepEqual(createHistoryStore(s).load(),[]);assert.equal(s.getItem('fb_transcription_history_v2'),legacy);
});
test('malformed canonical history cannot silently fall back to legacy',()=>{
 const s=storage({[HISTORY_KEY]:'',fb_transcription_history_v2:JSON.stringify([item])});assert.throws(()=>createHistoryStore(s).load());
});
test('empty, oversized or missing edits rejected; editing leaves other records intact',()=>{
 const second={...item,id:'two'};for(const text of ['',' ','a'.repeat(1_000_001)])assert.throws(()=>editHistory([item],'one',text));assert.throws(()=>editHistory([item],'missing','hello'));
 assert.deepEqual(editHistory([item,second],'one','new')[1],second);assert.equal(item.transcription,'Original text');
});
test('clearing this history keeps unrelated storage and legacy bytes',()=>{
 const s=storage({unrelated:'keep'}),a=createHistoryStore(s);a.load();a.save([item]);a.save([]);assert.equal(s.getItem('unrelated'),'keep');assert.deepEqual(createHistoryStore(s).load(),[]);
});
