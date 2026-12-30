import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';

function makeWav(seconds=0.5, sr=8000){
  const n = Math.floor(seconds*sr);
  const data = Buffer.alloc(n*2);
  for(let i=0;i<n;i++){ const s=Math.sin(2*Math.PI*440*i/sr)*0.4; data.writeInt16LE(Math.max(-1,Math.min(1,s))*32767, i*2); }
  const header = Buffer.alloc(44);
  header.write('RIFF',0); header.writeUInt32LE(36+data.length,4); header.write('WAVE',8);
  header.write('fmt ',12); header.writeUInt32LE(16,16); header.writeUInt16LE(1,20); header.writeUInt16LE(1,22);
  header.writeUInt32LE(sr,24); header.writeUInt32LE(sr*2,28); header.writeUInt16LE(2,32); header.writeUInt16LE(16,34);
  header.write('data',36); header.writeUInt32LE(data.length,40);
  return Buffer.concat([header,data]);
}

test('import wav and apply normalize effect', async ({ page }, testInfo) => {
  const wavPath = testInfo.outputPath('tone.wav');
  fs.writeFileSync(wavPath, makeWav());
  await page.goto('/');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Open/Import' }).click(),
  ]);
  await chooser.setFiles(wavPath);
  await expect(page.locator('#status')).toContainText('Imported');

  // apply effect
  await page.getByText('Effects', { exact: true }).click();
  await page.locator('[data-effect="cep.normalize"]').click();
  await expect(page.locator('#fxModal')).toBeVisible();
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.locator('#status')).toContainText('Applied Normalize');
});
