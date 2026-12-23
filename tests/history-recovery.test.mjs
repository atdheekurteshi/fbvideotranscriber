import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createHistoryStore,recoverHistoryItem,HISTORY_KEY} from '../.test-build/transcriptHistory.mjs';
const item=(id='old',transcription='Original')=>({id,title:'Fixture '+id,url:'https://example.test/'+id,transcription,timestamp:'12:00'});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
const code=(await build({entryPoints:[process.env.TRANSCRIBER_APP_SOURCE||new URL('../src/App.tsx',import.meta.url).pathname],bundle:true,write:false,format:'cjs',platform:'node',packages:'external',define:{'import.meta.url':JSON.stringify(import.meta.url)},plugins:[{name:'non-network-ui-boundary',setup(b){
 b.onLoad({filter:/\/src\/components\/AiStudioHub\.tsx$/},()=>({contents:'export default function Studio(){return null}',loader:'js'}));
 b.onLoad({filter:/\/src\/lib\/transcriptExport\.ts$/},()=>({contents:'export const exportFailure=()=>"Export failed",exportFilename=(_title,extension,kind="transcript")=>"fixture_"+kind+"."+extension,pdfFont=()=>{globalThis.__historyTest.fonts++;return globalThis.__historyTest.font.promise},transcriptPdf=()=>({save:()=>{globalThis.__historyTest.downloads++}}),downloadText=(text,filename)=>{globalThis.__historyTest.downloads++;globalThis.__historyTest.textDownloads.push({text,filename});};',loader:'js'}));
}}]})).outputFiles[0].text;

