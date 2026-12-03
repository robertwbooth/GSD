import { expect, test } from "@playwright/test";
import { addTask, row, signIn, uid } from "./helpers";

test("a task's reminders can be added and removed", async ({ page }) => {
  await signIn(page);
  const name = `Call dentist ${uid()}`;
  await addTask(page, name);
  await row(page, name).click();
  const details = page.getByRole("complementary", { name: "Task details" });
  await details.getByLabel("Due date").fill("2030-05-01");
  await details.getByLabel("Add reminder").selectOption({ label: "On the day, 9 AM" });
  await expect(details.getByText("On the day, 9 AM")).toBeVisible();

  await details.getByLabel("Due time").fill("14:30");
  await details.getByLabel("Add reminder").selectOption({ label: "15 minutes before" });
  await expect(details.getByText("15 minutes before")).toBeVisible();
  await details.getByRole("button", { name: "Remove reminder 15 minutes before" }).click();
  await expect(details.locator(".tag", { hasText: "15 minutes before" })).toHaveCount(0);
});

test("notifications can be turned on from Settings", async ({ page }) => {
  // Headless Chromium has no push service and always reports notifications as denied,
  // so stand in for the browser's side of asking and subscribing.
  await page.addInitScript(() => {
    let permission: NotificationPermission = "default";
    Object.defineProperty(Notification, "permission", { get: () => permission });
    Notification.requestPermission = async () => (permission = "granted");
    let sub: object | null = null;
    const fake = {
      endpoint: "https://push.example.com/send/e2e",
      toJSON: () => ({ endpoint: "https://push.example.com/send/e2e", keys: { p256dh: "BKey", auth: "auth" } }),
      unsubscribe: async () => { sub = null; return true; },
    };
    PushManager.prototype.subscribe = async () => (sub = fake) as unknown as PushSubscription;
    PushManager.prototype.getSubscription = async () => sub as PushSubscription | null;
  });
  let tested = 0;
  await page.route("**/api/push/test", (r) => { tested++; return r.fulfill({ json: { sent: 1, failed: 0 } }); });

  await signIn(page);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(page.getByText("✓ On for this device")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "test notification" })).toBeVisible();
  expect(tested).toBe(1);

  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Turn on notifications" })).toBeVisible();
});
