import { test, expect } from '@playwright/test';

test('options snap toggle updates status', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Options', { exact: true }).click();
  await page.getByText('Toggle Snap to Grid', { exact: true }).click();
  await expect(page.locator('#status')).toContainText('Snap to grid off');
});
