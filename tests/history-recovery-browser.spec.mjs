// Prepared against the actual App. No browser executed in this environment.
import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
// Normal mounted journey companion only. Retained handler scheduling is covered by local App doubles.
for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`current intake ${viewport.width}px`,()=>{test.use({viewport});test('switch intake, replace file, cancel request, fresh retry and reopen saved transcript',async({page})=>{
 const calls=[];let release;
 await page.route('**/api/transcribe',r=>{calls.push('url');return r.fulfill({json:{success:true,title:'Unexpected URL',transcription:'Unexpected URL text'}});});
 await page.route('**/api/transcribe-file',async r=>{calls.push('file');if(calls.length===1){await new Promise(ok=>release=ok);await r.fulfill({json:{success:true,title:'Canceled fixture',transcription:'Late canceled text'}}).catch(()=>{});}else await r.fulfill({json:{success:true,title:'Current intake fixture',transcription:'Current intake text'}});});
 await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');await page.locator('#media-url-input').fill('https://example.test/unsubmitted');await page.getByRole('button',{name:'Direct Upload File',exact:true}).click();const bytes=Buffer.alloc(44);bytes.write('RIFF',0);bytes.write('WAVE',8);const file=page.locator('input[type=file]');await file.setInputFiles({name:'old.wav',mimeType:'audio/wav',buffer:bytes});await file.setInputFiles({name:'new.wav',mimeType:'audio/wav',buffer:bytes});await expect(page.getByText('new.wav',{exact:true})).toBeVisible();expect(calls).toEqual([]);
 await page.getByRole('button',{name:'Transcribe Audio File',exact:true}).click();await expect.poll(()=>!!release).toBe(true);await page.getByRole('button',{name:'Cancel transcription',exact:true}).click();release();await expect(page.getByText('new.wav',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Transcribe Audio File',exact:true}).focus();await page.keyboard.press('Enter');await expect(page.getByText('Current intake text',{exact:true})).toBeVisible();await expect(page.getByText('Late canceled text',{exact:true})).toHaveCount(0);expect(calls).toEqual(['file','file']);await page.reload();if(viewport.width<1024)await page.getByRole('button',{name:'Session Log',exact:true}).click();await page.getByRole('button',{name:'Open Current intake fixture',exact:true}).click();await expect(page.getByText('Current intake text',{exact:true})).toBeVisible();expect(calls).toEqual(['file','file']);
});});
const key='universal_transcription_history_v2';
const old={id:'old',title:'Saved fixture',url:'https://example.test/old',transcription:'Old saved text',timestamp:'12:00'};
for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`${viewport.width}px save/reload/clear`,()=>{
 test.use({viewport});
 async function start(page){
  await page.addInitScript(()=>{const set=Storage.prototype.setItem;window.historyWriteMode='ok';Storage.prototype.setItem=function(k,v){if(k==='universal_transcription_history_v2'){if(window.historyWriteMode==='drop')return;if(window.historyWriteMode==='lost'){set.call(this,k,v);throw Error('lost acknowledgement');}}return set.call(this,k,v);};});
  await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');await page.evaluate(({key,old})=>localStorage.setItem(key,JSON.stringify([old])),{key,old});await page.reload();
 }
 const transcript=async page=>{await page.locator('#media-url-input').fill('https://example.test/new');await page.getByRole('button',{name:'Transcribe Stream',exact:true}).click();};
 const recovery=page=>page.getByRole('region',{name:'Unsaved transcript recovery'});
 test('rejected replacement retains original upload; file read error is safe and retry saves once',async({page})=>{
  await page.addInitScript(()=>{const read=File.prototype.arrayBuffer;window.failFileRead=true;File.prototype.arrayBuffer=function(){if(window.failFileRead)return Promise.reject(Error('/private/customer/secret.wav'));return read.call(this);};});
  let calls=0;await page.route('**/api/transcribe-file',async r=>{calls++;await r.fulfill({json:{success:true,title:'Uploaded fixture',transcription:'Recovered upload'}});});await start(page);await page.getByRole('button',{name:'Direct Upload File',exact:true}).click();
  const bytes=Buffer.alloc(44);bytes.write('RIFF',0);bytes.write('WAVE',8);const input=page.locator('input[type=file]');await input.setInputFiles({name:'original.wav',mimeType:'audio/wav',buffer:bytes});await input.setInputFiles({name:'bad.exe',mimeType:'application/octet-stream',buffer:Buffer.from('invalid')});await expect(page.getByText('original.wav',{exact:true})).toBeVisible();
  await page.locator('form button[type=submit]').click();await expect(page.getByText(/selected file remains available/)).toBeVisible();await expect(page.getByText(/private\/customer/)).toHaveCount(0);expect(calls).toBe(0);await page.evaluate(()=>window.failFileRead=false);await page.locator('form button[type=submit]').click();await expect(page.getByText('Recovered upload',{exact:true})).toBeVisible();expect(calls).toBe(1);await page.reload();if(viewport.width<1024)await page.getByRole('button',{name:'Session Log',exact:true}).click();await expect(page.getByRole('button',{name:'Open Uploaded fixture',exact:true})).toBeVisible();
 });
 test('failed save → retained result → export → reload/save without new provider work → reopen/edit → confirmed clear',async({page})=>{
  let calls=0;await page.route('**/api/transcribe',async route=>{calls++;await route.fulfill({json:{success:true,title:'New fixture',transcription:'Retained new text'}});});await start(page);
  await page.evaluate(()=>window.historyWriteMode='drop');await transcript(page);await expect(recovery(page)).toBeVisible();await expect(page.getByText('Retained new text',{exact:true})).toBeVisible();
  await transcript(page);expect(calls).toBe(1);const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export TXT',exact:true}).click();expect((await download).suggestedFilename()).toMatch(/\.txt$/);
  await page.evaluate(()=>window.historyWriteMode='ok');await recovery(page).getByRole('button',{name:'Reload history',exact:true}).click();await recovery(page).getByRole('button',{name:'Save open transcript',exact:true}).click();await expect(recovery(page)).toHaveCount(0);expect(calls).toBe(1);
  await page.reload();if(viewport.width<1024)await page.getByRole('button',{name:'Session Log',exact:true}).click();await page.getByRole('button',{name:'Open New fixture',exact:true}).focus();await page.keyboard.press('Enter');
  await page.getByRole('button',{name:'Edit transcript',exact:true}).click();await page.getByLabel('Edit transcript',{exact:true}).fill('Reviewed new text');await page.getByRole('button',{name:'Save edits',exact:true}).click();
  if(viewport.width<1024)await page.getByRole('button',{name:'Session Log',exact:true}).click();const savedBeforeClear=await page.evaluate(key=>localStorage.getItem(key),key);page.once('dialog',dialog=>dialog.dismiss());await page.getByRole('button',{name:'Clear history and workspace',exact:true}).click();expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(savedBeforeClear);await page.getByRole('button',{name:'Open Saved fixture',exact:true}).click();if(viewport.width<1024)await page.getByRole('button',{name:'Session Log',exact:true}).click();page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Clear history and workspace',exact:true}).click();expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)).toEqual([]);
  await page.reload();await expect(page.getByText('Reviewed new text',{exact:true})).toHaveCount(0);expect(calls).toBe(1);
 });
 test('lost acknowledgement reload does not duplicate; failed clear/cancel retains workspace before deliberate clear retry',async({page})=>{
  let calls=0;await page.route('**/api/transcribe',async route=>{calls++;await route.fulfill({json:{success:true,title:'New fixture',transcription:'Retained new text'}});});await start(page);await page.evaluate(()=>window.historyWriteMode='lost');await transcript(page);await expect(recovery(page)).toBeVisible();await page.evaluate(()=>window.historyWriteMode='ok');await recovery(page).getByRole('button',{name:'Reload history',exact:true}).click();await expect(recovery(page)).toHaveCount(0);expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).length,key)).toBe(2);
  if(viewport.width<1024)await page.getByRole('button',{name:'Session Log',exact:true}).click();page.once('dialog',dialog=>dialog.dismiss());await page.getByRole('button',{name:'Clear history and workspace',exact:true}).click();expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).length,key)).toBe(2);
  await page.evaluate(()=>window.historyWriteMode='drop');page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Clear history and workspace',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'not confirmed saved'})).toBeVisible();expect(calls).toBe(1);
  await page.evaluate(()=>window.historyWriteMode='ok');await page.getByRole('button',{name:'Reload history',exact:true}).click();page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Clear history and workspace',exact:true}).click();await page.reload();expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)).toEqual([]);expect(calls).toBe(1);
 });
 test('normal/empty manual refresh, retained edit navigation and current history reopen',async({page})=>{
 await start(page);const history=async()=>{if(viewport.width<1024)await page.getByRole('button',{name:'Session Log',exact:true}).click();};await history();await page.evaluate(({key,old})=>localStorage.setItem(key,JSON.stringify([{...old,transcription:'Latest saved text'},{...old,id:'other',title:'Other fixture',transcription:'Other saved text'}])),{key,old});await page.getByRole('button',{name:'Refresh saved history',exact:true}).click();await page.getByRole('button',{name:'Open Saved fixture',exact:true}).click();await expect(page.getByText('Latest saved text',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Edit transcript',exact:true}).click();await page.getByLabel('Edit transcript',{exact:true}).fill('Retained edit');await history();await page.getByRole('button',{name:'Open Other fixture',exact:true}).click();await expect(page.getByLabel('Edit transcript',{exact:true})).toHaveValue('Retained edit');await expect(page.getByText('Save or cancel your edits before opening another transcript.',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Cancel edits',exact:true}).click();await history();await page.getByRole('button',{name:'Open Other fixture',exact:true}).click();await expect(page.getByText('Other saved text',{exact:true})).toBeVisible();await history();page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Clear history and workspace',exact:true}).click();await page.evaluate(({key,old})=>localStorage.setItem(key,JSON.stringify([old])),{key,old});await page.getByRole('button',{name:'Refresh saved history',exact:true}).click();await expect(page.getByRole('button',{name:'Open Saved fixture',exact:true})).toBeVisible();
 });
});

