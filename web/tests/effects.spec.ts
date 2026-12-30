import { test, expect } from '@playwright/test';

test('effects menu shows CEP categories', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Effects', { exact: true }).click();
  await expect(page.locator('#menuDropdown')).toContainText('Amplitude');
  await expect(page.locator('#menuDropdown')).toContainText('Delay Effects');
  await expect(page.locator('#menuDropdown')).toContainText('Normalize');
  await expect(page.locator('#menuDropdown')).toContainText('Chorus');
});

test('right click canvas shows context menu', async ({ page }) => {
  await page.goto('/');
  const canvas = page.locator('#waveCanvas');
  await canvas.click({ button: 'right', position: { x: 100, y: 80 } });
  await expect(page.locator('#ctxMenu')).toBeVisible();
  await expect(page.locator('#ctxMenu')).toContainText('Set Start Marker');
  await expect(page.locator('#ctxMenu')).toContainText('Paste Mix at Playhead');
});

test('effect dialog opens from menu', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Effects', { exact: true }).click();
  await page.locator('[data-effect="cep.normalize"]').click();
  await expect(page.locator('#fxModal')).toBeVisible();
  await expect(page.locator('#fxTitle')).toContainText('Normalize');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('#fxModal')).toBeHidden();
});
