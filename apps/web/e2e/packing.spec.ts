import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const CSV = "e2e/Packing List 2c43b680d3c2806f96edca6e1b9f5c58_all.csv";

test("import a Notion packing list, pack it, and reuse it for a new trip", async ({ browser }) => {
  const ctx = await browser.newContext({ timezoneId: "America/Vancouver" });
  const page = await ctx.newPage();
  await signIn(page);

  // Import the Notion CSV.
  await page.getByRole("link", { name: /^Import/ }).click();
  await page.getByLabel("Choose backup file").setInputFiles(CSV);
  await expect(page.getByText(/6\s+items \(2 of them sub-items\)/)).toBeVisible();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText(/Added\s+6\s+items to Packing/)).toBeVisible();
  await page.getByRole("link", { name: "Open packing list" }).click();

  // Notion-style table with every property.
  await expect(page.getByLabel("Packing list name")).toHaveValue("Packing List");
  await page.getByRole("button", { name: "▤ Table" }).click();
  const rows = page.getByTestId("pack-row");
  await expect(rows).toHaveCount(6);
  const passport = rows.filter({ has: page.locator('input[value="Passport"]') });
  await expect(passport.getByLabel("Category")).toHaveValue("Documents");
  await expect(passport.getByLabel("Priority")).toHaveValue("High");
  await expect(passport.getByLabel("Notes")).toHaveValue("Keep in secure pocket");
  await expect(page.getByText("1 of 6 packed")).toBeVisible();

  // Tick an item.
  await passport.getByLabel("Packed: Passport").check();
  await expect(page.getByText("2 of 6 packed")).toBeVisible();

  // Collapse sub-items.
  await page.getByRole("button", { name: "Collapse" }).click();
  await expect(rows).toHaveCount(4);
  await page.getByRole("button", { name: "Expand" }).click();

  // Add an item with Enter on the last row's title.
  await page.getByRole("button", { name: "＋ New" }).click();
  await page.keyboard.type("Sunglasses");
  await page.keyboard.press("Tab");
  await expect(rows).toHaveCount(7);
  const sun = rows.filter({ has: page.locator('input[value="Sunglasses"]') });
  await sun.getByLabel("Category").selectOption("Accessories");

  // Board grouped by category.
  await page.getByRole("button", { name: "▦ Board" }).click();
  const acc = page.getByTestId("pack-column").filter({ hasText: "Accessories" });
  await expect(acc.getByLabel("Item")).toHaveValue("Sunglasses");
  await page.screenshot({ path: "test-results/packing-board.png" });

  // Checklist, and hide packed.
  await page.getByRole("button", { name: "☑ Checklist" }).click();
  await expect(page.getByTestId("pack-check-row")).toHaveCount(7);
  await page.getByRole("button", { name: "Hide packed" }).click();
  await expect(page.getByTestId("pack-check-row")).toHaveCount(5);
  await page.getByRole("button", { name: "Hide packed" }).click();

  // A second device sees the same list after syncing. Wait for this device to push its
  // last edits first: changes are sent after a short pause, so a fast second sign-in can
  // otherwise load the list before they reach the server.
  await page.getByRole("button", { name: /Synced|Waiting to sync/ }).click();
  await expect(page.getByRole("button", { name: "Synced" })).toBeVisible();
  const other = await ctx.browser()!.newContext({ timezoneId: "America/Vancouver" });
  const p2 = await other.newPage();
  await signIn(p2);
  await p2.getByRole("link", { name: /^Packing/ }).click();
  await expect(p2.getByTestId("packlist-row").filter({ hasText: "Packing List" })).toContainText("2/7");
  await other.close();

  // New trip from this list: same items, all unpacked.
  page.once("dialog", (d) => void d.accept("Japan 2027"));
  await page.getByRole("button", { name: "Packing list actions" }).click();
  await page.getByRole("menuitem", { name: "New trip from this list" }).click();
  await expect(page.getByLabel("Packing list name")).toHaveValue("Japan 2027");
  await expect(page.getByText("0 of 7 packed")).toBeVisible();
  await expect(page.getByTestId("packlist-row").filter({ hasText: "Packing List" })).toContainText("2/7");
  await ctx.close();
});