for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`summary ownership ${viewport.width}px`,()=>{test.use({viewport});test('switching history ignores old summary, fresh retry works, no-voice disables summary',async({page})=>{
 const rows=[old,{...old,id:'other',title:'Other fixture',transcription:'Other saved text'},{...old,id:'silent',title:'Silent fixture',transcription:'No voice activity detected in this recording.'}];let release,calls=0;
 await page.route('**/api/summarize',async route=>{calls++;if(calls===1){await new Promise(ok=>release=ok);await route.fulfill({json:{success:true,summary:'Stale summary'}}).catch(()=>{});}else await route.fulfill({json:{success:true,summary:'Current summary'}});});
 await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');await page.evaluate(({key,rows})=>localStorage.setItem(key,JSON.stringify(rows)),{key,rows});await page.reload();await page.getByRole('button',{name:'Open Saved fixture',exact:true}).click();await page.getByRole('button',{name:'Summarize with AI',exact:true}).click();await expect.poll(()=>!!release).toBe(true);await page.getByRole('button',{name:'Open Other fixture',exact:true}).click();release();await expect(page.getByText('Stale summary',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Summarize with AI',exact:true}).click();await expect(page.getByText('Current summary',{exact:true})).toBeVisible();expect(calls).toBe(2);await page.getByRole('button',{name:'Open Silent fixture',exact:true}).click();await expect(page.getByRole('button',{name:'Summarize with AI',exact:true})).toBeDisabled();
 });});