// Executes actual App handlers. Hook scheduling, child media/clipboard components and browser APIs
// are controlled doubles: this is not React/browser/native/accessibility acceptance.
function fixture(initialRows=[item()]){
 const data=new Map([[HISTORY_KEY,JSON.stringify(initialRows)]]),host={mode:'ok',calls:[],writes:0,downloads:0,textDownloads:[],fonts:0,confirm:true,font:deferred(),summary:deferred()};globalThis.__historyTest=host;
 const storage={getItem:k=>{if(host.mode==='read-denied')throw Error('read denied');return data.get(k)??null;},setItem(k,v){host.writes++;if(host.mode==='drop')return;if(host.mode==='denied')throw Error('quota');data.set(k,v);if(host.mode==='lost')throw Error('lost acknowledgement');}};
 globalThis.window={localStorage:storage,location:{href:'https://fixture.test/'},history:{replaceState(){}},confirm:()=>host.confirm};globalThis.document={title:'Fixture'};
 globalThis.fetch=async(path,init)=>{host.calls.push({path,init});return path==='/api/summarize'?host.summary.promise:Response.json({success:true,title:'New fixture',transcription:'Recovered text'});};
 let cursor=0,tree,closed=false,late=0;const slots=[],effects=[];
 const element=(type,props,...children)=>({type,props:{...props,children:children.flat(Infinity)}});
 const React={createElement:element,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],v=>{if(closed)late++;slots[i]=typeof v==='function'?v(slots[i]):v;}];},useRef(value){const i=cursor++;if(!(i in slots))slots[i]={current:value};return slots[i];},useEffect(fn,deps){const i=cursor++;if(!(i in slots)||deps.some((v,n)=>v!==slots[i].deps[n])){const old=slots[i];slots[i]={deps,cleanup:old?.cleanup};effects.push(()=>{old?.cleanup?.();slots[i].cleanup=fn();});}}};
 const mod={exports:{}};new Function('require','module','exports',code)(name=>name==='react'?React:name==='react/jsx-runtime'?{jsx:(t,p)=>element(t,p,p.children),jsxs:(t,p)=>element(t,p,p.children)}:name==='motion/react'?{motion:new Proxy({},{get:(_,k)=>'motion.'+String(k)}),AnimatePresence:'AnimatePresence'}:name==='lucide-react'?new Proxy({},{get:(_,k)=>String(k)}):assert.fail(name),mod,mod.exports);
 const nodes=n=>!n||typeof n!=='object'?[]:[n,...(n.props?.children??[]).flatMap(nodes)];const text=n=>typeof n==='string'?n:(n?.props?.children??[]).map(text).join('');
 const h={host,data,storage,render(){cursor=0;tree=mod.exports.default();effects.splice(0).forEach(fn=>fn());return tree;},find(fn){return nodes(tree).find(fn);},button(label){const n=this.find(n=>n.props?.['aria-label']===label||n.type==='button'&&text(n).trim()===label);assert.ok(n,label);return n.props;},text(){return text(tree);},async transcribe(){this.find(n=>n.type==='input'&&n.props.id==='media-url-input').props.onChange({target:{value:'https://example.test/new'}});this.render();await this.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});this.render();},reload(){this.button('Reload history').onClick();this.render();},get late(){return late;},unmount(){closed=true;for(const s of slots)s?.cleanup?.();}};
 h.render();h.render();return h;
}
function media(h,file){h.button('Direct Upload File').onClick();h.render();const target={files:file?[file]:[],value:'chosen'};h.find(n=>n.type==='input'&&n.props.type==='file').props.onChange({target});h.render();assert.equal(target.value,'');}
const wav=()=>{const bytes=new Uint8Array(44);bytes.set(new TextEncoder().encode('RIFF'));bytes.set(new TextEncoder().encode('WAVE'),8);return bytes.buffer;};
test('actual App exited URL/file submit starts no read, request, persistence or late UI',async()=>{for(const kind of ['url','file']){const h=fixture();let reads=0;if(kind==='url'){h.find(n=>n.props?.id==='media-url-input').props.onChange({target:{value:'https://example.test/exited'}});h.render();}else media(h,{name:'exited.wav',type:'audio/wav',size:44,arrayBuffer:async()=>{reads++;return wav();}});const submit=h.find(n=>n.type==='form').props.onSubmit,bytes=h.data.get(HISTORY_KEY);h.unmount();await submit({preventDefault(){}});assert.equal(h.host.calls.length,0,kind);assert.equal(reads,0,kind);assert.equal(h.host.writes,0,kind);assert.equal(h.data.get(HISTORY_KEY),bytes,kind);assert.equal(h.late,0,kind);}});
test('actual App replaced URL/file or intake tab rejects old submit before IO; current form still saves',async()=>{for(const kind of ['url','file','url-tab','file-tab']){const h=fixture();let oldReads=0,newReads=0;const upload=kind.startsWith('file');if(upload)media(h,{name:'old.wav',type:'audio/wav',size:44,arrayBuffer:async()=>{oldReads++;return wav();}});else{h.find(n=>n.props?.id==='media-url-input').props.onChange({target:{value:'https://example.test/old-input'}});h.render();}const submit=h.find(n=>n.type==='form').props.onSubmit,bytes=h.data.get(HISTORY_KEY);if(kind.endsWith('tab'))h.button(upload?'Paste Video URL':'Direct Upload File').onClick();else if(upload)h.find(n=>n.type==='input'&&n.props.type==='file').props.onChange({target:{files:[{name:'new.wav',type:'audio/wav',size:44,arrayBuffer:async()=>{newReads++;return wav();}}],value:'chosen'}});else h.find(n=>n.props?.id==='media-url-input').props.onChange({target:{value:'https://example.test/new-input'}});await submit({preventDefault(){}});h.render();assert.equal(h.host.calls.length,0,kind);assert.equal(oldReads,0,kind);assert.equal(h.host.writes,0,kind);assert.equal(h.data.get(HISTORY_KEY),bytes,kind);if(kind.endsWith('tab')){h.button(upload?'Direct Upload File':'Paste Video URL').onClick();h.render();}await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});h.render();assert.equal(h.host.calls.length,1,kind);assert.equal(createHistoryStore(h.storage).load().length,2,kind);if(kind==='url')assert.equal(JSON.parse(h.host.calls[0].init.body).url,'https://example.test/new-input');if(kind==='file'){assert.equal(oldReads,0);assert.equal(newReads,1);}h.unmount();}});
test('actual App consumed submit cannot restart canceled request before rerender; fresh retry owns new request',async()=>{const h=fixture();h.find(n=>n.props?.id==='media-url-input').props.onChange({target:{value:'https://example.test/retry'}});h.render();const submit=h.find(n=>n.type==='form').props.onSubmit,requests=[];globalThis.fetch=(path,init)=>{const d=deferred();requests.push({path,init,...d});return d.promise;};const first=submit({preventDefault(){}});await new Promise(r=>setImmediate(r));h.render();h.button('Cancel transcription').onClick();const replay=submit({preventDefault(){}});await new Promise(r=>setImmediate(r));const count=requests.length;for(const r of requests)r.resolve(Response.json({success:true,title:'Canceled',transcription:'Canceled'}));await Promise.all([first,replay]);assert.equal(count,1);h.render();const second=h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});await new Promise(r=>setImmediate(r));assert.equal(requests.length,2);assert.equal(requests[0].init.signal.aborted,true);assert.equal(requests[1].init.signal.aborted,false);for(const r of requests)r.resolve(Response.json({success:true,title:'Current retry',transcription:'Current retry text'}));await Promise.all([first,second]);h.render();assert.equal(createHistoryStore(h.storage).load().length,2);assert.match(h.text(),/Current retry text/);h.unmount();});
test('actual App rejected replacement and picker cancellation preserve original file and saved/open transcript',()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();media(h,{name:'original.wav',type:'audio/wav',size:44,arrayBuffer:async()=>wav()});const before=h.data.get(HISTORY_KEY);
 media(h,{name:'bad.exe',type:'application/octet-stream',size:44});assert.match(h.text(),/original.wav/);assert.match(h.text(),/Choose an MP3/);assert.match(h.text(),/Original/);assert.equal(h.host.calls.length,0);assert.equal(h.data.get(HISTORY_KEY),before);
 media(h,null);assert.match(h.text(),/original.wav/);assert.equal(h.host.writes,0);h.unmount();
});
test('actual App private file read failure retains input/result; explicit retry alone transcribes and saves',async()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();let broken=true;media(h,{name:'original.wav',type:'audio/wav',size:44,arrayBuffer:async()=>{if(broken)throw Error('/private/person/recording.wav secret');return wav();}});const before=h.data.get(HISTORY_KEY);
 await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});h.render();assert.match(h.text(),/selected file remains available/);assert.doesNotMatch(h.text(),/private\/person|secret/);assert.match(h.text(),/original.wav/);assert.match(h.text(),/Original/);assert.equal(h.host.calls.length,0);assert.equal(h.data.get(HISTORY_KEY),before);
 broken=false;await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});h.render();assert.equal(h.host.calls.length,1);assert.equal(h.host.calls[0].path,'/api/transcribe-file');assert.match(h.text(),/Recovered text/);assert.equal(createHistoryStore(h.storage).load().length,2);h.unmount();
});
test('actual App hostile error message accessor cannot escape recovery or strand pending intake',async()=>{
 const h=fixture();media(h,{name:'original.wav',type:'audio/wav',size:44,arrayBuffer:async()=>{throw {get message(){throw Error('private getter');}};}});
 await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});h.render();assert.match(h.text(),/selected file remains available/);assert.equal(h.host.calls.length,0);assert.equal(h.button('Clear history and workspace').disabled,false);h.unmount();
});
test('recovery never duplicates committed items or overwrites a same-ID conflict; full history cannot silently evict',()=>{
 const pending=item('new','Retained');assert.deepEqual(recoverHistoryItem([item()],pending),[pending,item()]);const saved=[pending,item()];assert.equal(recoverHistoryItem(saved,pending),saved);assert.throws(()=>recoverHistoryItem([item('new','External')],pending),/will not overwrite/);assert.throws(()=>recoverHistoryItem(Array.from({length:500},(_,n)=>item('row'+n)),pending));assert.equal(pending.transcription,'Retained');
});
test('actual App failed save retains visible result, blocks new URL/file/history/clear, reload then retries without another provider request',async()=>{
 const h=fixture();h.host.mode='drop';await h.transcribe();assert.match(h.text(),/saving is not confirmed/);assert.equal(h.host.calls.length,1);assert.equal(h.data.get(HISTORY_KEY),JSON.stringify([item()]));
 await h.transcribe();assert.equal(h.host.calls.length,1);h.button('Open Fixture old').onClick();h.render();assert.match(h.text(),/Recovered text/);assert.ok(h.button('Clear history and workspace').disabled);assert.ok(h.button('Save open transcript').disabled);
 h.button('Direct Upload File').onClick();h.render();await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});assert.equal(h.host.calls.length,1);
 h.host.mode='ok';h.reload();assert.equal(h.button('Save open transcript').disabled,false);h.button('Save open transcript').onClick();h.render();assert.equal(h.host.calls.length,1);assert.equal(JSON.parse(h.data.get(HISTORY_KEY)).length,2);assert.equal(createHistoryStore(h.storage).load()[0].transcription,'Recovered text');assert.match(h.text(),/No transcription was requested again/);h.unmount();
});
test('actual App lost acknowledgement reconciles on reload without duplicate save or retranscription',async()=>{
 const h=fixture();h.host.mode='lost';await h.transcribe();assert.match(h.text(),/saving is not confirmed/);const writes=h.host.writes;h.host.mode='ok';h.reload();assert.equal(h.host.writes,writes);assert.equal(h.host.calls.length,1);assert.equal(JSON.parse(h.data.get(HISTORY_KEY)).length,2);assert.match(h.text(),/already saved/);h.unmount();
});
test('actual App failed read or conflicting reloaded ID preserves unsaved text and all saved rows',async()=>{
 const h=fixture();h.host.mode='drop';await h.transcribe();h.host.mode='read-denied';h.reload();assert.match(h.text(),/could not be read/);assert.match(h.text(),/Recovered text/);h.host.mode='ok';h.data.set(HISTORY_KEY,JSON.stringify([{...item('other'),id:'unrelated'}]));h.reload();h.button('Save open transcript').onClick();h.render();assert.equal(JSON.parse(h.data.get(HISTORY_KEY))[1].id,'unrelated');h.unmount();
 const c=fixture();c.host.mode='lost';await c.transcribe();const rows=JSON.parse(c.data.get(HISTORY_KEY));rows[0].transcription='Other saved version';c.data.set(HISTORY_KEY,JSON.stringify(rows));c.host.mode='ok';c.reload();assert.match(c.text(),/Recovered text/);c.button('Save open transcript').onClick();c.render();assert.equal(JSON.parse(c.data.get(HISTORY_KEY))[0].transcription,'Other saved version');assert.match(c.text(),/without replacing saved history/);assert.equal(c.host.calls.length,1);c.unmount();
});
test('actual App explicit discard cancel retains result; confirm closes only the unsaved workspace and never writes history',async()=>{
 const h=fixture();h.host.mode='drop';await h.transcribe();const saved=h.data.get(HISTORY_KEY),writes=h.host.writes;h.host.confirm=false;h.button('Discard unsaved transcript').onClick();h.render();assert.match(h.text(),/Recovered text/);h.host.confirm=true;h.button('Discard unsaved transcript').onClick();h.render();assert.equal(h.data.get(HISTORY_KEY),saved);assert.equal(h.host.writes,writes);assert.doesNotMatch(h.text(),/Recovered text/);h.unmount();
});
test('actual App clear cancellation/failed acknowledgement retain open result; confirmed retry closes workspace and stale summary/PDF cannot publish',async()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();h.host.confirm=false;h.button('Clear history and workspace').onClick();h.render();assert.equal(h.host.writes,0);assert.match(h.text(),/Original/);
 h.host.confirm=true;h.host.mode='drop';h.button('Clear history and workspace').onClick();h.render();assert.match(h.text(),/Original/);assert.match(h.text(),/not confirmed saved/);h.host.mode='ok';h.reload();const summary=h.button('Summarize with AI').onClick();const pdf=h.button('Export PDF').onClick();h.render();const signal=h.host.calls.at(-1).init.signal;
 h.button('Clear history and workspace').onClick();h.render();assert.equal(signal.aborted,true);assert.deepEqual(createHistoryStore(h.storage).load(),[]);assert.doesNotMatch(h.text(),/Original/);assert.equal(h.find(n=>n.type==='input'&&n.props.id==='media-url-input').props.value,'');assert.match(h.text(),/Downloads, clipboard copies and previously sent data are unchanged/);
 h.host.summary.resolve(Response.json({summary:'Late summary'}));h.host.font.resolve({});await Promise.all([summary,pdf]);h.render();assert.equal(h.host.downloads,0);assert.doesNotMatch(h.text(),/Late summary/);h.unmount();
});
test('actual App full history retains result for export/discard without truncation; unmount aborts summary and rejects late feedback',async()=>{
 const h=fixture();h.data.set(HISTORY_KEY,JSON.stringify(Array.from({length:500},(_,n)=>item('row'+n))));h.button('Open Fixture old').onClick();h.render(); // Loaded cache differs from storage: write must fail safely.
 await h.transcribe();assert.match(h.text(),/saving is not confirmed/);h.reload();h.button('Save open transcript').onClick();h.render();assert.equal(JSON.parse(h.data.get(HISTORY_KEY)).length,500);assert.match(h.text(),/Recovered text/);assert.equal(h.host.calls.length,1);
 const summary=h.button('Summarize with AI').onClick();const signal=h.host.calls.at(-1).init.signal;h.unmount();assert.equal(signal.aborted,true);h.host.summary.resolve(Response.json({summary:'Late'}));await summary;assert.equal(h.late,0);
});
test('actual App clear with committed lost acknowledgement stays open until reload and explicitly confirmed clear',()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();h.host.mode='lost';h.button('Clear history and workspace').onClick();h.render();assert.equal(h.data.get(HISTORY_KEY),'[]');assert.match(h.text(),/Original/);assert.match(h.text(),/not confirmed saved/);h.host.mode='ok';h.reload();assert.match(h.text(),/Original/);h.button('Clear history and workspace').onClick();h.render();assert.doesNotMatch(h.text(),/Original/);assert.match(h.text(),/workspace closed/);h.unmount();
});
test('actual App reload confirms committed uncertain edit without rewriting or provider work',()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();h.button('Edit transcript').onClick();h.render();h.find(n=>n.type==='textarea'&&n.props.id==='transcript-edit').props.onChange({target:{value:'Exact edited version'}});h.render();h.host.mode='lost';h.button('Save edits').onClick();h.render();assert.match(h.text(),/not confirmed saved/);const writes=h.host.writes;h.host.mode='ok';h.reload();assert.equal(h.host.writes,writes);assert.equal(h.host.calls.length,0);assert.equal(h.find(n=>n.type==='textarea'&&n.props.id==='transcript-edit'),undefined);assert.match(h.text(),/matches your edit/);assert.equal(createHistoryStore(h.storage).load()[0].transcription,'Exact edited version');h.unmount();
});
test('actual App reload retains a newer local draft after uncertain earlier edit committed',()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();h.button('Edit transcript').onClick();h.render();const editor=()=>h.find(n=>n.type==='textarea'&&n.props.id==='transcript-edit');editor().props.onChange({target:{value:'Earlier intended edit'}});h.render();h.host.mode='lost';h.button('Save edits').onClick();h.render();editor().props.onChange({target:{value:'Newer unsaved draft'}});h.render();h.host.mode='ok';const writes=h.host.writes;h.reload();assert.equal(editor().props.value,'Newer unsaved draft');assert.equal(h.host.writes,writes);h.button('Save edits').onClick();h.render();assert.match(h.text(),/saved transcript changed/);assert.equal(editor().props.value,'Newer unsaved draft');assert.equal(createHistoryStore(h.storage).load()[0].transcription,'Earlier intended edit');h.unmount();
});
test('actual App uncertain edit metadata conflict stays open; cancel/reopen takes saved version',()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();h.button('Edit transcript').onClick();h.render();h.find(n=>n.type==='textarea'&&n.props.id==='transcript-edit').props.onChange({target:{value:'Edited'}});h.render();h.host.mode='lost';h.button('Save edits').onClick();h.render();const rows=JSON.parse(h.data.get(HISTORY_KEY));rows[0].title='Concurrent changed title';h.data.set(HISTORY_KEY,JSON.stringify(rows));h.host.mode='ok';const writes=h.host.writes;h.reload();assert.ok(h.find(n=>n.type==='textarea'&&n.props.id==='transcript-edit'));h.button('Save edits').onClick();h.render();assert.equal(h.host.writes,writes);assert.match(h.text(),/saved transcript changed/);h.button('Cancel edits').onClick();h.render();h.button('Edit transcript').onClick();h.render();assert.equal(h.find(n=>n.type==='textarea'&&n.props.id==='transcript-edit').props.value,'Edited');h.unmount();
});

