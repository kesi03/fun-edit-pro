import { test, expect } from '@playwright/test';

test('transport and marker controls exist', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Set Start' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Set End' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Set Loop End' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export WAV' })).toBeVisible();
  await expect(page.getByText('Loop', { exact: true })).toBeVisible();
});
