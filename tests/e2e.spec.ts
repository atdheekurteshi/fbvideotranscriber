import { test, expect } from '@playwright/test';

/**
 * Universal AI Media & Video Transcriber - End-to-End Test Suite
 * Tests URL transcription input, file upload switching, error validation, and Stripe donation sandbox flow.
 */

test.describe('Universal AI Media & Video Transcriber E2E Core Flow', () => {

  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('Navbar & Workspace Tab Navigation', async ({ page }) => {
    // Verify Navbar Brand Title
    await expect(page.locator('text=Universal AI Transcriber').first()).toBeVisible();

    // Verify workspace tab switching
    const pasteUrlTab = page.locator('button:has-text("Paste Video URL")');
    const directUploadTab = page.locator('button:has-text("Direct Upload File")');
    await expect(pasteUrlTab).toBeVisible();
    await expect(directUploadTab).toBeVisible();

    // Switch to file upload tab
    await directUploadTab.click();
    await expect(page.locator('text=Upload Local Audio or Video File')).toBeVisible();

    // Switch back to URL tab
    await pasteUrlTab.click();
    await expect(page.locator('text=Media or Video Page Address')).toBeVisible();
  });

  test('URL Form Validation & Error Handling', async ({ page }) => {
    // Button is disabled when URL input is empty
    const submitBtn = page.locator('button[type="submit"]:has-text("Transcribe Stream")');
    await expect(submitBtn).toBeDisabled();

    // Fill URL and check submit button becomes enabled
    const urlInput = page.locator('input[placeholder*="Paste link from"]');
    await urlInput.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await expect(submitBtn).toBeEnabled();
  });

  test('Stripe Checkout Gateway Sandbox Simulator', async ({ page }) => {
    // Navigate to Sidebar Support Card
    const donateBtn = page.locator('button:has-text("Donate $10 via Stripe")');
    await donateBtn.scrollIntoViewIfNeeded();

    await donateBtn.click();

    // Stripe Test Checkout Sandbox modal should launch
    await expect(page.locator('text=Stripe Test Checkout Sandbox')).toBeVisible();

    // Complete billing name input
    await page.fill('input[placeholder="John Doe"]', 'QA Test Auditor');

    // Trigger complete sandbox payment
    const completePaymentBtn = page.locator('button:has-text("Complete Sandbox Payment")');
    await completePaymentBtn.click();

    // Verify simulator processing & success state
    await expect(page.locator('text=Sandbox Success!')).toBeVisible({ timeout: 10000 });
  });

});


