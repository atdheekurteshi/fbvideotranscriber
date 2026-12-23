// Real App local-demo path, prepared only; no browser or account acceptance claimed.
import {test,expect} from '@playwright/test';
const key='universal_transcription_history_v2';
for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`${viewport.width}px history boundary`,()=>{
 test.use({viewport});
 test('local-only disclosure, silently failed edit retained, explicit reload/retry and reopen',async({page})=>{
  await page.addInitScript(()=>{const set=Storage.prototype.setItem;window.dropHistoryWrite=false;Storage.prototype.setItem=function(k,v){if(k==='universal_transcription_history_v2'&&window.dropHistoryWrite)return;return set.call(this,k,v);};});
  await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');await page.evaluate(key=>localStorage.setItem(key,JSON.stringify([{id:'fixture',url:'local fixture',title:'Saved fixture',transcription:'Original',timestamp:'12:00'}])),key);await page.reload();
  if(viewport.width<1024)await page.getByRole('button',{name:'Session Log',exact:true}).click();await expect(page.getByText('Local demo history',{exact:true})).toBeVisible();await expect(page.getByText('History is stored in this browser and shared with anyone using it. No sign-in, private account history or account sync is connected.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Open Saved fixture',exact:true}).click();await page.getByRole('button',{name:'Edit transcript',exact:true}).click();await page.getByRole('textbox',{name:'Edit transcript',exact:true}).fill('Retained draft');await page.evaluate(()=>window.dropHistoryWrite=true);await page.getByRole('button',{name:'Save edits',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'History was not confirmed saved'})).toBeVisible();await expect(page.getByRole('textbox',{name:'Edit transcript',exact:true})).toHaveValue('Retained draft');expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key))[0].transcription,key)).toBe('Original');
  await page.evaluate(()=>window.dropHistoryWrite=false);await page.getByRole('button',{name:'Reload history',exact:true}).click();await page.getByRole('button',{name:'Save edits',exact:true}).click();await expect(page.getByRole('textbox',{name:'Edit transcript',exact:true})).toHaveCount(0);await page.reload();expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key))[0].transcription,key)).toBe('Retained draft');
 });
});
