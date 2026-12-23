import {test,expect} from '@playwright/test';
// Prepared actual-App acceptance, not executed here; no payment provider calls permitted.
for(const viewport of [{width:1280,height:900},{width:390,height:844}])test.describe(`${viewport.width}px`,()=>{test.use({viewport});test('forged success/cancellation never confirms payment or offers mock card entry',async({page})=>{
 let checkoutCalls=0;await page.route('**/api/donate/checkout',route=>{checkoutCalls++;return route.abort();});
 for(const hint of ['success','cancelled']){await page.goto((process.env.TRANSCRIBER_UI_URL||'http://127.0.0.1:4173')+'/?filter=keep&donation='+hint+'&amount=999#saved');await expect(page.getByText('Payment return received. No payment is confirmed here. Check your payment provider receipt before trying again.',{exact:true})).toBeVisible();await expect(page).toHaveURL(/\?filter=keep#saved$/);await expect(page.getByText('Sandbox Success!',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Dismiss payment notice'}).click();await page.reload();await expect(page.getByRole('button',{name:'Dismiss payment notice'})).toHaveCount(0);}
 expect(checkoutCalls).toBe(0);await expect(page.locator('input[autocomplete="cc-number"]')).toHaveCount(0);
});});