// Prepared normal dialog cancellation/save-only recovery; confirmation re-entry is local handler evidence.
for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`unsaved discard ${viewport.width}px`,()=>{test.use({viewport});test('cancel discard,save-only recovery then reload retains transcript without a second transcription',async({page})=>{
 await page.addInitScript(()=>{const set=Storage.prototype.setItem;window.dropUnsaved=true;Storage.prototype.setItem=function(k,v){if(k==='universal_transcription_history_v2'&&window.dropUnsaved)return;return set.call(this,k,v);};});let calls=0;await page.route('**/api/transcribe',route=>{calls++;return route.fulfill({json:{success:true,title:'Unsaved fixture',transcription:'Recovered fixture text'}});});await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');await page.evaluate(({key,old})=>{window.dropUnsaved=false;localStorage.setItem(key,JSON.stringify([old]));window.dropUnsaved=true;},{key,old});await page.reload();await page.locator('#media-url-input').fill('https://example.test/unsaved');await page.getByRole('button',{name:'Transcribe Stream',exact:true}).click();const region=page.getByRole('region',{name:'Unsaved transcript recovery'});await expect(region).toBeVisible();page.once('dialog',d=>d.dismiss());await region.getByRole('button',{name:'Discard unsaved transcript',exact:true}).click();await expect(region).toBeVisible();await page.evaluate(()=>window.dropUnsaved=false);await region.getByRole('button',{name:'Reload history',exact:true}).click();await region.getByRole('button',{name:'Save open transcript',exact:true}).click();await expect(region).toHaveCount(0);expect(calls).toBe(1);await page.reload();expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).length,key)).toBe(2);expect(calls).toBe(1);
});});