test('actual App queued history row cannot reopen cleared data; current lookup uses reloaded transcript',()=>{const h=fixture(),old=h.button('Open Fixture old').onClick;h.button('Clear history and workspace').onClick();h.render();old();h.render();assert.doesNotMatch(h.text(),/Original/);assert.equal(h.data.get(HISTORY_KEY),'[]');h.data.set(HISTORY_KEY,JSON.stringify([item('old','Latest confirmed text')]));h.button('Refresh saved history').onClick();h.render();old();h.render();assert.match(h.text(),/Latest confirmed text/);h.unmount();const empty=fixture([]);empty.data.set(HISTORY_KEY,JSON.stringify([item()]));empty.button('Refresh saved history').onClick();empty.render();assert.ok(empty.button('Open Fixture old'));empty.unmount();});
test('actual App old history navigation respects current edit before rerender and cannot update exited view',()=>{const h=fixture([item(),item('other','Other transcript')]);const other=h.button('Open Fixture other').onClick;h.button('Open Fixture old').onClick();h.render();h.button('Edit transcript').onClick();other();h.render();assert.ok(h.find(n=>n.type==='textarea'&&n.props.id==='transcript-edit'));assert.match(h.text(),/Save or cancel your edits/);assert.match(h.text(),/Original/);h.unmount();other();assert.equal(h.late,0);});
test('actual App old Cancel cannot abort a newer transcription or update an exited view',async()=>{const h=fixture(),requests=[];globalThis.fetch=(path,init)=>{const d=deferred();requests.push({path,init,...d});return d.promise;};const start=()=>{h.find(n=>n.type==='input'&&n.props.id==='media-url-input').props.onChange({target:{value:'https://example.test/new'}});h.render();return h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});};const first=start();await new Promise(r=>setImmediate(r));h.render();const old=h.button('Cancel transcription').onClick;old();h.render();assert.equal(requests[0].init.signal.aborted,true);const second=start();await new Promise(r=>setImmediate(r));h.render();old();h.render();assert.equal(requests[1].init.signal.aborted,false);h.button('Cancel transcription').onClick();h.render();assert.equal(requests[1].init.signal.aborted,true);for(const r of requests)r.resolve(Response.json({success:true,title:'Late',transcription:'Late'}));await Promise.all([first,second]);h.unmount();old();assert.equal(h.late,0);});
test('actual App older editor field/Save/Cancel/Edit controls cannot alter a later transcript draft',()=>{
 const h=fixture([item(),item('other','Second saved text')]);h.button('Open Fixture old').onClick();h.render();const begin=h.button('Edit transcript').onClick;begin();h.render();const change=h.find(n=>n.props?.id==='transcript-edit').props.onChange,save=h.button('Save edits').onClick,cancel=h.button('Cancel edits').onClick;cancel();h.render();h.button('Open Fixture other').onClick();h.render();h.button('Edit transcript').onClick();h.render();h.find(n=>n.props?.id==='transcript-edit').props.onChange({target:{value:'Newer second draft'}});h.render();const before=h.data.get(HISTORY_KEY),writes=h.host.writes;change({target:{value:'Stale first text'}});save();cancel();begin();h.render();assert.equal(h.find(n=>n.props?.id==='transcript-edit').props.value,'Newer second draft');assert.equal(h.data.get(HISTORY_KEY),before);assert.equal(h.host.writes,writes);h.button('Save edits').onClick();h.render();assert.equal(createHistoryStore(h.storage).load().find(r=>r.id==='other').transcription,'Newer second draft');h.unmount();
});
test('actual App retained Save cannot commit older text; current editor permits successive typing before rerender',()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();h.button('Edit transcript').onClick();h.render();let field=h.find(n=>n.props?.id==='transcript-edit').props.onChange;field({target:{value:'Earlier edit'}});h.render();const oldSave=h.button('Save edits').onClick;field=h.find(n=>n.props?.id==='transcript-edit').props.onChange;field({target:{value:'Newer'}});field({target:{value:'Newer complete draft'}});h.render();const writes=h.host.writes;oldSave();h.render();assert.equal(h.host.writes,writes);assert.equal(h.find(n=>n.props?.id==='transcript-edit').props.value,'Newer complete draft');h.button('Save edits').onClick();h.render();assert.equal(createHistoryStore(h.storage).load()[0].transcription,'Newer complete draft');h.unmount();
});
test('actual App retained history refresh preserves the currently open source and draft; stale Clear cannot erase refreshed work',()=>{
 const h=fixture([item(),item('other','Second saved text')]);h.button('Open Fixture old').onClick();h.render();const reload=h.button('Refresh saved history').onClick,clear=h.button('Clear history and workspace').onClick;h.button('Open Fixture other').onClick();h.render();h.button('Edit transcript').onClick();h.render();h.find(n=>n.props?.id==='transcript-edit').props.onChange({target:{value:'Retained second draft'}});h.render();h.data.set(HISTORY_KEY,JSON.stringify([item('newer','Newer saved record'),item(),item('other','Second saved text')]));reload();h.render();assert.match(h.text(),/Second saved text/);assert.equal(h.find(n=>n.props?.id==='transcript-edit').props.value,'Retained second draft');h.button('Cancel edits').onClick();h.render();const bytes=h.data.get(HISTORY_KEY),writes=h.host.writes;clear();h.render();assert.equal(h.data.get(HISTORY_KEY),bytes);assert.equal(h.host.writes,writes);h.unmount();
});
test('actual App pending-result recovery controls cannot discard a newer result or act after exit',async()=>{
 const h=fixture();h.host.mode='drop';await h.transcribe();h.host.mode='ok';h.reload();const discard=h.button('Discard unsaved transcript').onClick,retry=h.button('Save open transcript').onClick;assert.equal(h.button('Save open transcript').disabled,false);discard();h.render();h.host.mode='drop';await h.transcribe();const bytes=h.data.get(HISTORY_KEY),writes=h.host.writes;discard();retry();h.render();assert.match(h.text(),/saving is not confirmed/);assert.match(h.text(),/Recovered text/);assert.equal(h.host.writes,writes);assert.equal(h.data.get(HISTORY_KEY),bytes);h.unmount();discard();retry();assert.equal(h.late,0);assert.equal(h.host.writes,writes);
});
test('actual App current editor input/Save/Cancel and queued Start reject exited view without state or storage changes',()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();const begin=h.button('Edit transcript').onClick;begin();h.render();const field=h.find(n=>n.props?.id==='transcript-edit').props.onChange,save=h.button('Save edits').onClick,cancel=h.button('Cancel edits').onClick,clear=h.button('Clear history and workspace').onClick;const bytes=h.data.get(HISTORY_KEY),writes=h.host.writes;h.unmount();field({target:{value:'Exited text'}});save();cancel();begin();clear();assert.equal(h.late,0);assert.equal(h.host.writes,writes);assert.equal(h.data.get(HISTORY_KEY),bytes);
});

