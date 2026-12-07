import { expect, test } from "@playwright/test";
import { signIn, uid } from "./helpers";

test("shift-click lists in the sidebar and archive them together", async ({ page }) => {
  await signIn(page);
  const nav = page.getByRole("navigation", { name: "Lists" });
  // The Archived lists group is always there, with a hint when it's empty.
  await nav.getByRole("button", { name: /Archived lists/ }).click();
  await expect(nav.locator(".folder-lists").last()).toBeVisible();

  const id = uid();
  const lists = [`Shift A ${id}`, `Shift B ${id}`, `Shift C ${id}`];
  for (const l of lists) {
    await nav.getByRole("button", { name: "Add list" }).click();
    await nav.getByLabel("New list name").fill(l);
    await nav.getByLabel("New list name").press("Enter");
  }
  await nav.getByRole("link", { name: lists[0]! }).click();
  await nav.getByRole("link", { name: lists[1]! }).click({ modifiers: ["Shift"] });
  const bar = nav.getByRole("toolbar", { name: "Selected lists" });
  await expect(bar).toContainText("2 lists");
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
  await nav.getByRole("link", { name: lists[2]! }).click({ modifiers: ["ControlOrMeta"] });
  await expect(bar).toContainText("3 lists");

  await nav.getByRole("link", { name: lists[1]! }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Archive 3 lists" }).click();
  await expect(bar).toHaveCount(0);
  for (const l of lists) await expect(nav.locator(".folder-lists").getByRole("link", { name: l })).toBeVisible();
});