for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`${viewport.width}px safe summary retry`,()=>{test.use({viewport});test('network failure keeps saved transcript and prior summary; explicit retry replaces summary only',async({page})=>{
 let calls=0;await page.addInitScript(({key,old})=>localStorage.setItem(key,JSON.stringify([old])),{key,old});await page.route('**/api/summarize',route=>{calls++;return calls===2?route.abort('failed'):route.fulfill({json:{success:true,summary:calls===1?'Prior confirmed summary':'Recovered summary'}});});await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');if(viewport.width<1024)await page.getByRole('button',{name:'Session Log',exact:true}).click();await page.getByRole('button',{name:'Open Saved fixture',exact:true}).click();const summarize=page.getByRole('button',{name:'Summarize with AI',exact:true});await summarize.click();await expect(page.getByText('Prior confirmed summary',{exact:true})).toBeVisible();await summarize.click();await expect(page.getByText(/Summary was not completed/)).toBeVisible();await expect(page.getByText('Prior confirmed summary',{exact:true})).toBeVisible();await expect(page.getByText('Old saved text',{exact:true})).toBeVisible();expect(calls).toBe(2);await summarize.click();await expect(page.getByText('Recovered summary',{exact:true})).toBeVisible();await expect(page.getByText(/Summary was not completed/)).toHaveCount(0);expect(calls).toBe(3);await page.reload();if(viewport.width<1024)await page.getByRole('button',{name:'Session Log',exact:true}).click();await page.getByRole('button',{name:'Open Saved fixture',exact:true}).click();await expect(page.getByText('Old saved text',{exact:true})).toBeVisible();expect(calls).toBe(3);
});});

