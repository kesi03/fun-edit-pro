import { test, expect } from '@playwright/test';

test('app loads with main UI', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Fun Edit Pro')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open/Import' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add Track' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record' })).toBeVisible();
  await expect(page.locator('#waveCanvas')).toBeVisible();
});

test('file menu opens and shows actions', async ({ page }) => {
  await page.goto('/');
  await page.getByText('File', { exact: true }).click();
  const menu = page.locator('#menuDropdown');
  await expect(menu.getByText('New Session')).toBeVisible();
  await expect(menu.getByText('Open/Import')).toBeVisible();
  await expect(menu.getByText('Save/Export WAV')).toBeVisible();
});

test('add track updates track list', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#trackList')).toContainText('Track 1');
  await page.getByRole('button', { name: 'Add Track' }).click();
  await expect(page.locator('#trackList')).toContainText('Track 3');
});

test('marker buttons update readout', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Set Start' }).click();
  await expect(page.locator('#markerReadout')).toContainText('Start 0:00.000');
  await page.getByRole('button', { name: 'Set End' }).click();
  await expect(page.locator('#markerReadout')).toContainText('End 0:00.000');
});

test('view toggle buttons work', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Edit View' }).click();
  await expect(page.locator('#viewLabel')).toContainText('Edit View');
  await page.getByRole('button', { name: 'Multitrack View' }).click();
  await expect(page.locator('#viewLabel')).toContainText('Multitrack View');
});