test('actual App retained exports reject replaced, cleared and exited transcript; fresh current exports remain usable',async()=>{for(const transition of ['replace','clear','exit']){const h=fixture([item(),item('other','Second text')]);h.button('Open Fixture old').onClick();h.render();const txt=h.button('Export TXT').onClick,pdf=h.button('Export PDF').onClick;if(transition==='replace'){h.button('Open Fixture other').onClick();h.render();}else if(transition==='clear'){h.button('Clear history and workspace').onClick();h.render();}else h.unmount();const late=h.late;txt();const stale=pdf();h.host.font.resolve('fixture-font');await stale;assert.equal(h.host.downloads,0,transition);assert.equal(h.host.fonts,0,transition);assert.equal(h.late,late,transition);if(transition==='replace'){h.button('Export TXT').onClick();const fresh=h.button('Export PDF').onClick();h.host.font.resolve('fixture-font');await fresh;assert.equal(h.host.downloads,2);assert.equal(h.host.fonts,1);}if(transition!=='exit')h.unmount();}});
test('actual App retained PDF Cancel cannot cancel later retry or publish after exit',async()=>{const h=fixture();h.button('Open Fixture old').onClick();h.render();const first=h.button('Export PDF').onClick();h.render();const oldCancel=h.button('Cancel PDF preparation').onClick;oldCancel();h.render();const second=h.button('Export PDF').onClick();h.render();oldCancel();h.render();assert.ok(h.find(n=>n.type==='button'&&n.props.onClick===h.button('Cancel PDF preparation').onClick));h.host.font.resolve('fixture-font');await Promise.all([first,second]);assert.equal(h.host.downloads,1);h.unmount();const late=h.late;oldCancel();assert.equal(h.late,late);});

test('actual App retained summary actions reject replaced/cleared/exited source before network or UI; current summary works',async()=>{for(const transition of ['replace','clear','exit']){const h=fixture([item(),item('other','Second text')]);h.button('Open Fixture old').onClick();h.render();const old=h.button('Summarize with AI').onClick;if(transition==='replace'){h.button('Open Fixture other').onClick();h.render();}else if(transition==='clear'){h.button('Clear history and workspace').onClick();h.render();}else h.unmount();const count=h.host.calls.length,late=h.late;const task=old();h.host.summary.resolve(Response.json({success:true,summary:'Current source summary'}));await task;assert.equal(h.host.calls.length,count,transition);assert.equal(h.late,late,transition);if(transition==='replace'){await h.button('Summarize with AI').onClick();h.render();assert.equal(h.host.calls.length,count+1);assert.equal(JSON.parse(h.host.calls.at(-1).init.body).text,'Second text');assert.match(h.text(),/Current source summary/);}if(transition!=='exit')h.unmount();}});
test('actual App disabled no-voice result cannot dispatch summary even through retained handler',async()=>{const h=fixture([item('silent','No voice activity detected in this recording.')]);h.button('Open Fixture silent').onClick();h.render();const summary=h.button('Summarize with AI');assert.equal(summary.disabled,true);const task=summary.onClick();h.host.summary.resolve(Response.json({summary:'Unexpected summary'}));await task;h.render();assert.equal(h.host.calls.length,0);assert.doesNotMatch(h.text(),/Unexpected summary/);h.unmount();});