for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`summary stop ${viewport.width}px`,()=>{test.use({viewport});
 test('saved transcript → previous summary → stop pending replacement → explicit retry; late response cannot replace current result',async({page})=>{
  let calls=0,release;await page.route('**/api/summarize',async route=>{calls++;if(calls===2){await new Promise(r=>release=r);await route.fulfill({json:{success:true,summary:'Late canceled summary'}}).catch(()=>{});}else await route.fulfill({json:{success:true,summary:calls===1?'Prior confirmed summary':'Current retry summary'}});});
  try{await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');await page.evaluate(({key,old})=>localStorage.setItem(key,JSON.stringify([old])),{key,old});await page.reload();if(viewport.width<1024)await page.getByRole('button',{name:'Session Log',exact:true}).click();await page.getByRole('button',{name:'Open Saved fixture',exact:true}).click();await page.getByRole('button',{name:'Summarize with AI',exact:true}).click();await expect(page.getByText('Prior confirmed summary',{exact:true})).toBeVisible();const bytes=await page.evaluate(key=>localStorage.getItem(key),key);
   await page.getByRole('button',{name:'Summarize with AI',exact:true}).click();await expect.poll(()=>!!release).toBe(true);await page.getByRole('button',{name:'Stop summary',exact:true}).focus();await page.keyboard.press('Enter');await expect(page.getByRole('alert').filter({hasText:'Stopped waiting'})).toBeVisible();await expect(page.getByText('Old saved text',{exact:true})).toBeVisible();await expect(page.getByText('Prior confirmed summary',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Summarize with AI',exact:true}).click();await expect(page.getByText('Current retry summary',{exact:true})).toBeVisible();release();await expect(page.getByText('Late canceled summary',{exact:true})).toHaveCount(0);expect(calls).toBe(3);expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(bytes);
  }finally{release?.();}
 });
});

for (const viewport of [{width:1280,height:900}, {width:390,height:844}]) {
 test.describe(`history refresh retains current output ${viewport.width}px`, () => {
  test.use({viewport});
  test('same saved transcript keeps its summary; updated text requires a new summary', async ({page}) => {
   let requests = 0;
   await page.route('**/api/summarize', route => {
    requests++;
    return route.fulfill({json:{success:true, summary:requests === 1 ? 'Summary before refresh' : 'Summary of updated transcript'}});
   });
   await page.addInitScript(({key,old}) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([old]));
   }, {key,old});
   await page.goto(process.env.TRANSCRIBER_UI_URL || 'http://127.0.0.1:4173');
   const mobile = viewport.width < 1024;
   const openHistory = async () => {
    if (mobile) await page.getByRole('button', {name:'Session Log', exact:true}).click();
   };
   const refresh = async () => {
    await openHistory();
    const button = page.getByRole('button', {name:'Refresh saved history', exact:true});
    await button.focus();
    await page.keyboard.press('Enter');
    if (mobile) await page.getByRole('button', {name:'Workspace', exact:true}).click();
   };
   await openHistory();
   await page.getByRole('button', {name:'Open Saved fixture', exact:true}).click();
   const summarize = page.getByRole('button', {name:'Summarize with AI', exact:true});
   await summarize.click();
   await expect(page.getByText('Summary before refresh', {exact:true})).toBeVisible();

   await refresh();
   await expect(page.getByText('Summary before refresh', {exact:true})).toBeVisible();
   expect(requests).toBe(1);

   await page.evaluate(({key,old}) => {
    localStorage.setItem(key, JSON.stringify([{...old, transcription:'Edited elsewhere'}]));
   }, {key,old});
   await refresh();
   await expect(page.getByText('Edited elsewhere', {exact:true})).toBeVisible();
   await expect(page.getByText('Summary before refresh', {exact:true})).toHaveCount(0);
   expect(requests).toBe(1);
   await summarize.click();
   await expect(page.getByText('Summary of updated transcript', {exact:true})).toBeVisible();
   expect(requests).toBe(2);
  });
 });
}

