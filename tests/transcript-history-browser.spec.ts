import {test,expect} from '@playwright/test';
// Run on a host that permits Chromium. Uses only the built UI and local stubs.
for (const viewport of [{width:1280,height:900},{width:390,height:844}]) {
 test.describe(`${viewport.width}px`,()=>{
 test.use({viewport});
 test('saved transcript can be edited, exported and restored after reload',async({page})=>{
  await page.goto(process.env.TRANSCRIBER_UI_URL || 'http://127.0.0.1:4173');
  await page.evaluate(()=>localStorage.setItem('universal_transcription_history_v2',JSON.stringify([{id:'fixture',title:'Fixture meeting',transcription:'Original text',url:'https://example.test/video',timestamp:'12:00'}])));
  await page.reload();
  if(viewport.width<1000)await page.getByRole('button',{name:'Session Log',exact:true}).click();
  await page.getByRole('heading',{name:'Fixture meeting'}).click();
  await page.getByRole('button',{name:'Edit transcript',exact:true}).click();
  await page.getByLabel('Edit transcript',{exact:true}).fill('Reviewed transcript');
  await page.getByRole('button',{name:'Save edits',exact:true}).click();
  await expect(page.getByText('Reviewed transcript',{exact:true}).first()).toBeVisible();
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export TXT'}).click();expect((await download).suggestedFilename()).toContain('_transcript.txt');
  await page.reload();if(viewport.width<1000)await page.getByRole('button',{name:'Session Log',exact:true}).click();
  await page.getByRole('heading',{name:'Fixture meeting'}).click();await expect(page.getByText('Reviewed transcript',{exact:true}).first()).toBeVisible();
 });
 test('malformed saved history shows recovery without replacing it',async({page})=>{
  await page.goto(process.env.TRANSCRIBER_UI_URL || 'http://127.0.0.1:4173');await page.evaluate(()=>localStorage.setItem('universal_transcription_history_v2','{broken'));await page.reload();
  await expect(page.getByRole('alert')).toContainText('could not be read');await page.getByRole('button',{name:'Reload history',exact:true}).click();
  expect(await page.evaluate(()=>localStorage.getItem('universal_transcription_history_v2'))).toBe('{broken');
 });
 });
}