test('actual App retained clear cannot erase a newer workspace while history bytes remain the same',()=>{for(const change of ['open','input']){const h=fixture([item('old'),item('new','New original')]);h.button('Open Fixture old').onClick();h.render();const old=h.button('Clear history and workspace').onClick,before=h.data.get(HISTORY_KEY);let confirms=0;window.confirm=()=>{confirms++;return true;};if(change==='open'){h.button('Open Fixture new').onClick();h.render();}else{h.find(n=>n.type==='input'&&n.props.id==='media-url-input').props.onChange({target:{value:'https://example.test/new-input'}});h.render();}old();h.render();assert.equal(confirms,0);assert.equal(h.data.get(HISTORY_KEY),before);if(change==='open')assert.match(h.text(),/New original/);else assert.equal(h.find(n=>n.type==='input'&&n.props.id==='media-url-input').props.value,'https://example.test/new-input');assert.equal(h.host.writes,0);h.button('Clear history and workspace').onClick();h.render();assert.equal(confirms,1);assert.deepEqual(JSON.parse(h.data.get(HISTORY_KEY)),[]);h.unmount();}});
test('actual App clear rechecks workspace after confirmation and cancellation changes no saved data',()=>{const h=fixture([item('old'),item('new','New original')]);h.button('Open Fixture old').onClick();h.render();const before=h.data.get(HISTORY_KEY);window.confirm=()=>{h.button('Open Fixture new').onClick();h.render();return true;};h.button('Clear history and workspace').onClick();h.render();assert.equal(h.data.get(HISTORY_KEY),before);assert.equal(h.host.writes,0);assert.match(h.text(),/New original/);window.confirm=()=>false;h.button('Clear history and workspace').onClick();h.render();assert.equal(h.data.get(HISTORY_KEY),before);window.confirm=()=>true;h.button('Clear history and workspace').onClick();h.render();assert.deepEqual(JSON.parse(h.data.get(HISTORY_KEY)),[]);assert.match(h.text(),/workspace closed/);h.unmount();});


test('actual App unsaved discard rechecks mounted ownership after confirmation without late UI updates',async()=>{const h=fixture();h.host.mode='drop';await h.transcribe();const discard=h.button('Discard unsaved transcript').onClick,bytes=h.data.get(HISTORY_KEY),writes=h.host.writes;window.confirm=()=>{h.unmount();return true;};discard();assert.equal(h.late,0);assert.equal(h.data.get(HISTORY_KEY),bytes);assert.equal(h.host.writes,writes);});
test('actual App confirmation-time save invalidates discard; confirmed transcript stays open and cancel/fresh discard still work',async()=>{
 const h=fixture();h.host.mode='drop';await h.transcribe();h.host.mode='ok';h.reload();const discard=h.button('Discard unsaved transcript').onClick;window.confirm=()=>{h.button('Save open transcript').onClick();h.render();return true;};discard();h.render();assert.match(h.text(),/Recovered text/);assert.doesNotMatch(h.text(),/Unsaved transcript discarded/);assert.equal(createHistoryStore(h.storage).load().length,2);h.unmount();
 const fresh=fixture();fresh.host.mode='drop';await fresh.transcribe();const bytes=fresh.data.get(HISTORY_KEY),writes=fresh.host.writes;fresh.host.confirm=false;fresh.button('Discard unsaved transcript').onClick();fresh.render();assert.ok(fresh.button('Discard unsaved transcript'));fresh.host.confirm=true;fresh.button('Discard unsaved transcript').onClick();fresh.render();assert.match(fresh.text(),/Unsaved transcript discarded/);assert.equal(fresh.data.get(HISTORY_KEY),bytes);assert.equal(fresh.host.writes,writes);fresh.unmount();
});

test('actual summary transport failure hides private details, keeps prior summary/transcript and retries only explicitly',async()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();h.host.summary.resolve(Response.json({success:true,summary:'Prior confirmed summary'}));await h.button('Summarize with AI').onClick();h.render();const before=h.data.get(HISTORY_KEY);let requests=0;
 globalThis.fetch=async()=>{requests++;throw Error('/private/customer/recording.wav token=secret');};await h.button('Summarize with AI').onClick();h.render();assert.match(h.text(),/Summary was not completed/);assert.doesNotMatch(h.text(),/private\/customer|token=secret/);assert.match(h.text(),/Prior confirmed summary/);assert.match(h.text(),/Original/);assert.equal(h.data.get(HISTORY_KEY),before);assert.equal(requests,1);
 globalThis.fetch=async()=>{requests++;return Response.json({success:true,summary:'Fresh retry summary'});};await h.button('Summarize with AI').onClick();h.render();assert.match(h.text(),/Fresh retry summary/);assert.doesNotMatch(h.text(),/Summary was not completed/);assert.equal(requests,2);assert.equal(h.data.get(HISTORY_KEY),before);h.unmount();
});
test('actual summary recovery never reads arbitrary error message getter and remains retryable after null/hostile rejection',async()=>{
 for(const reason of [null,undefined,{get message(){assert.fail('private getter must never be read');}}]){
  const h=fixture();h.button('Open Fixture old').onClick();h.render();globalThis.fetch=async()=>{throw reason;};await h.button('Summarize with AI').onClick();h.render();assert.match(h.text(),/Summary was not completed/);assert.equal(h.button('Summarize with AI').disabled,false);
  globalThis.fetch=async()=>Response.json({success:true,summary:'Recovered safe summary'});await h.button('Summarize with AI').onClick();h.render();assert.match(h.text(),/Recovered safe summary/);h.unmount();
 }
});

test('actual App old editor input cannot overwrite newly reviewed text before save and history reload',()=>{
 const h=fixture([item(),item('other','Other retained text')]);h.button('Open Fixture old').onClick();h.render();h.button('Edit transcript').onClick();h.render();const editor=()=>h.find(n=>n.props?.id==='transcript-edit').props,old=editor().onChange;
 editor().onChange({target:{value:'Current reviewed text'}});h.render();old({target:{value:'Stale queued text'}});h.render();assert.equal(editor().value,'Current reviewed text');h.button('Save edits').onClick();h.render();assert.equal(createHistoryStore(h.storage).load()[0].transcription,'Current reviewed text');assert.equal(createHistoryStore(h.storage).load()[1].transcription,'Other retained text');h.button('Refresh saved history').onClick();h.render();assert.match(h.text(),/Current reviewed text/);assert.equal(h.host.calls.length,0);h.unmount();
});
test('actual App old editor input cannot roll back newer uncertain-save recovery draft; current input sequence and explicit reopen work',()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();h.button('Edit transcript').onClick();h.render();const editor=()=>h.find(n=>n.props?.id==='transcript-edit').props,old=editor().onChange;
 editor().onChange({target:{value:'Earlier committed edit'}});h.render();h.host.mode='lost';h.button('Save edits').onClick();h.render();const current=editor().onChange;current({target:{value:'Newer local'}});current({target:{value:'Newer complete draft'}});h.render();old({target:{value:'Original'}});h.render();assert.equal(editor().value,'Newer complete draft');h.host.mode='ok';const writes=h.host.writes;h.reload();assert.equal(editor().value,'Newer complete draft');assert.equal(h.host.writes,writes);h.button('Save edits').onClick();h.render();assert.match(h.text(),/saved transcript changed/);h.button('Cancel edits').onClick();h.render();h.button('Edit transcript').onClick();h.render();assert.equal(editor().value,'Earlier committed edit');editor().onChange({target:{value:'Explicitly reviewed final text'}});h.render();h.button('Save edits').onClick();h.render();assert.equal(createHistoryStore(h.storage).load()[0].transcription,'Explicitly reviewed final text');assert.equal(h.host.calls.length,0);h.unmount();
});

