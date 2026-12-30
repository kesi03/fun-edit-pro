import { test, expect } from "@playwright/test";

test("mixer view shows channel strips and master", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Mixer", exact: true }).click();
  await expect(page.locator("#viewLabel")).toContainText("Mixer View");
  await expect(page.locator("#mixerView")).toBeVisible();
  await expect(page.locator("#mixerView")).toContainText("MASTER");
  await expect(page.locator("#mixerView")).toContainText("Track 1");
});

test("mixer insert assign opens once, closes on choose, and can be cleared with confirm", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Mixer", exact: true }).click();

  const assignModal = page.locator("#assignFxModal");
  const fxModal = page.locator("#fxModal");
  const firstInsert = page.locator('[data-insert="0"][data-slot="0"]');
  await expect(firstInsert).toContainText("+ Add effect");

  await firstInsert.click();
  await expect(assignModal).toBeVisible();
  await expect(fxModal).toBeHidden();

  // choose first available effect
  const firstChoice = page.locator("[data-assignfx]").first();
  await expect(firstChoice).toBeVisible();
  const chosenName = (await firstChoice.locator("div").first().textContent())?.trim() || "";
  await firstChoice.click();

  await expect(assignModal).toBeHidden();
  await expect(fxModal).toBeHidden();
  await expect(firstInsert).not.toContainText("+ Add effect");
  if (chosenName) await expect(firstInsert).toContainText(chosenName);

  // clicking assigned slot opens effect dialog (editor), not assign dialog
  await firstInsert.click();
  await expect(fxModal).toBeVisible();
  await expect(assignModal).toBeHidden();
  await page.getByRole("button", { name: "OK" }).click();
  await expect(fxModal).toBeHidden();

  // clear with confirmation
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("Remove effect");
    await dialog.accept();
  });
  await page.locator('[data-insertclear="0"][data-slot="0"]').click();
  await expect(firstInsert).toContainText("+ Add effect");
});

test("mixer return ACT toggles", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Mixer", exact: true }).click();
  const act = page.locator('[data-returnact="0"]');
  await expect(act).toHaveText("ACT");
  const before = await act.getAttribute("data-active");
  await act.click();
  await expect(act).not.toHaveAttribute("data-active", before || "");
  await act.click();
  await expect(act).toHaveAttribute("data-active", before || "");
});

test("mixer return assign/clear works with confirmation", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Mixer", exact: true }).click();

  const assignModal = page.locator("#assignFxModal");
  const fxModal = page.locator("#fxModal");
  const returnFx = page.locator('[data-returnfx="0"]');
  const returnSet = page.locator('[data-returnassign="0"]');
  const returnClear = page.locator('[data-returnclear="0"]');

  await expect(returnFx).toContainText("FX");
  await returnSet.click();
  await expect(assignModal).toBeVisible();
  await expect(fxModal).toBeHidden();

  await page.locator("[data-assignfx]").first().click();
  await expect(assignModal).toBeHidden();
  await expect(fxModal).toBeHidden();
  await expect(returnFx).not.toContainText("FX");

  // clicking effect name opens editor
  await returnFx.click();
  await expect(fxModal).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(fxModal).toBeHidden();

  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("Return 1");
    await dialog.accept();
  });
  await returnClear.click();
  await expect(returnFx).toContainText("FX");
});
