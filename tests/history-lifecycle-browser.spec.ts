import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const key='universal_transcription_history_v2',original={id:'fixture',title:'Fixture meeting',transcription:'Original text',url:'https://example.test/video',timestamp:'12:00'};
for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`${viewport.width}px`,()=>{
 test.use({viewport});
 async function seed(page:any){await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');await page.evaluate(({key,original})=>localStorage.setItem(key,JSON.stringify([original])),{key,original});await page.reload();if(viewport.width<1000)await page.getByRole('button',{name:'Session Log',exact:true}).click();await page.getByRole('button',{name:'Open Fixture meeting',exact:true}).focus();await page.keyboard.press('Enter');}
 test('external change → failed edit → reload keeps draft and exports current saved version → reopen and retry',async({page})=>{
  await seed(page);await page.getByRole('button',{name:'Edit transcript',exact:true}).click();const draft=page.getByLabel('Edit transcript',{exact:true});await draft.fill('Retained draft');
  await page.evaluate(({key,original})=>localStorage.setItem(key,JSON.stringify([{...original,transcription:'External saved text'}])),{key,original});await page.getByRole('button',{name:'Save edits',exact:true}).click();await expect(page.getByRole('alert')).toContainText('not confirmed saved');await expect(draft).toHaveValue('Retained draft');
  await page.getByRole('button',{name:'Reload history',exact:true}).click();await expect(draft).toHaveValue('Retained draft');
  const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Export TXT',exact:true}).click();const download=await pending;expect(await readFile((await download.path())!,'utf8')).toContain('External saved text');
  await page.getByRole('button',{name:'Save edits',exact:true}).click();await expect(page.getByRole('alert')).toContainText('saved transcript changed');expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]')[0].transcription,key)).toBe('External saved text');
  await page.getByRole('button',{name:'Cancel edits',exact:true}).click();await page.getByRole('button',{name:'Edit transcript',exact:true}).click();await draft.fill('Reviewed new draft');await page.getByRole('button',{name:'Save edits',exact:true}).click();await page.reload();if(viewport.width<1000)await page.getByRole('button',{name:'Session Log',exact:true}).click();await page.getByRole('button',{name:'Open Fixture meeting',exact:true}).click();await expect(page.getByText('Reviewed new draft',{exact:true}).first()).toBeVisible();
 });
 test('pending transcription locks history selection/clear; failed request preserves saved transcript',async({page})=>{
  let release:any,started:any;const entered=new Promise(r=>started=r);
  await page.route('**/api/transcribe',async route=>{started();await new Promise<void>(r=>release=r);await route.fulfill({status:503,json:{success:false}});});
  await seed(page);await page.locator('#media-url-input').fill('https://example.test/new');await page.getByRole('button',{name:'Transcribe Stream',exact:true}).click();await entered;
  if(viewport.width<1000)await page.getByRole('button',{name:'Session Log',exact:true}).click();await expect(page.getByRole('button',{name:'Clear history and workspace',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Open Fixture meeting',exact:true})).toHaveAttribute('aria-disabled','true');
  release();await expect(page.getByRole('button',{name:'Clear history and workspace',exact:true})).toBeEnabled();expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]')[0].transcription,key)).toBe('Original text');
 });

});