test('actual App stops pending summary, preserves previous result/history and only fresh retry can publish',async()=>{
 const h=fixture();h.button('Open Fixture old').onClick();h.render();h.host.summary.resolve(Response.json({success:true,summary:'Prior confirmed summary'}));await h.button('Summarize with AI').onClick();h.render();const bytes=h.data.get(HISTORY_KEY),requests=[];
 globalThis.fetch=(path,init)=>{const d=deferred();requests.push({path,init,...d});return d.promise;};
 try{const pending=h.button('Summarize with AI').onClick();h.render();const oldStop=h.button('Stop summary').onClick;oldStop();await pending;h.render();assert.match(h.text(),/Stopped waiting/);assert.match(h.text(),/Prior confirmed summary/);assert.match(h.text(),/Original/);assert.equal(requests[0].init.signal.aborted,true);assert.equal(h.data.get(HISTORY_KEY),bytes);
 const retry=h.button('Summarize with AI').onClick();h.render();oldStop();assert.equal(requests[1].init.signal.aborted,false);requests[0].resolve(Response.json({success:true,summary:'Retired canceled summary'}));await Promise.resolve();requests[1].resolve(Response.json({success:true,summary:'Current explicit retry summary'}));await retry;h.render();assert.match(h.text(),/Current explicit retry summary/);assert.doesNotMatch(h.text(),/Retired canceled summary/);assert.equal(requests.length,2);assert.equal(h.data.get(HISTORY_KEY),bytes);
 }finally{h.unmount();}
});
test('actual summary deadline bounds both response and body waits without late publication or history writes',async()=>{
 for(const phase of ['headers','body']){const h=fixture();h.button('Open Fixture old').onClick();h.render();h.host.summary.resolve(Response.json({success:true,summary:'Prior kept summary'}));await h.button('Summarize with AI').onClick();h.render();const bytes=h.data.get(HISTORY_KEY),gate=deferred(),timers=[],cleared=[];let signal;const oldSet=globalThis.setTimeout,oldClear=globalThis.clearTimeout;
 globalThis.setTimeout=(fn,ms,...args)=>ms===45000?(timers.push(fn),timers.length):oldSet(fn,ms,...args);globalThis.clearTimeout=id=>{if(typeof id==='number')cleared.push(id);else oldClear(id);};
 globalThis.fetch=(_path,init)=>{signal=init.signal;return phase==='headers'?gate.promise:Promise.resolve({ok:true,json:()=>gate.promise});};
 try{const pending=h.button('Summarize with AI').onClick();await Promise.resolve();await Promise.resolve();assert.equal(timers.length,1,'one shared request/body deadline');timers[0]();await pending;h.render();assert.match(h.text(),/Summary took too long/);assert.match(h.text(),/Prior kept summary/);assert.equal(signal.aborted,true);assert.equal(h.data.get(HISTORY_KEY),bytes);assert.equal(cleared.length,1);
 globalThis.fetch=async()=>Response.json({success:true,summary:'Explicit deadline retry'});await h.button('Summarize with AI').onClick();h.render();gate.resolve(phase==='headers'?Response.json({success:true,summary:'Late timed-out summary'}):{success:true,summary:'Late timed-out summary'});await Promise.resolve();await Promise.resolve();h.render();assert.match(h.text(),/Explicit deadline retry/);assert.doesNotMatch(h.text(),/Late timed-out summary/);assert.equal(h.data.get(HISTORY_KEY),bytes);
 }finally{globalThis.setTimeout=oldSet;globalThis.clearTimeout=oldClear;h.unmount();}}
});

test('actual App navigation/confirmed clear cancel concurrently pending summary/PDF and contain late completions without mixed output',async()=>{
 for(const transition of ['open','clear']){
  const h=fixture([item(),item('other','Second preserved text')]);h.button('Open Fixture old').onClick();h.render();const before=h.data.get(HISTORY_KEY),summary=h.button('Summarize with AI').onClick();h.render();const request=h.host.calls.at(-1);assert.equal(request.path,'/api/summarize');const pdf=h.button('Export PDF').onClick();h.render();assert.equal(h.host.fonts,1);
  h.button(transition==='open'?'Open Fixture other':'Clear history and workspace').onClick();h.render();assert.equal(request.init.signal.aborted,true);assert.equal(h.host.downloads,0);if(transition==='open'){assert.equal(h.data.get(HISTORY_KEY),before);assert.match(h.text(),/Second preserved text/);}else assert.deepEqual(JSON.parse(h.data.get(HISTORY_KEY)),[]);
  h.host.summary.resolve(Response.json({success:true,summary:'Retired summary must never publish'}));h.host.font.resolve('late-font');await Promise.all([summary,pdf]);h.render();assert.equal(h.host.downloads,0);assert.doesNotMatch(h.text(),/Retired summary must never publish/);if(transition==='open'){assert.match(h.text(),/Second preserved text/);assert.equal(h.data.get(HISTORY_KEY),before);h.button('Export TXT').onClick();assert.equal(h.host.downloads,1);h.host.summary=deferred();h.host.summary.resolve(Response.json({success:true,summary:'Fresh second transcript summary'}));await h.button('Summarize with AI').onClick();h.render();assert.match(h.text(),/Fresh second transcript summary/);assert.equal(JSON.parse(h.host.calls.at(-1).init.body).text,'Second preserved text');}else{assert.throws(()=>h.button('Export TXT'),/Export TXT/);assert.deepEqual(JSON.parse(h.data.get(HISTORY_KEY)),[]);}
  h.unmount();assert.equal(h.late,0);
 }
});

test('actual App uncertain edit recovery retires pending old summary/PDF on explicit history reload;fresh output uses reviewed source',async()=>{
 for(const mode of ['lost','drop']){
  const h=fixture([item(),item('other','Other preserved text')]);h.button('Open Fixture old').onClick();h.render();const summary=h.button('Summarize with AI').onClick();h.render();const oldRequest=h.host.calls.at(-1),pdf=h.button('Export PDF').onClick();h.render();assert.equal(h.host.fonts,1);h.button('Edit transcript').onClick();h.render();h.find(n=>n.props?.id==='transcript-edit').props.onChange({target:{value:'Reviewed edited source '+mode}});h.render();h.host.mode=mode;h.button('Save edits').onClick();h.render();assert.match(h.text(),/not confirmed saved/);assert.equal(h.find(n=>n.props?.id==='transcript-edit').props.value,'Reviewed edited source '+mode);assert.equal(h.host.downloads,0);assert.equal(oldRequest.init.signal.aborted,false,'old open snapshot stays current until explicit recovery');const writes=h.host.writes;h.host.mode='ok';h.reload();assert.equal(h.host.writes,writes);
  if(mode==='drop'){assert.equal(h.find(n=>n.props?.id==='transcript-edit').props.value,'Reviewed edited source '+mode);assert.equal(oldRequest.init.signal.aborted,true,'explicit reload replaces the open snapshot even if saved text is unchanged');h.button('Save edits').onClick();h.render();assert.equal(h.host.writes,writes+1);}else assert.equal(h.find(n=>n.props?.id==='transcript-edit'),undefined);
  assert.equal(oldRequest.init.signal.aborted,true);assert.equal(createHistoryStore(h.storage).load().find(r=>r.id==='old').transcription,'Reviewed edited source '+mode);assert.equal(createHistoryStore(h.storage).load().find(r=>r.id==='other').transcription,'Other preserved text');const committed=h.data.get(HISTORY_KEY);h.host.summary.resolve(Response.json({success:true,summary:'Retired pre-edit summary'}));h.host.font.resolve('late-pre-edit-font');await Promise.all([summary,pdf]);h.render();assert.equal(h.host.downloads,0);assert.doesNotMatch(h.text(),/Retired pre-edit summary/);assert.equal(h.data.get(HISTORY_KEY),committed);
  h.host.summary=deferred();h.host.summary.resolve(Response.json({success:true,summary:'Fresh reviewed-source summary'}));await h.button('Summarize with AI').onClick();h.render();assert.equal(JSON.parse(h.host.calls.at(-1).init.body).text,'Reviewed edited source '+mode);assert.match(h.text(),/Fresh reviewed-source summary/);h.button('Export TXT').onClick();await h.button('Export PDF').onClick();h.render();assert.equal(h.host.downloads,2);assert.equal(h.data.get(HISTORY_KEY),committed);h.button('Refresh saved history').onClick();h.render();assert.match(h.text(),/Reviewed edited source/);assert.equal(h.host.calls.length,2,'only explicit summaries,no retranscription');h.unmount();assert.equal(h.late,0);
 }
});

