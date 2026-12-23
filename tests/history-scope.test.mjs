import {test} from 'node:test';import assert from 'node:assert/strict';
import {createHistoryStore,HISTORY_KEY,editHistoryDraft,transcriptText} from '../.test-build/transcriptHistory.mjs';
const item={id:'one',url:'local fixture',title:'Fixture',transcription:'Original',timestamp:'12:00'};
function fixture(){const data=new Map(),reads=[];return{data,reads,getItem(k){reads.push(k);return data.get(k)??null;},setItem(k,v){data.set(k,v);}};}
const context=(subject,isCurrent=()=>true)=>({kind:'verified',subject,isCurrent});
test('local demo retains existing canonical/legacy compatibility; verified scope never reads them',()=>{
 const s=fixture();s.data.set(HISTORY_KEY,JSON.stringify([item]));s.data.set('fb_transcription_history_v2','preserved');assert.deepEqual(createHistoryStore(s,{kind:'local-demo'}).load(),[item]);s.reads.length=0;const a=createHistoryStore(s,context('alice'));assert.deepEqual(a.load(),[]);assert.ok(s.reads.every(k=>k!==HISTORY_KEY&&k!=='fb_transcription_history_v2'));a.save([{...item,transcription:'Alice'}]);assert.equal(s.data.get(HISTORY_KEY),JSON.stringify([item]));assert.equal(s.data.get('fb_transcription_history_v2'),'preserved');
});
test('Alice save/edit/reopen/export and Bob clear remain in their separate logical keys',()=>{
 const s=fixture(),a=createHistoryStore(s,context('alice')),b=createHistoryStore(s,context('bob'));a.load();a.save([item]);b.load();b.save([{...item,transcription:'Bob'}]);const base=a.load()[0];a.save(editHistoryDraft([base],base,'Alice edited'));b.save([]);const reopened=createHistoryStore(s,context('alice')).load();assert.equal(reopened[0].transcription,'Alice edited');assert.equal(transcriptText(reopened[0]),'Title: Fixture\n\nAlice edited');assert.deepEqual(createHistoryStore(s,context('bob')).load(),[]);
});
test('foreign/tampered owner envelope cannot load or overwrite, and empty verified history does not fall back',()=>{
 const s=fixture(),key='universal_transcription_history_v3:user:alice';for(const raw of [JSON.stringify([item]),JSON.stringify({version:1,ownerUid:'bob',items:[item]}),'broken']){s.data.set(key,raw);const a=createHistoryStore(s,context('alice'));assert.throws(()=>a.load());assert.throws(()=>a.save([]));assert.equal(s.data.get(key),raw);}s.data.set(key,JSON.stringify({version:1,ownerUid:'alice',items:[]}));s.data.set(HISTORY_KEY,JSON.stringify([item]));assert.deepEqual(createHistoryStore(s,context('alice')).load(),[]);
});
test('revoked or failed identity lease never resumes even when UID returns; caller must create fresh store',()=>{
 const s=fixture();let current=true;const a=createHistoryStore(s,context('alice',()=>current));a.load();current=false;assert.throws(()=>a.save([item]),/session changed/);current=true;assert.throws(()=>a.load());const b=createHistoryStore(s,context('alice'));b.load();b.revoke();assert.throws(()=>b.save([item]));const c=createHistoryStore(s,context('alice',()=>{throw Error('identity unavailable');}));assert.throws(()=>c.load());
});
test('identity changes during read or write cannot return loaded/saved success',()=>{
 for(const mode of ['read','write']){const s=fixture();let current=true,change=false;const a=createHistoryStore({getItem(k){const v=s.getItem(k);if(change&&mode==='read')current=false;return v;},setItem(k,v){s.setItem(k,v);if(change&&mode==='write')current=false;}},context('alice',()=>current));a.load();change=true;assert.throws(()=>a.save([item]));assert.throws(()=>a.load());assert.deepEqual(createHistoryStore(s,context('bob')).load(),[]);}
});
test('silent save/edit/clear acknowledgement fails until reload; same for local demo',()=>{
 for(const scoped of [false,true]){const s=fixture(),scope=scoped?context('alice'):{kind:'local-demo'},a=createHistoryStore(s,scope);a.load();a.save([item]);const store=createHistoryStore({getItem:k=>s.getItem(k),setItem(){}},scope);const base=store.load()[0];assert.throws(()=>store.save(editHistoryDraft([base],base,'Retained draft')),/confirmed/);assert.throws(()=>store.save([]),/Reload/);store.load();assert.throws(()=>store.save([]),/confirmed/);assert.equal(createHistoryStore(s,scope).load()[0].transcription,'Original');}
});
test('changed/denied readback and committed lost acknowledgement reconcile only through explicit reload',()=>{
 for(const mode of ['changed','denied','lost']){const s=fixture();let deny=false;const scope=context('alice');const a=createHistoryStore({getItem(k){if(deny)throw Error('denied');return s.getItem(k);},setItem(k,v){s.setItem(k,mode==='changed'?JSON.stringify({version:1,ownerUid:'alice',items:[{...item,transcription:'Intervening'}]}):v);if(mode==='denied')deny=true;if(mode==='lost')throw Error('lost');}},scope);a.load();assert.throws(()=>a.save([item]));assert.throws(()=>a.save([]));deny=false;assert.equal(a.load()[0].transcription,mode==='changed'?'Intervening':'Original');}
});
test('invalid scope/subject/current adapter rejects; encoded Unicode keys cannot alias another subject',()=>{
 const s=fixture();for(const scope of [null,{kind:'unknown'},context(''),context('a/b'),context('white space'),{kind:'verified',subject:'alice'}])assert.throws(()=>createHistoryStore(s,scope));for(const uid of ['owner-漢字','owner%2D漢字']){const a=createHistoryStore(s,context(uid));a.load();a.save([{...item,transcription:uid}]);}for(const uid of ['owner-漢字','owner%2D漢字'])assert.equal(createHistoryStore(s,context(uid)).load()[0].transcription,uid);
});
