import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { categoryColor, copyPackList, findPackingLists, importPackingCsv, isPackingCsv, packProgress, packRows } from "../src/index.js";

const csv = readFileSync(new URL("./fixtures/notion-packing.csv", import.meta.url), "utf8");

describe("Notion packing list import", () => {
  it("recognises a packing list CSV", () => {
    expect(isPackingCsv(csv)).toBe(true);
    expect(isPackingCsv("Title,Due\nA,B\n")).toBe(false);
  });

  it("reads every property", () => {
    const { list, items } = importPackingCsv(csv, "🧳 Packing List");
    expect(list.name).toBe("Packing List");
    expect(list.icon).toBe("🧳");
    expect(list.categories.slice(0, 6)).toEqual(["Clothing", "Toiletries", "Electronics", "Documents", "Accessories", "Miscellaneous"]);
    expect(list.categories).toContain("Beach");
    expect(items).toHaveLength(6);
    const passport = items.find((i) => i.title === "Passport")!;
    expect(passport).toMatchObject({ category: "Documents", priority: "High", packed: false, quantity: 1, notes: "Keep in secure pocket", purchaseNeeded: false });
    expect(items.find((i) => i.title === "Laptop & Charger")!.packed).toBe(true);
    expect(items.find((i) => i.title === "Toiletry Kit")!.purchaseNeeded).toBe(true);
    expect(items.find((i) => i.title === "Toothpaste")!.quantity).toBeNull();
  });

  it("nests sub-items under their parent", () => {
    const { list, items } = importPackingCsv(csv, "Packing List");
    const kit = items.find((i) => i.title === "Toiletry Kit")!;
    expect(items.filter((i) => i.parentId === kit.id).map((i) => i.title)).toEqual(["Toothbrush", "Toothpaste"]);
    const rows = packRows(list, items);
    const k = rows.findIndex((r) => r.item.id === kit.id);
    expect(rows[k + 1]).toMatchObject({ depth: 1 });
    expect(rows[k + 2]).toMatchObject({ depth: 1 });
  });

  it("gives the same ids when imported again", () => {
    const a = importPackingCsv(csv, "Packing List", "abc");
    const b = importPackingCsv(csv, "Packing List", "abc");
    expect(b.list.id).toBe(a.list.id);
    expect(b.items.map((i) => i.id)).toEqual(a.items.map((i) => i.id));
  });

  it("finds packing databases in a workspace export, preferring the _all CSV", () => {
    const files = new Map<string, string | Uint8Array>([
      ["Export-1/Packing List 2c43b680d3c2806f96edca6e1b9f5c58.csv", "Item,Packed\nPassport,No\n"],
      ["Export-1/Packing List 2c43b680d3c2806f96edca6e1b9f5c58_all.csv", csv],
      ["Export-1/Tasks 11111111111111111111111111111111_all.csv", "Name,Status\nA,Done\n"],
    ]);
    const found = findPackingLists(files);
    expect(found).toHaveLength(1);
    expect(found[0]!.list.name).toBe("Packing List");
    expect(found[0]!.items).toHaveLength(6);
  });
});

describe("packing helpers", () => {
  const { list, items } = importPackingCsv(csv, "Packing List");

  it("counts progress", () => {
    expect(packProgress(list.id, items)).toEqual({ packed: 1, total: 6 });
  });

  it("colours categories like Notion", () => {
    expect(categoryColor(list, "Clothing")).toBe("blue");
    expect(categoryColor(list, "Documents")).toBe("yellow");
    expect(categoryColor(list, null)).toBe("none");
  });

  it("sorts by priority, keeping sub-items under their parent", () => {
    const titles = packRows(list, items, "priority").map((r) => r.item.title);
    expect(titles.slice(0, 2).sort()).toEqual(["Laptop & Charger", "Passport"]);
    expect(titles.indexOf("Toothbrush")).toBe(titles.indexOf("Toiletry Kit") + 2); // Toothpaste (Low) before Toothbrush (none)
  });

  it("copies a list for a new trip, all unpacked, sub-items kept", () => {
    const copy = copyPackList(list, items, "Japan 2027");
    expect(copy.list.id).not.toBe(list.id);
    expect(copy.items).toHaveLength(6);
    expect(copy.items.every((i) => !i.packed && i.listId === copy.list.id)).toBe(true);
    const kit = copy.items.find((i) => i.title === "Toiletry Kit")!;
    expect(copy.items.filter((i) => i.parentId === kit.id)).toHaveLength(2);
  });
});
