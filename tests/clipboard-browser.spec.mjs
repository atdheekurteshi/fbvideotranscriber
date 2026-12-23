import {test,expect} from '@playwright/test';
for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`${viewport.width}px`,()=>{
 test.use({viewport});
 test('copy error → pending confirmation → source replacement suppresses stale feedback/duplicate write → retry',async({page})=>{
  await page.addInitScript(()=>{window.copyFixture={mode:'fail',calls:[],release:null};Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText(text){window.copyFixture.calls.push(text);if(window.copyFixture.mode==='fail')return Promise.reject(Error('denied'));if(window.copyFixture.mode==='pending')return new Promise(resolve=>window.copyFixture.release=resolve);return Promise.resolve();}}});});
  let text='Saved first';await page.route('**/api/transcribe',route=>route.fulfill({json:{success:true,title:'Fixture',transcription:text}}));await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');
  const transcribe=async url=>{await page.locator('#media-url-input').fill(url);await page.getByRole('button',{name:'Transcribe Stream',exact:true}).click();await expect(page.getByText(text,{exact:true}).first()).toBeVisible();};
  await transcribe('https://example.test/first');await page.getByRole('button',{name:'Copy Text',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Copy was not confirmed');
  await page.evaluate(()=>window.copyFixture.mode='pending');await page.getByRole('button',{name:'Copy Text',exact:true}).click();await expect(page.getByRole('button',{name:'Copy Text',exact:true})).toBeDisabled();
  text='Saved second';await transcribe('https://example.test/second');await page.getByRole('button',{name:'Copy Text',exact:true}).click();await expect(page.getByRole('alert')).toContainText('still finishing');expect(await page.evaluate(()=>window.copyFixture.calls.length)).toBe(2);
  await page.evaluate(()=>{window.copyFixture.release();window.copyFixture.mode='success';});await expect(page.getByRole('button',{name:'Copy Text',exact:true})).not.toHaveText('Copied!');await page.getByRole('button',{name:'Copy Text',exact:true}).click();await expect(page.getByRole('button',{name:'Copy Text',exact:true})).toHaveText('Copied!');expect(await page.evaluate(()=>window.copyFixture.calls.at(-1))).toBe('Saved second');
 });
});

for (const viewport of [{width:1280,height:900},{width:390,height:844}]) test.describe(`${viewport.width}px unconfirmed clipboard write`, () => {
 test.use({viewport});
 test('stalled copy leaves TXT export usable and permits explicit retry only after the write settles', async ({page}) => {
  await page.addInitScript(() => {
   window.copyFixture = {calls:0, finish:null};
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText() {
    if (++window.copyFixture.calls === 1) return new Promise(resolve => {window.copyFixture.finish=resolve;});
    return Promise.resolve();
   }}});
  });
  await page.clock.install();
  await page.route('**/api/transcribe',route=>route.fulfill({json:{success:true,title:'Fixture',transcription:'Saved transcript ü'}}));
  await page.goto(process.env.TRANSCRIBER_UI_URL || 'http://127.0.0.1:4173');
  await page.locator('#media-url-input').fill('https://example.test/clipboard');
  await page.getByRole('button',{name:'Transcribe Stream',exact:true}).click();
  const copy=page.getByRole('button',{name:'Copy Text',exact:true});
  await copy.press('Enter');
  await expect(copy).toBeDisabled();
  await page.clock.fastForward(10_001);
  await expect(page.getByRole('alert').filter({hasText:'Copy was not confirmed'})).toBeVisible();
  await expect(copy).toBeEnabled();
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export TXT',exact:true}).click();
  expect((await download).suggestedFilename()).toMatch(/\.txt$/);
  await copy.click();
  await expect(page.getByRole('alert').filter({hasText:'still finishing'})).toBeVisible();
  expect(await page.evaluate(()=>window.copyFixture.calls)).toBe(1);
  await page.evaluate(()=>window.copyFixture.finish());
  await expect(copy).not.toHaveText('Copied!');
  await copy.click();
  await expect(copy).toHaveText('Copied!');
  expect(await page.evaluate(()=>window.copyFixture.calls)).toBe(2);
 });
});
