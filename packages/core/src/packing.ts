import { newId } from "./ids.js";
import type { PackItem, PackList, PackPriority } from "./types.js";

/** The categories Notion's packing list template starts with. */
export const DEFAULT_PACK_CATEGORIES = ["Clothing", "Toiletries", "Electronics", "Documents", "Accessories", "Miscellaneous"];

/** Notion's select colours, in the order Notion hands them out. */
export const PACK_COLORS = ["blue", "green", "orange", "yellow", "purple", "gray", "red", "pink", "brown"] as const;
export type PackColor = (typeof PACK_COLORS)[number];

export function categoryColor(list: Pick<PackList, "categories">, category: string | null): PackColor | "none" {
  if (!category) return "none";
  const i = list.categories.indexOf(category);
  return i < 0 ? "gray" : PACK_COLORS[i % PACK_COLORS.length]!;
}

export const PACK_PRIORITIES: PackPriority[] = ["High", "Medium", "Low"];
const PRIORITY_RANK: Record<string, number> = { High: 0, Medium: 1, Low: 2 };

export function newPackList(name: string, sortOrder = Date.now(), now = new Date().toISOString()): PackList {
  return { id: newId(), name, icon: "🧳", categories: [...DEFAULT_PACK_CATEGORIES], sortOrder, createdAt: now, deleted: false, sourceId: null };
}

export function newPackItem(listId: string, fields: Partial<PackItem> = {}): PackItem {
  return {
    id: newId(),
    listId,
    title: "",
    category: null,
    quantity: 1,
    packed: false,
    priority: null,
    notes: "",
    purchaseNeeded: false,
    parentId: null,
    sortOrder: Date.now(),
    deleted: false,
    sourceId: null,
    ...fields,
  };
}

export type PackSort = "manual" | "priority" | "category" | "name";

/** Live items of one list, sorted, as top-level rows each followed by its sub-items. */
export function packRows(list: PackList, items: PackItem[], sort: PackSort = "manual"): { item: PackItem; depth: number }[] {
  const live = items.filter((i) => i.listId === list.id && !i.deleted);
  const ids = new Set(live.map((i) => i.id));
  const cmp = (a: PackItem, b: PackItem) => {
    if (sort === "priority") {
      const d = (PRIORITY_RANK[a.priority ?? ""] ?? 3) - (PRIORITY_RANK[b.priority ?? ""] ?? 3);
      if (d) return d;
    } else if (sort === "category") {
      const ra = a.category ? list.categories.indexOf(a.category) : 999;
      const rb = b.category ? list.categories.indexOf(b.category) : 999;
      if (ra !== rb) return ra - rb;
    } else if (sort === "name") {
      return a.title.localeCompare(b.title);
    }
    return a.sortOrder - b.sortOrder || a.title.localeCompare(b.title);
  };
  const top = live.filter((i) => !i.parentId || !ids.has(i.parentId)).sort(cmp);
  const out: { item: PackItem; depth: number }[] = [];
  for (const t of top) {
    out.push({ item: t, depth: 0 });
    for (const s of live.filter((i) => i.parentId === t.id).sort(cmp)) out.push({ item: s, depth: 1 });
  }
  return out;
}

export function packProgress(listId: string, items: PackItem[]): { packed: number; total: number } {
  const live = items.filter((i) => i.listId === listId && !i.deleted);
  return { packed: live.filter((i) => i.packed).length, total: live.length };
}

/**
 * Copy a list for a new trip: same items, categories and sub-items, all unpacked.
 * Returns the new list and its items.
 */
export function copyPackList(list: PackList, items: PackItem[], name: string, now = new Date().toISOString()): { list: PackList; items: PackItem[] } {
  const copy: PackList = { ...list, id: newId(), name, sortOrder: Date.now(), createdAt: now, sourceId: null, deleted: false };
  const live = items.filter((i) => i.listId === list.id && !i.deleted);
  const idMap = new Map(live.map((i) => [i.id, newId()]));
  const copies = live.map((i) => ({
    ...i,
    id: idMap.get(i.id)!,
    listId: copy.id,
    parentId: i.parentId ? (idMap.get(i.parentId) ?? null) : null,
    packed: false,
    sourceId: null,
  }));
  return { list: copy, items: copies };
}
