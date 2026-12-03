import { expect, test } from "@playwright/test";
import { addTask, row, uid } from "./helpers";

test("phone layout: drawer navigation and full-screen details", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Password").fill("test-password");
  await page.getByRole("button", { name: "Sign in" }).click();

  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("link", { name: /Inbox/ }).click();
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();

  const name = `Phone ${uid()}`;
  await addTask(page, name);
  await row(page, name).click();
  await expect(page.getByRole("complementary", { name: "Task details" })).toBeVisible();
  await expect(page.locator("#quick-add")).toBeHidden();
  await page.getByRole("button", { name: "Close details" }).click();
  await expect(row(page, name)).toBeVisible();

  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("phone: Select mode picks several tasks and lists by tapping", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Password").fill("test-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("link", { name: /Inbox/ }).click();

  const id = uid();
  const names = [`Tap one ${id}`, `Tap two ${id}`, `Tap three ${id}`];
  for (const n of names) await addTask(page, n);
  await page.getByRole("button", { name: "Select tasks" }).click();
  const bar = page.getByRole("toolbar", { name: "Selected tasks" });
  await expect(bar).toContainText("0 selected");
  await row(page, names[0]!).click();
  await row(page, names[2]!).click();
  await expect(bar).toContainText("2 selected");
  await expect(page.getByRole("complementary", { name: "Task details" })).toBeHidden();
  await bar.getByRole("button", { name: "Actions" }).click();
  await page.getByRole("menuitem", { name: "Tomorrow" }).click();
  await expect(row(page, names[0]!)).toContainText("Tomorrow");
  await expect(row(page, names[2]!)).toContainText("Tomorrow");
  await expect(row(page, names[1]!)).not.toContainText("Tomorrow");
  await expect(bar).toHaveCount(0);

  // Lists: Select in the drawer, tap two, archive them.
  await page.getByRole("button", { name: "Open menu" }).click();
  const nav = page.getByRole("navigation", { name: "Lists" });
  const lists = [`Phone A ${id}`, `Phone B ${id}`];
  for (const l of lists) {
    await nav.getByRole("button", { name: "Add list" }).click();
    await nav.getByLabel("New list name").fill(l);
    await nav.getByLabel("New list name").press("Enter");
    await page.getByRole("button", { name: "Open menu" }).click();
  }
  await nav.getByRole("button", { name: "Select lists" }).click();
  for (const l of lists) await nav.getByRole("link", { name: l }).click();
  const listBar = nav.getByRole("toolbar", { name: "Selected lists" });
  await expect(listBar).toContainText("2 lists");
  await listBar.getByRole("button", { name: "Actions" }).click();
  await page.getByRole("menuitem", { name: "Archive 2 lists" }).click();
  await nav.getByRole("button", { name: /Archived lists/ }).click();
  for (const l of lists) await expect(nav.locator(".folder-lists").getByRole("link", { name: l })).toBeVisible();
});
