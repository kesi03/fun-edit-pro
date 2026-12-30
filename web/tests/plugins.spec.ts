import { test, expect } from '@playwright/test';

test('file menu includes plugin loader and help shows standard', async ({ page }) => {
  await page.goto('/');
  await page.getByText('File', { exact: true }).click();
  await expect(page.locator('#menuDropdown')).toContainText('Load Plugin Package');
  await page.getByText('Help', { exact: true }).click();
  await expect(page.locator('#menuDropdown')).toContainText('Plugin standard');
});
