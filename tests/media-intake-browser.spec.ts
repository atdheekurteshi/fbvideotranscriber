import {readFile} from 'node:fs/promises';
import {test,expect} from '@playwright/test';
function wav(){const b=Buffer.alloc(52);b.write('RIFF');b.writeUInt32LE(44,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(8,40);return b;}
// Actual built UI, local API stubs; run only where Chromium is permitted.
for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`${viewport.width}px`,()=>{
 test.use({viewport});
 test('renamed text is blocked before upload; original WAV failure retains selection and explicit retry saves',async({page})=>{
  let attempts=0;await page.route('**/api/transcribe-file',async route=>{attempts++;const body=route.request().postDataJSON();expect(Buffer.from(body.fileBytes,'base64')).toEqual(wav());expect(body.mimeType).toBe('audio/wav');await route.fulfill({status:attempts===1?503:200,contentType:'application/json',body:JSON.stringify(attempts===1?{success:false}:{success:true,title:'fixture.wav',transcription:'Injected media transcript'})});});
  await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');await page.getByRole('button',{name:'Direct Upload File',exact:true}).click();
  await page.locator('input[type=file]').setInputFiles({name:'renamed.wav',mimeType:'audio/wav',buffer:Buffer.from('not audio')});await page.getByRole('button',{name:'Transcribe Audio File',exact:true}).click();await expect(page.getByText('The file does not have a supported media header.',{exact:false})).toBeVisible();expect(attempts).toBe(0);
  await page.locator('input[type=file]').setInputFiles({name:'fixture.wav',mimeType:'audio/wav',buffer:wav()});await page.getByRole('button',{name:'Transcribe Audio File',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'Your selected file remains available'})).toBeVisible();await expect(page.getByText('fixture.wav',{exact:true}).first()).toBeVisible();expect(attempts).toBe(1);
  await page.getByRole('button',{name:'Transcribe Audio File',exact:true}).click();await expect(page.getByText('Injected media transcript',{exact:true}).first()).toBeVisible();expect(attempts).toBe(2);expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('universal_transcription_history_v2')||'[]')[0].transcription)).toBe('Injected media transcript');
 });
 test('keyboard opens file picker and a rejected replacement announces the retained file',async({page})=>{
  let calls=0;
  await page.route('**/api/transcribe-file',route=>{
   calls++;
   const body=route.request().postDataJSON();
   expect(body.filename).toBe('keyboard.wav');
   expect(Buffer.from(body.fileBytes,'base64')).toEqual(wav());
   return route.fulfill({json:{success:true,title:'Keyboard fixture',transcription:'Keyboard fixture text'}});
  });
  await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');
  await page.getByRole('button',{name:'Direct Upload File',exact:true}).click();
  const choose=page.getByRole('button',{name:'Choose media file',exact:true});
  await choose.focus();
  await expect(choose).toBeFocused();
  const picker=page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await picker).setFiles({name:'keyboard.wav',mimeType:'audio/wav',buffer:wav()});
  await expect(page.getByRole('status').filter({hasText:'Selected file: keyboard.wav'})).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({name:'document.exe',mimeType:'application/octet-stream',buffer:Buffer.from('bad')});
  await expect(page.getByRole('alert')).toContainText('The previously selected file is still selected.');
  await expect(page.getByRole('status').filter({hasText:'Selected file: keyboard.wav'})).toBeVisible();
  expect(calls).toBe(0);
  await page.getByRole('button',{name:'Reset File',exact:true}).press('Enter');
  await expect(page.getByRole('alert').filter({hasText:'The previously selected file is still selected.'})).toHaveCount(0);
  await expect(page.getByRole('status').filter({hasText:'Selected file: keyboard.wav'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Transcribe Audio File',exact:true})).toBeDisabled();
  expect(calls).toBe(0);
  const retry=page.waitForEvent('filechooser');
  await choose.press('Enter');
  await (await retry).setFiles({name:'keyboard.wav',mimeType:'audio/wav',buffer:wav()});
  await expect(page.getByRole('status').filter({hasText:'Selected file: keyboard.wav'})).toBeVisible();
  await page.getByRole('button',{name:'Transcribe Audio File',exact:true}).press('Enter');
  await expect(page.getByText('Keyboard fixture text',{exact:true}).first()).toBeVisible();
  expect(calls).toBe(1);
  await page.reload();
  if(viewport.width<1024) await page.getByRole('button',{name:'Session Log',exact:true}).click();
  await page.getByRole('button',{name:'Open Keyboard fixture',exact:true}).click();
  await expect(page.getByText('Keyboard fixture text',{exact:true}).first()).toBeVisible();
  expect(calls).toBe(1);
 });
});

