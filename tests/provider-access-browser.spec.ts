import {test,expect} from '@playwright/test';
// Actual built application with API stubs only. Requires a host permitting Chromium.
for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`${viewport.width}px`,()=>{
 test.use({viewport});
 test('unavailable URL keeps the old transcript and input; explicit retry saves and reloads a new transcript',async({page})=>{
  let attempts=0;await page.route('**/api/transcribe',async route=>{attempts++;await route.fulfill({status:attempts===1?503:200,contentType:'application/json',body:JSON.stringify(attempts===1?{success:false,error:'internal-secret'}:{success:true,title:'Recovered clip',transcription:'Recovered fixture speech'})});});
  await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');await page.evaluate(()=>localStorage.setItem('universal_transcription_history_v2',JSON.stringify([{id:'previous',title:'Previous clip',transcription:'Previous fixture speech',url:'https://example.test/old',timestamp:'12:00'}])));await page.reload();
  if(viewport.width<1000)await page.getByRole('button',{name:'Session Log',exact:true}).click();await page.getByRole('heading',{name:'Previous clip'}).click();
  const input=page.locator('#media-url-input');await input.fill('https://example.test/new');await page.getByRole('button',{name:'Transcribe Stream',exact:true}).click();
  await expect(page.getByText('Transcription is currently unavailable.',{exact:false})).toBeVisible();await expect(input).toHaveValue('https://example.test/new');await expect(page.getByText('Previous fixture speech',{exact:true}).first()).toBeVisible();expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('universal_transcription_history_v2')||'[]').length)).toBe(1);expect(attempts).toBe(1);
  await page.getByRole('button',{name:'Transcribe Stream',exact:true}).click();await expect(page.getByText('Recovered fixture speech',{exact:true}).first()).toBeVisible();expect(attempts).toBe(2);
  await page.reload();if(viewport.width<1000)await page.getByRole('button',{name:'Session Log',exact:true}).click();await page.getByRole('heading',{name:'Recovered clip'}).click();await expect(page.getByText('Recovered fixture speech',{exact:true}).first()).toBeVisible();
 });
 test('empty success cannot replace a transcript or enter saved history',async({page})=>{
  await page.route('**/api/transcribe',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,transcription:''})}));await page.goto(process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173');await page.locator('#media-url-input').fill('https://example.test/empty');const before=await page.evaluate(()=>localStorage.getItem('universal_transcription_history_v2'));await page.getByRole('button',{name:'Transcribe Stream',exact:true}).click();await expect(page.getByText('The service returned an unreadable transcript.',{exact:false})).toBeVisible();expect(await page.evaluate(()=>localStorage.getItem('universal_transcription_history_v2'))).toBe(before);
 });
});
