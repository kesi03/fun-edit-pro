import { test, expect } from '@playwright/test';

test('plugin manager shows source tabs and import actions', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: 'Plugin Manager...' }).click();
  await expect(page.locator('#pluginMgrModal')).toBeVisible();
  await expect(page.getByRole('button', { name: /Imported/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bundled', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import Folder...', exact: true })).toBeVisible();
  await expect(page.locator('#pluginMgrDrop')).toContainText('Drop plugin');
});