test('actual App file chooser has a native button and enters the existing selection, failure and reopen flow',async()=>{
 const h=fixture();
 h.button('Direct Upload File').onClick();
 h.render();
 const input=()=>h.find(n=>n.type==='input'&&n.props.type==='file').props;
 const chooser=h.button('Choose media file');
 assert.equal(chooser.type,'button');
 assert.equal(chooser['aria-describedby'],'media-file-help');
 assert.ok(h.find(n=>n.props?.id==='media-file-help'));
 let opened=0,reads=0;
 input().ref.current={click(){opened++;}};
 chooser.onClick();
 assert.equal(opened,1);
 assert.equal(h.host.calls.length,0);
 media(h,{name:'reviewed.wav',type:'audio/wav',size:44,arrayBuffer:async()=>{reads++;return wav();}});
 media(h,{name:'failed.exe',type:'application/octet-stream',size:44});
 assert.ok(h.find(n=>n.props?.role==='alert'&&n.props.id==='transcription-error'));
 assert.match(h.text(),/previously selected file is still selected/i);
 assert.match(h.text(),/reviewed.wav/);
 assert.equal(reads,0);
 assert.equal(h.host.writes,0);
 media(h,null);
 await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});
 h.render();
 assert.equal(reads,1);
 assert.equal(h.host.calls.length,1);
 assert.equal(JSON.parse(h.host.calls[0].init.body).filename,'reviewed.wav');
 const saved=createHistoryStore(h.storage).load();
 assert.equal(saved[0].transcription,'Recovered text');
 h.unmount();
 const reopened=fixture(saved);
 reopened.button('Open New fixture').onClick();
 reopened.render();
 assert.match(reopened.text(),/Recovered text/);
 assert.equal(reopened.host.calls.length,0);
 reopened.unmount();
});

test('file intake ownership rejects queued old selection, drop and reset after showing the new file',async()=>{
 const h=fixture();let reads=0;
 media(h,{name:'prior.wav',type:'audio/wav',size:44,arrayBuffer:async()=>{assert.fail('old file was read');}});
 const oldChoose=h.find(n=>n.type==='input'&&n.props.type==='file').props.onChange;
 const oldDrop=h.find(n=>typeof n.props?.onDrop==='function').props.onDrop;
 const oldReset=h.button('Reset File').onClick;
 media(h,{name:'current.wav',type:'audio/wav',size:44,arrayBuffer:async()=>{reads++;return wav();}});
 const late={name:'late.wav',type:'audio/wav',size:44,arrayBuffer:async()=>assert.fail('late file was read')};
 oldChoose({target:{files:[late],value:'chosen'}});
 oldDrop({preventDefault(){},stopPropagation(){},dataTransfer:{files:[late]}});
 oldReset();h.render();
 assert.match(h.text(),/current\.wav/);
 assert.doesNotMatch(h.text(),/late\.wav/);
 assert.equal(h.host.calls.length,0);
 await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});h.render();
 assert.equal(reads,1);
 assert.equal(JSON.parse(h.host.calls[0].init.body).filename,'current.wav');
 assert.equal(createHistoryStore(h.storage).load()[0].transcription,'Recovered text');
 h.unmount();const before=h.late;oldChoose({target:{files:[late],value:'chosen'}});oldReset();assert.equal(h.late,before);
});

test('file intake reset clears the invalid replacement message and blocks a queued submit',async()=>{
 const h=fixture();let reads=0;
 const file={name:'retry.wav',type:'audio/wav',size:44,arrayBuffer:async()=>{reads++;return wav();}};
 media(h,file);media(h,{name:'wrong.exe',type:'application/octet-stream',size:44});
 assert.match(h.text(),/previously selected file is still selected/);
 const queuedSubmit=h.find(n=>n.type==='form').props.onSubmit;
 h.button('Reset File').onClick();await queuedSubmit({preventDefault(){}});h.render();
 assert.doesNotMatch(h.text(),/previously selected file is still selected|retry\.wav/);
 assert.equal(h.button('Transcribe Audio File').disabled,true);
 assert.equal(h.host.calls.length,0);assert.equal(reads,0);assert.equal(h.host.writes,0);
 media(h,file);await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});h.render();
 assert.equal(reads,1);assert.equal(h.host.calls.length,1);assert.equal(createHistoryStore(h.storage).load().length,2);h.unmount();
});

test('unchanged transcript keeps its summary and in-progress PDF after history refresh', async () => {
 const h = fixture();
 try {
  h.button('Open Fixture old').onClick();
  h.render();
  h.host.summary.resolve(Response.json({success:true, summary:'Confirmed before refresh'}));
  await h.button('Summarize with AI').onClick();
  h.render();
  const pdf = h.button('Export PDF').onClick();
  h.render();

  // A change to another saved row is independent of the open transcript.
  const rows = [item(), item('other', 'Another tab saved this')];
  h.data.set(HISTORY_KEY, JSON.stringify(rows));
  h.button('Refresh saved history').onClick();
  h.render();
  assert.match(h.text(), /Confirmed before refresh/);
  assert.match(h.text(), /Preparing PDF/);
  assert.ok(h.button('Open Fixture other'));

  h.host.font.resolve('fixture-font');
  await pdf;
  h.render();
  assert.equal(h.host.downloads, 1);
  assert.equal(h.host.calls.length, 1);
  assert.equal(h.host.writes, 0);
  assert.deepEqual(createHistoryStore(h.storage).load(), rows);
 } finally {
  h.host.font.resolve('fixture-font');
  h.unmount();
 }
});

test('history refresh leaves a pending summary running until the open transcript changes', async () => {
 const h = fixture();
 try {
  h.button('Open Fixture old').onClick();
  h.render();
  const summary = h.button('Summarize with AI').onClick();
  h.render();
  const signal = h.host.calls[0].init.signal;

  h.button('Refresh saved history').onClick();
  h.render();
  assert.equal(signal.aborted, false);
  assert.ok(h.button('Stop summary'));

  const updated = [item('old', 'Reviewed in another tab')];
  h.data.set(HISTORY_KEY, JSON.stringify(updated));
  h.button('Refresh saved history').onClick();
  h.render();
  assert.equal(signal.aborted, true);
  assert.match(h.text(), /Reviewed in another tab/);
  h.host.summary.resolve(Response.json({success:true, summary:'Outdated summary'}));
  await summary;
  h.render();
  assert.doesNotMatch(h.text(), /Outdated summary/);
  assert.equal(h.host.calls.length, 1);
  assert.equal(h.host.writes, 0);
 } finally {
  h.unmount();
 }
});

