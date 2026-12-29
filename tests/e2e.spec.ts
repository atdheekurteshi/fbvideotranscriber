import { test, expect } from '@playwright/test';

// First visit, against the built UI. Transcription, history and tools have their own specs.
const url = process.env.TRANSCRIBER_UI_URL || 'http://127.0.0.1:4173';

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
  test.describe(`first visit ${viewport.width}px`, () => {
    test.use({ viewport });

    test('says what it does, switches input and only enables Transcribe with input', async ({ page }) => {
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1, name: 'Turn a recording into text' })).toBeVisible();

      const submit = page.getByRole('button', { name: 'Transcribe', exact: true });
      await expect(submit).toBeDisabled();
      await page.getByLabel('Link to a public video or audio page').fill('https://example.test/video');
      await expect(submit).toBeEnabled();

      await page.getByRole('button', { name: 'Upload a file', exact: true }).click();
      await expect(submit).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Choose a file', exact: true })).toBeVisible();
      await expect(page.getByText('MP3, MP4, M4A, WAV or WebM, up to 23 MB')).toBeVisible();
    });

    test('loads nothing from other sites and never scrolls sideways', async ({ page }) => {
      const external: string[] = [];
      page.on('request', request => {
        if (!request.url().startsWith(url) && !request.url().startsWith('data:')) external.push(request.url());
      });
      await page.goto(url, { waitUntil: 'networkidle' });
      expect(external).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });

    test('summary keeps bold phrases and tool tabs work with arrow keys', async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('universal_transcription_history_v2', JSON.stringify([
        { id: 'a', url: 'local', title: 'Call', transcription: 'We agreed on Monday.', timestamp: '09:14' },
      ])));
      await page.route('**/api/summarize', route => route.fulfill({ json: { success: true, summary: '**Date:** Monday\n* **Owner:** Ana\n- plain' } }));
      await page.goto(url);
      if (viewport.width < 1024) await page.getByRole('button', { name: 'History', exact: true }).click();
      await page.getByRole('button', { name: 'Open Call', exact: true }).click();
      await page.getByRole('button', { name: 'Summarize', exact: true }).click();
      await expect(page.locator('strong')).toHaveText(['Date:', 'Owner:']);
      await expect(page.getByText('**')).toHaveCount(0);

      await page.getByRole('tab', { name: 'Posts', exact: true }).focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('tab', { name: 'Translate', exact: true })).toBeFocused();
      await expect(page.getByRole('combobox', { name: 'Translate into' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  });
}