for (const viewport of [{width:1280,height:900},{width:390,height:844}]) {
 test.describe(`Open transcript removed from history at ${viewport.width}px`, () => {
  test.use({viewport});
  test('retains a draft and export, then saves only after the unchanged row is restored', async ({page}) => {
   const other={...old,id:'other',title:'Other saved transcript',transcription:'Other transcript text'};
   const rows=[old,other];
   await page.addInitScript(({key,rows})=>{
    if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify(rows));
   },{key,rows});
   await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');
   const button=name=>page.getByRole('button',{name,exact:true});
   const showHistory=async()=>{if(viewport.width<1024)await button('Session Log').click();};
   const refresh=async()=>{
    await showHistory();
    await button('Refresh saved history').focus();
    await page.keyboard.press('Enter');
    if(viewport.width<1024)await button('Workspace').click();
   };

   await showHistory();
   await button('Open Saved fixture').click();
   await button('Edit transcript').click();
   const edit=page.getByLabel('Edit transcript',{exact:true});
   await edit.fill('Reviewed but unsaved text');
   await page.evaluate(({key,other})=>localStorage.setItem(key,JSON.stringify([other])),{key,other});
   await refresh();
   await expect(page.getByRole('status').filter({hasText:'no longer in saved history'})).toBeVisible();
   await expect(edit).toHaveValue('Reviewed but unsaved text');
   await expect(button('Save edits')).toBeDisabled();
   const download=page.waitForEvent('download');
   await button('Export TXT').click();
   const savedDownload=await download;
   expect(savedDownload.suggestedFilename()).toMatch(/_transcript\.txt$/);
   expect(await readFile(await savedDownload.path(),'utf8')).toContain('Old saved text');
   const draftDownload=page.waitForEvent('download');
   await button('Download draft TXT').focus();
   await page.keyboard.press('Enter');
   const draftFile=await draftDownload;
   expect(draftFile.suggestedFilename()).toMatch(/_draft\.txt$/);
   expect(await readFile(await draftFile.path(),'utf8')).toBe('Reviewed but unsaved text');
   expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)).toEqual([other]);

   await page.evaluate(({key,rows})=>localStorage.setItem(key,JSON.stringify(rows)),{key,rows});
   await refresh();
   await expect(page.getByText(/no longer in saved history/)).toHaveCount(0);
   await expect(edit).toHaveValue('Reviewed but unsaved text');
   await button('Save edits').click();
   await page.reload();
   await showHistory();
   await button('Open Saved fixture').click();
   await expect(page.getByText('Reviewed but unsaved text',{exact:true})).toBeVisible();
  });
 });
}

for (const viewport of [{width:1280,height:900},{width:390,height:844}]) {
 test.describe(`Protect the last open copy at ${viewport.width}px`, () => {
  test.use({viewport});
  test('export remains available until an explicit close allows switching transcripts', async ({page}) => {
   const other={...old,id:'other',title:'Other saved transcript',transcription:'Other transcript text'};
   await page.addInitScript(({key,rows})=>{
    if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify(rows));
   },{key,rows:[old,other]});
   await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');
   const button=name=>page.getByRole('button',{name,exact:true});
   const showHistory=async()=>{if(viewport.width<1024)await button('Session Log').click();};

   await showHistory();
   await button('Open Saved fixture').click();
   await page.evaluate(({key,other})=>localStorage.setItem(key,JSON.stringify([other])),{key,other});
   await showHistory();
   await button('Refresh saved history').click();
   await button('Open Other saved transcript').focus();
   await page.keyboard.press('Enter');
   await expect(page.getByText('Old saved text',{exact:true})).toBeVisible();
   await expect(page.getByRole('status').filter({hasText:'Close the open copy before'})).toBeVisible();

   const download=page.waitForEvent('download');
   await button('Export TXT').click();
   expect((await download).suggestedFilename()).toMatch(/\.txt$/);
   await button('Close open copy').focus();
   await page.keyboard.press('Enter');
   await expect(page.getByText('Old saved text',{exact:true})).toHaveCount(0);
   await showHistory();
   await button('Open Other saved transcript').click();
   await expect(page.getByText('Other transcript text',{exact:true})).toBeVisible();
   expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)).toEqual([other]);
  });
 });
}
