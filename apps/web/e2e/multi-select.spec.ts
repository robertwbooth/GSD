import { expect, test } from "@playwright/test";
import { addTask, row, signIn, uid } from "./helpers";

test.skip(({ isMobile }) => !!isMobile, "Shift- and Cmd-click are for desktop");

test("shift-click and cmd-click pick several tasks, without selecting text", async ({ page }) => {
  await signIn(page);
  const list = `Batch ${uid()}`;
  await page.getByRole("button", { name: "Add list" }).click();
  await page.getByLabel("New list name").fill(list);
  await page.getByLabel("New list name").press("Enter");
  await page.getByRole("navigation", { name: "Lists" }).getByRole("link", { name: list }).click();
  const id = uid();
  const names = ["one", "two", "three", "four"].map((n) => `${n} ${id}`);
  for (const n of names) await addTask(page, n);

  // Shift-click picks the range from the last plain click.
  await row(page, names[0]!).click();
  await row(page, names[2]!).click({ modifiers: ["Shift"] });
  const bar = page.getByRole("toolbar", { name: "Selected tasks" });
  await expect(bar).toContainText("3 selected");
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");

  // Cmd/Ctrl-click adds one more.
  await row(page, names[3]!).click({ modifiers: ["ControlOrMeta"] });
  await expect(bar).toContainText("4 selected");
  await row(page, names[1]!).click({ modifiers: ["ControlOrMeta"] });
  await expect(bar).toContainText("3 selected");

  // Right-click acts on all of them, with one Undo.
  await row(page, names[0]!).click({ button: "right" });
  await expect(page.getByRole("menu", { name: "3 tasks" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Priority" }).hover();
  await page.getByRole("menuitem", { name: "High" }).click();
  for (const n of [names[0]!, names[2]!, names[3]!]) await expect(row(page, n).getByRole("checkbox")).toHaveClass(/p5/);
  await expect(row(page, names[1]!).getByRole("checkbox")).toHaveClass(/p0/);
  await expect(bar).toHaveCount(0);
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  for (const n of names) await expect(row(page, n).getByRole("checkbox")).toHaveClass(/p0/);

  // Tag several at once from the Actions button, then complete them.
  await row(page, names[0]!).click();
  await row(page, names[1]!).click({ modifiers: ["Shift"] });
  page.once("dialog", (d) => void d.accept(`batch${id}`));
  await bar.getByRole("button", { name: "Actions" }).click();
  await page.getByRole("menuitem", { name: "Add tag" }).click();
  await page.getByRole("menuitem", { name: "New tag…" }).click();
  await expect(row(page, names[0]!)).toContainText(`#batch${id}`);
  await expect(row(page, names[1]!)).toContainText(`#batch${id}`);

  await row(page, names[2]!).click();
  await row(page, names[3]!).click({ modifiers: ["Shift"] });
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
});
