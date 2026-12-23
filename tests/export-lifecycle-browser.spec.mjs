import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`${viewport.width}px`,()=>{
 test.use({viewport});
 test('saved transcript → pending PDF cancel → TXT → explicit PDF retry',async({page})=>{
  let release,started,downloads=0;
  page.on('download',()=>downloads++);
  await page.route('**/api/transcribe',route=>route.fulfill({json:{success:true,title:'Saved fixture',transcription:'Exact saved text',detectedLanguage:'English'}}));
  await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');
  await page.locator('#media-url-input').fill('https://example.test/fixture');await page.getByRole('button',{name:'Transcribe Stream',exact:true}).click();await expect(page.getByText('Exact saved text',{exact:true}).first()).toBeVisible();
  await page.getByRole('button',{name:'Edit transcript',exact:true}).click();await page.getByLabel('Edit transcript',{exact:true}).fill('UNSAVED DRAFT');
  const savedText=page.waitForEvent('download');await page.getByRole('button',{name:'Export TXT',exact:true}).click();const savedDownload=await savedText;const savedBytes=await readFile(await savedDownload.path(),'utf8');expect(savedBytes).toContain('Exact saved text');expect(savedBytes).not.toContain('UNSAVED DRAFT');await page.getByRole('button',{name:'Cancel edits',exact:true}).click();
  await page.route('**/DejaVuSans*',async route=>{started();await new Promise(r=>release=r);await route.continue().catch(()=>{});});
  const pending=new Promise(r=>started=r);await page.getByRole('button',{name:'Export PDF',exact:true}).click();await pending;await expect(page.getByRole('button',{name:'Export PDF',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Cancel PDF preparation',exact:true}).click();await expect(page.getByRole('button',{name:'Export PDF',exact:true})).toBeEnabled();release();await page.unroute('**/DejaVuSans*');expect(downloads).toBe(1);
  const text=page.waitForEvent('download');await page.getByRole('button',{name:'Export TXT',exact:true}).click();expect((await text).suggestedFilename()).toMatch(/\.txt$/);
  const pdf=page.waitForEvent('download');await page.getByRole('button',{name:'Export PDF',exact:true}).click();expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
 });
 test('clear workspace during PDF preparation suppresses late handoff; fresh transcription exports',async({page})=>{
 let release,started;let downloads=0;page.on('download',()=>downloads++);
 await page.route('**/api/transcribe',route=>route.fulfill({json:{success:true,title:'Clear fixture',transcription:'Clear saved text',detectedLanguage:'English'}}));
 await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');await page.locator('#media-url-input').fill('https://example.test/clear');await page.getByRole('button',{name:'Transcribe Stream',exact:true}).click();await expect(page.getByRole('button',{name:'Export PDF',exact:true})).toBeVisible();
 await page.route('**/DejaVuSans*',async route=>{started();await new Promise(r=>release=r);await route.continue().catch(()=>{});});const pending=new Promise(r=>started=r);await page.getByRole('button',{name:'Export PDF',exact:true}).click();await pending;page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Clear history and workspace',exact:true}).click();await expect(page.getByRole('button',{name:'Export PDF',exact:true})).toHaveCount(0);release();await page.unroute('**/DejaVuSans*');expect(downloads).toBe(0);
 await page.locator('#media-url-input').fill('https://example.test/fresh');await page.getByRole('button',{name:'Transcribe Stream',exact:true}).click();const next=page.waitForEvent('download');await page.getByRole('button',{name:'Export TXT',exact:true}).click();expect((await next).suggestedFilename()).toMatch(/\.txt$/);
 });
});