for (const viewport of [{width:1280,height:900}, {width:390,height:844}]) {
 test.describe(`fragmented MP4 upload at ${viewport.width}px`, () => {
  test.use({viewport});
  test('a supported MP4 reaches local retry and saved history', async ({page}) => {
   const name = 'fragmented-iso6.mp4';
   const bytes = await readFile(new URL('./fixtures/'+name, import.meta.url));
   let attempts = 0;
   await page.route('**/api/transcribe-file', async route => {
    attempts++;
    const body = route.request().postDataJSON();
    expect(body.filename).toBe(name);
    expect(body.mimeType).toBe('video/mp4');
    expect(Buffer.from(body.fileBytes,'base64')).toEqual(bytes);
    if (attempts === 1) {
     await route.fulfill({status:503,json:{success:false}});
    } else {
     await route.fulfill({json:{success:true,title:name,transcription:'Synthetic fragmented clip transcript'}});
    }
   });
   await page.goto(process.env.TRANSCRIBER_UI_URL || 'http://127.0.0.1:4173');
   const button = (name:string) => page.getByRole('button',{name,exact:true});
   await button('Direct Upload File').click();
   await page.locator('input[type=file]').setInputFiles({name,mimeType:'video/mp4',buffer:bytes});
   await button('Transcribe Audio File').click();
   await expect(page.getByRole('alert').filter({hasText:'Your selected file remains available'})).toBeVisible();
   await expect(page.getByText(name,{exact:true}).first()).toBeVisible();
   await button('Transcribe Audio File').click();
   await expect(page.getByText('Synthetic fragmented clip transcript',{exact:true}).first()).toBeVisible();
   expect(attempts).toBe(2);
   await page.reload();
   const saved = await page.evaluate(()=>JSON.parse(localStorage.getItem('universal_transcription_history_v2')||'[]'));
   expect(saved[0].transcription).toBe('Synthetic fragmented clip transcript');
  });
 });
}


for (const viewport of [{width:1280,height:900},{width:390,height:844}]) {
 test.describe(`local file read retry at ${viewport.width}px`, () => {
  test.use({viewport});
  test('a stalled read preserves the selection and a complete retry saves one transcript', async ({page}) => {
   test.setTimeout(45_000);
   await page.addInitScript(() => {
    const read = File.prototype.arrayBuffer;
    let firstRead = true;
    File.prototype.arrayBuffer = function () {
     if (firstRead && this.name === 'retry.wav') {
      firstRead = false;
      return new Promise<ArrayBuffer>(() => {});
     }
     return read.call(this);
    };
   });
   let uploads = 0;
   await page.route('**/api/transcribe-file', route => {
    uploads++;
    expect(route.request().postDataJSON().filename).toBe('retry.wav');
    return route.fulfill({json:{success:true,title:'Retry fixture',transcription:'Completed on retry'}});
   });
   await page.goto(process.env.TRANSCRIBER_UI_URL || 'http://127.0.0.1:4173');
   await page.getByRole('button',{name:'Direct Upload File',exact:true}).click();
   await page.locator('input[type=file]').setInputFiles({name:'retry.wav',mimeType:'audio/wav',buffer:wav()});
   const submit = page.getByRole('button',{name:'Transcribe Audio File',exact:true});
   await submit.click();
   await expect(page.getByRole('alert')).toContainText('The selected file took too long to read',{timeout:35_000});
   await expect(page.getByRole('status').filter({hasText:'Selected file: retry.wav'})).toBeVisible();
   expect(uploads).toBe(0);
   await submit.press('Enter');
   await expect(page.getByText('Completed on retry',{exact:true}).first()).toBeVisible();
   expect(uploads).toBe(1);
   const saved: {transcription:string}[] = await page.evaluate(() => JSON.parse(localStorage.getItem('universal_transcription_history_v2') || '[]'));
   expect(saved.filter(item => item.transcription === 'Completed on retry')).toHaveLength(1);
  });
 });
}


for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
 test.describe(`stalled transcription response at ${viewport.width}px`,()=>{
  test.use({viewport});
  test('a timed-out upload preserves the input and previous transcript until explicit retry',async({page})=>{
   await page.clock.install();
   let uploads=0;
   let releaseHeaders:()=>void=()=>{};
   const stalled=new Promise<void>(resolve=>{releaseHeaders=resolve;});
   await page.route('**/api/transcribe-file',async route=>{
    const attempt=++uploads;
    if(attempt===2)await stalled;
    const transcription=attempt===1?'Previous saved transcript':attempt===2?'Late ignored transcript':'Completed after explicit retry';
    await route.fulfill({json:{success:true,title:`Result ${attempt}`,transcription}}).catch(()=>{
     // The browser can close the timed-out request before the fixture responds.
    });
   });
   await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');
   await page.getByRole('button',{name:'Direct Upload File',exact:true}).click();
   const file=page.locator('input[type=file]');
   const submit=page.getByRole('button',{name:'Transcribe Audio File',exact:true});
   const select=(name:string)=>file.setInputFiles({name,mimeType:'audio/wav',buffer:wav()});
   await select('previous.wav');
   await submit.click();
   await expect(page.getByText('Previous saved transcript',{exact:true}).first()).toBeVisible();
   await select('retry.wav');
   await submit.press('Enter');
   await expect.poll(()=>uploads).toBe(2);
   await page.clock.fastForward(180_001);
   await expect(page.getByRole('alert')).toContainText('Transcription took too long to respond.');
   await expect(page.getByRole('status').filter({hasText:'Selected file: retry.wav'})).toBeVisible();
   await expect(page.getByText('Previous saved transcript',{exact:true}).first()).toBeVisible();
   expect(uploads).toBe(2);
   await submit.click();
   releaseHeaders();
   await expect(page.getByText('Completed after explicit retry',{exact:true}).first()).toBeVisible();
   await page.reload();
   const saved:{transcription:string}[]=await page.evaluate(()=>JSON.parse(localStorage.getItem('universal_transcription_history_v2')||'[]'));
   expect(saved.filter(item=>item.transcription==='Completed after explicit retry')).toHaveLength(1);
   expect(saved.some(item=>item.transcription==='Late ignored transcript')).toBe(false);
   expect(uploads).toBe(3);
  });
 });
}
