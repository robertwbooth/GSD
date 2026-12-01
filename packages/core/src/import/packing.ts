import { DEFAULT_PACK_CATEGORIES } from "../packing.js";
import type { PackItem, PackList, PackPriority } from "../types.js";
import { parseCsv } from "./csv.js";
import { stableHash } from "./ticktick.js";
import { splitIcon } from "./notes.js";

/**
 * Notion packing list databases, exported as CSV ("Export → Markdown & CSV" on the database,
 * or the whole-workspace zip). A database counts as a packing list when it has a "Packed" column.
 */

export interface PackingImport {
  list: PackList;
  items: PackItem[];
}

const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z]/g, "");

function headerOf(text: string): string[] {
  return parseCsv(text)[0] ?? [];
}

export function isPackingCsv(text: string): boolean {
  return headerOf(text).some((h) => norm(h) === "packed");
}

/** "Toiletry Kit (https://www.notion.so/Toiletry-Kit-2c43…?pvs=21)" → "Toiletry Kit". */
function relationTitles(cell: string): string[] {
  const s = cell.trim();
  if (!s) return [];
  const linked = [...s.matchAll(/\s*,?\s*([^,(][^(]*?)\s*\(https?:[^)]*\)/g)].map((m) => m[1]!.trim());
  return linked.length ? linked : s.split(",").map((t) => t.trim()).filter(Boolean);
}

const yes = (v: string | undefined) => /^(yes|true|✓|x|checked|__yes__)$/i.test((v ?? "").trim());

function priorityOf(v: string | undefined): PackPriority | null {
  const s = (v ?? "").trim().toLowerCase();
  if (s.startsWith("h")) return "High";
  if (s.startsWith("m")) return "Medium";
  if (s.startsWith("l")) return "Low";
  return null;
}

/**
 * Turn one Notion packing list CSV into a list and its items. Ids are stable, so importing the
 * same export twice finds the same records instead of making copies.
 */
export function importPackingCsv(text: string, name: string, key = name, now = new Date().toISOString()): PackingImport {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  if (!rows.length) throw new Error("That CSV is empty.");
  const [head, ...body] = rows as [string[], ...string[][]];
  const col = (...names: string[]) => head.findIndex((h) => names.includes(norm(h)));
  const titleCol = Math.max(0, col("item", "name", "title"));
  const c = {
    category: col("category", "type", "group"),
    quantity: col("quantity", "qty", "count"),
    packed: col("packed"),
    priority: col("priority"),
    notes: col("notes", "note", "comments"),
    purchase: col("purchaseneeded", "tobuy", "buy", "needtobuy"),
    parent: col("parentitem", "parent"),
  };
  const at = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "") : "");

  const { icon, title: listName } = splitIcon(name);
  const listId = `notion-packlist-${stableHash(key)}`;

  const seen = new Map<string, number>();
  const items: PackItem[] = [];
  const parentTitle = new Map<string, string>();
  const extraCategories: string[] = [];
  body.forEach((r, i) => {
    const title = at(r, titleCol).trim();
    if (!title) return;
    const n = seen.get(title) ?? 0;
    seen.set(title, n + 1);
    const category = at(r, c.category).trim() || null;
    if (category && !DEFAULT_PACK_CATEGORIES.includes(category) && !extraCategories.includes(category)) extraCategories.push(category);
    const qty = parseFloat(at(r, c.quantity));
    const id = `notion-pack-${stableHash(`${key}\u0000${title}\u0000${n}`)}`;
    const parent = relationTitles(at(r, c.parent))[0];
    if (parent) parentTitle.set(id, parent);
    items.push({
      id,
      listId,
      title,
      category,
      quantity: Number.isFinite(qty) ? qty : null,
      packed: yes(at(r, c.packed)),
      priority: priorityOf(at(r, c.priority)),
      notes: at(r, c.notes).trim(),
      purchaseNeeded: yes(at(r, c.purchase)),
      parentId: null,
      sortOrder: i,
      deleted: false,
      sourceId: `notion-pack:${key}:${title}:${n}`,
    });
  });
  const byTitle = new Map<string, string>();
  for (const it of items) if (!byTitle.has(it.title)) byTitle.set(it.title, it.id);
  for (const it of items) {
    const p = parentTitle.get(it.id);
    const pid = p ? byTitle.get(p) : undefined;
    if (pid && pid !== it.id) it.parentId = pid;
  }
  // Sub-items of sub-items are flattened onto the top-level item, since rows nest one level.
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const it of items) {
    let p = it.parentId ? byId.get(it.parentId) : undefined;
    const guard = new Set<string>([it.id]);
    while (p?.parentId && !guard.has(p.parentId)) { guard.add(p.id); p = byId.get(p.parentId); }
    if (p && p.id !== it.parentId) it.parentId = p.id;
    if (it.parentId === it.id) it.parentId = null;
  }

  return {
    list: {
      id: listId,
      name: listName || "Packing List",
      icon: icon ?? "🧳",
      categories: [...DEFAULT_PACK_CATEGORIES, ...extraCategories],
      sortOrder: 0,
      createdAt: now,
      deleted: false,
      sourceId: `notion-pack:${key}`,
    },
    items,
  };
}

const NOTION_ID = /\s([0-9a-f]{32})(?:_all)?\.csv$/i;

/** Every packing list database in an unzipped Notion export. */
export function findPackingLists(files: Map<string, string | Uint8Array>, now = new Date().toISOString()): PackingImport[] {
  const byDb = new Map<string, { path: string; text: string }>();
  for (const [path, v] of files) {
    if (!/\.csv$/i.test(path) || path.startsWith("__MACOSX") || typeof v !== "string" || !isPackingCsv(v)) continue;
    const base = path.slice(path.lastIndexOf("/") + 1);
    const key = base.match(NOTION_ID)?.[1]?.toLowerCase() ?? base.replace(/(_all)?\.csv$/i, "");
    // Notion writes both "<name> <id>.csv" (the current view) and "<name> <id>_all.csv" (every row): prefer _all.
    const cur = byDb.get(key);
    if (!cur || /_all\.csv$/i.test(path)) byDb.set(key, { path, text: v });
  }
  return [...byDb.entries()].map(([key, { path, text }], i) => {
    const name = path.slice(path.lastIndexOf("/") + 1).replace(NOTION_ID, "").replace(/(_all)?\.csv$/i, "").trim();
    const out = importPackingCsv(text, name || "Packing List", key, now);
    out.list.sortOrder = i;
    return out;
  });
}
