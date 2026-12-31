import { expect, test } from "@playwright/test";
import { addTask, row, signIn, uid } from "./helpers";

test("subtasks tick, rename, take a date, reorder and show progress", async ({ page }) => {
  await signIn(page);
  const name = `Camping ${uid()}`;
  await page.getByRole("link", { name: /Inbox/ }).click();
  await addTask(page, name);
  await row(page, name).click();

  const detail = page.getByRole("complementary", { name: "Task details" });
  const add = detail.getByLabel("Add subtask");
  for (const s of ["Tent", "Stove", "Lantern"]) {
    await add.fill(s);
    await add.press("Enter");
  }
  const subs = detail.getByTestId("subtask");
  const titles = () => subs.getByLabel("Subtask title").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  await expect.poll(titles).toEqual(["Tent", "Stove", "Lantern"]);

  // Tick one: the heading and the parent row show 1/3.
  await detail.getByLabel("Complete Stove").check();
  await expect(detail.getByLabel("1 of 3 subtasks done")).toBeVisible();
  await expect(row(page, name).first().getByLabel("1 of 3 subtasks done")).toBeVisible();

  // Rename in place.
  const tent = subs.first().getByLabel("Subtask title");
  await tent.fill("Tent and pegs");
  await tent.press("Enter");
  await expect.poll(titles).toEqual(["Tent and pegs", "Stove", "Lantern"]);

  // Give a subtask a date.
  await detail.getByLabel("Date for Lantern").fill("2031-07-04");
  await expect(subs.nth(2)).toContainText("Jul 4");

  // Drag Lantern to the top with the handle.
  const handle = detail.getByLabel("Reorder Lantern");
  const top = await subs.first().boundingBox();
  const box = await handle.boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2, top!.y + 4, { steps: 8 });
  await page.mouse.up();
  await expect.poll(titles).toEqual(["Lantern", "Tent and pegs", "Stove"]);

  // Arrow keys move a row as well.
  await detail.getByLabel("Reorder Stove").focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(titles).toEqual(["Lantern", "Stove", "Tent and pegs"]);

  // The order sticks after a reload, once the edits are stored on the device.
  await page.evaluate(() => (window as unknown as { gsdFlush: () => Promise<void> }).gsdFlush());
  await page.reload();
  await row(page, name).first().click();
  await expect.poll(titles).toEqual(["Lantern", "Stove", "Tent and pegs"]);

  // Opening a subtask shows its own details with a link back.
  await detail.getByLabel("Open Lantern").click();
  await expect(detail.getByLabel("Title")).toHaveValue("Lantern");
  await expect(detail.getByRole("button", { name: `↑ ${name}` })).toBeVisible();
});
