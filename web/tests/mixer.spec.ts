import { test, expect } from '@playwright/test';

test('mixer view shows channel strips and master', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Mixer', exact: true }).click();
  await expect(page.locator('#viewLabel')).toContainText('Mixer View');
  await expect(page.locator('#mixerView')).toBeVisible();
  await expect(page.locator('#mixerView')).toContainText('MASTER');
  await expect(page.locator('#mixerView')).toContainText('Track 1');
});