test('refresh preserves a newly saved upload and its output without adding its filename to the open source label', async () => {
 const h = fixture();
 try {
  media(h, {name:'reviewed.wav', type:'audio/wav', size:44, arrayBuffer:async () => wav()});
  await h.find(node => node.type === 'form').props.onSubmit({preventDefault(){}});
  h.render();
  h.host.summary.resolve(Response.json({success:true, summary:'Confirmed upload summary'}));
  await h.button('Summarize with AI').onClick();
  h.render();
  const studioSource = () => h.find(node => node.props?.copyScope?.transcription === 'Recovered text').props.copyScope;
  const open = studioSource();
  assert.equal(open.urlUsed, 'Manual upload');
  const bytes = h.data.get(HISTORY_KEY);

  h.button('Refresh saved history').onClick();
  h.render();
  assert.equal(studioSource(), open);
  assert.match(h.text(), /Confirmed upload summary/);
  assert.equal(h.data.get(HISTORY_KEY), bytes);
  assert.equal(h.host.writes, 1);
  assert.deepEqual(h.host.calls.map(call => call.path), ['/api/transcribe-file', '/api/summarize']);
 } finally {
  h.unmount();
 }
});

test('refresh marks an open transcript missing from saved history and keeps its export available',()=>{
 const h=fixture([item(),item('other','Second saved text')]);
 h.button('Open Fixture old').onClick();
 h.render();
 h.data.set(HISTORY_KEY,JSON.stringify([item('other','Second saved text')]));
 h.button('Refresh saved history').onClick();
 h.render();

 assert.match(h.text(),/no longer in saved history/);
 assert.match(h.text(),/Original/);
 assert.equal(h.button('Edit transcript').disabled,true);
 h.button('Export TXT').onClick();
 assert.equal(h.host.downloads,1);
 assert.equal(h.host.writes,0);
 assert.equal(h.host.calls.length,0);
 h.button('Open Fixture other').onClick();
 h.render();
 assert.match(h.text(),/Close the open copy before/);
 assert.match(h.text(),/Original/);
 h.button('Close open copy').onClick();
 h.render();
 assert.equal(h.data.get(HISTORY_KEY),JSON.stringify([item('other','Second saved text')]));
 h.button('Open Fixture other').onClick();
 h.render();
 assert.doesNotMatch(h.text(),/no longer in saved history/);
 assert.equal(h.button('Edit transcript').disabled,false);
 h.unmount();
});

test('deleted history row leaves an edit draft available to copy and disables its save until it returns',()=>{
 const h=fixture([item(),item('other','Second saved text')]);
 h.button('Open Fixture old').onClick();
 h.render();
 h.button('Edit transcript').onClick();
 h.render();
 const field=()=>h.find(n=>n.props?.id==='transcript-edit').props;
 field().onChange({target:{value:'Retained edit draft'}});
 h.render();
 const earlierSave=h.button('Save edits').onClick;
 const remaining=JSON.stringify([item('other','Second saved text')]);
 h.data.set(HISTORY_KEY,remaining);
 h.button('Refresh saved history').onClick();
 h.render();

 assert.equal(field().value,'Retained edit draft');
 assert.equal(h.button('Save edits').disabled,true);
 assert.match(h.text(),/Download your draft before cancelling/);
 earlierSave();
 assert.equal(h.data.get(HISTORY_KEY),remaining);
 assert.equal(h.host.writes,0);
 h.data.set(HISTORY_KEY,JSON.stringify([item(),item('other','Second saved text')]));
 h.button('Refresh saved history').onClick();
 h.render();
 assert.doesNotMatch(h.text(),/no longer in saved history/);
 assert.equal(field().value,'Retained edit draft');
 assert.equal(h.button('Save edits').disabled,false);
 h.button('Save edits').onClick();
 h.render();
 assert.equal(h.host.writes,1);
 assert.equal(createHistoryStore(h.storage).load()[0].transcription,'Retained edit draft');
 assert.equal(h.host.calls.length,0);
 h.unmount();
});

test('the detached open copy prevents URL and file submissions until explicitly closed',async()=>{
 for(const kind of ['url','file']){
  const h=fixture();
  try{
   h.button('Open Fixture old').onClick();
   h.render();
   h.data.set(HISTORY_KEY,'[]');
   h.button('Refresh saved history').onClick();
   h.render();
   let reads=0;
   if(kind==='url'){
    h.find(n=>n.props?.id==='media-url-input').props.onChange({target:{value:'https://example.test/new'}});
    h.render();
   }else{
    media(h,{name:'new.wav',type:'audio/wav',size:44,arrayBuffer:async()=>{reads++;return wav();}});
   }
   const submit=()=>h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});
   await submit();
   h.render();
   assert.equal(reads,0,kind);
   assert.equal(h.host.calls.length,0,kind);
   assert.equal(h.host.writes,0,kind);
   assert.match(h.text(),/Original/);
   h.button('Close open copy').onClick();
   h.render();
   await submit();
   h.render();
   assert.equal(reads,kind==='file'?1:0,kind);
   assert.equal(h.host.calls.length,1,kind);
   assert.equal(h.host.writes,1,kind);
   assert.match(h.text(),/Recovered text/);
  }finally{h.unmount();}
 }
});

test('closing a detached copy cannot close a transcript whose saved row was just restored',()=>{
 const h=fixture();
 try{
  h.button('Open Fixture old').onClick();
  h.render();
  h.data.set(HISTORY_KEY,'[]');
  h.button('Refresh saved history').onClick();
  h.render();
  const staleClose=h.button('Close open copy').onClick;
  h.data.set(HISTORY_KEY,JSON.stringify([item()]));
  h.button('Refresh saved history').onClick();
  staleClose();
  h.render();
  assert.match(h.text(),/Original/);
  assert.equal(h.button('Edit transcript').disabled,false);
  assert.equal(h.host.writes,0);
 }finally{h.unmount();}
});


test('a detached transcript exports the current draft separately without changing saved history', () => {
 const h = fixture([item(),item('other','Other transcript')]);
 try {
  h.button('Open Fixture old').onClick();
  h.render();
  h.button('Edit transcript').onClick();
  h.render();
  const change = () => h.find(node => node.props?.id === 'transcript-edit').props.onChange;
  change()({target:{value:'An earlier draft'}});
  h.render();
  const staleDownload = h.button('Download draft TXT').onClick;
  const draft = '  Hëna\n中文 😀\n';
  change()({target:{value:draft}});
  staleDownload();
  assert.deepEqual(h.host.textDownloads,[]);

  const savedRows = JSON.stringify([item('other','Other transcript')]);
  h.data.set(HISTORY_KEY,savedRows);
  h.button('Refresh saved history').onClick();
  h.render();
  h.button('Export TXT').onClick();
  const downloadDraft = h.button('Download draft TXT').onClick;
  downloadDraft();
  assert.deepEqual(h.host.textDownloads,[
   {text:'Title: Fixture old\n\nOriginal',filename:'fixture_transcript.txt'},
   {text:draft,filename:'fixture_draft.txt'},
  ]);
  assert.equal(h.data.get(HISTORY_KEY),savedRows);
  assert.equal(h.host.writes,0);
  assert.equal(h.host.calls.length,0);

  h.button('Cancel edits').onClick();
  downloadDraft();
  assert.equal(h.host.downloads,2);
 } finally {
  h.unmount();
 }
});
