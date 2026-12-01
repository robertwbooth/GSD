import { useEffect, useState, type DragEvent, type KeyboardEvent } from "react";
import { categoryColor, PACK_PRIORITIES, packProgress, packRows, type PackItem, type PackList, type PackPriority, type PackSort } from "@gsd/core";
import {
  addPackItem,
  allPackItems,
  allPackLists,
  copyPackListForTrip,
  createPackList,
  deletePackCategory,
  deletePackItem,
  deletePackList,
  duplicatePackItem,
  renamePackCategory,
  unpackAll,
  updatePackItem,
  updatePackList,
} from "./actions";
import { openContextMenu, openMenuAt, type MenuItem } from "./ContextMenu";
import { get } from "./store";

type Layout = "table" | "board" | "checklist";
const go = (id: string | null) => { location.hash = id ? `#/packing/${encodeURIComponent(id)}` : "#/packing"; };

function loadPref<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
function savePref(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ }
}

export function PackingView({ id, onOpenSidebar }: { id: string | null; onOpenSidebar: () => void }) {
  const lists = allPackLists();
  const items = allPackItems();

  function add() {
    const name = prompt("Name the packing list, e.g. \"Japan, March 2027\"", "Packing List");
    if (name?.trim()) go(createPackList(name.trim()));
  }

  const listMenu = (l: PackList): MenuItem[] => [
    { label: "Open", icon: "↗", onClick: () => go(l.id) },
    { label: "Rename", icon: "✎", onClick: () => { const n = prompt("Rename packing list", l.name); if (n?.trim()) updatePackList(l.id, { name: n.trim() }); } },
    { label: "New trip from this list", icon: "⧉", onClick: () => void newTrip(l) },
    { label: "Unpack everything", icon: "↺", onClick: () => void unpackAll(l.id) },
    "sep",
    { label: "Delete", icon: "🗑", danger: true, onClick: () => { if (confirm(`Delete "${l.name}" and everything on it?`)) { deletePackList(l.id); if (id === l.id) go(null); } } },
  ];

  return (
    <>
      <section className="list-pane notes-tree" aria-label="Packing lists">
        <header className="list-header">
          <button className="icon-btn menu-btn" aria-label="Open menu" onClick={onOpenSidebar}>☰</button>
          <h1>Packing</h1>
          <button className="icon-btn" aria-label="New packing list" onClick={add}>＋</button>
        </header>
        <div className="task-scroll">
          {lists.length === 0 && (
            <div className="empty">
              <p>No packing lists yet.</p>
              <p><button className="primary" onClick={add}>New packing list</button></p>
              <p>Or bring yours over from Notion on the <a href="#/import">Import</a> page.</p>
            </div>
          )}
          {lists.map((l) => {
            const p = packProgress(l.id, items);
            return (
              <div key={l.id} className={`page-row${l.id === id ? " selected" : ""}`} onClick={() => go(l.id)} onContextMenu={(e) => openContextMenu(e, listMenu(l), l.name)} data-testid="packlist-row">
                <span className="page-icon" aria-hidden>{l.icon ?? "🧳"}</span>
                <span className="page-title">{l.name}</span>
                <span className="nav-count">{p.packed}/{p.total}</span>
              </div>
            );
          })}
        </div>
      </section>
      {id && <PackListEditor key={id} id={id} listMenu={listMenu} />}
    </>
  );
}

async function newTrip(l: PackList) {
  const name = prompt("Name the new trip", `${l.name} (copy)`);
  if (!name?.trim()) return;
  const nid = await copyPackListForTrip(l.id, name.trim());
  if (nid) go(nid);
}

function PackListEditor({ id, listMenu }: { id: string; listMenu: (l: PackList) => MenuItem[] }) {
  const list = get("packlist", id);
  const [layout, setLayout] = useState<Layout>(() => loadPref(`gsd-pack-layout:${id}`, window.innerWidth < 800 ? "checklist" : "table"));
  const [sort, setSort] = useState<PackSort>(() => loadPref("gsd-pack-sort", "manual"));
  const [hidePacked, setHidePacked] = useState(false);
  const [toBuy, setToBuy] = useState(false);
  const [q, setQ] = useState("");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  useEffect(() => savePref(`gsd-pack-layout:${id}`, layout), [id, layout]);
  useEffect(() => savePref("gsd-pack-sort", sort), [sort]);

  if (!list || list.deleted) return <aside className="detail note-editor"><p className="muted">This packing list was deleted.</p></aside>;

  const items = allPackItems();
  const progress = packProgress(id, items);
  const needle = q.trim().toLowerCase();
  const rows = packRows(list, items, sort).filter(({ item }) =>
    (!hidePacked || !item.packed) &&
    (!toBuy || item.purchaseNeeded) &&
    (!needle || item.title.toLowerCase().includes(needle) || item.notes.toLowerCase().includes(needle)),
  );
  const visible = rows.filter((r) => !(r.depth && r.item.parentId && collapsed.has(r.item.parentId)));
  const hasKids = new Set(items.filter((i) => i.listId === id && i.parentId).map((i) => i.parentId!));
  const toggle = (pid: string) => setCollapsed((s) => { const n = new Set(s); if (n.has(pid)) n.delete(pid); else n.add(pid); return n; });

  const newItem = (fields: Partial<PackItem> = {}) => setFocusId(addPackItem(id, fields));

  const itemMenu = (it: PackItem): MenuItem[] => [
    ...(it.parentId ? [] : [{ label: "Add sub-item", icon: "↳", onClick: () => newItem({ parentId: it.id, category: it.category }) }]),
    { label: it.packed ? "Mark not packed" : "Mark packed", icon: "✓", onClick: () => updatePackItem(it.id, { packed: !it.packed }) },
    { label: it.purchaseNeeded ? "Don't need to buy" : "Need to buy", icon: "🛒", onClick: () => updatePackItem(it.id, { purchaseNeeded: !it.purchaseNeeded }) },
    { label: "Duplicate", icon: "⧉", onClick: () => { const c = duplicatePackItem(it.id); if (c) setFocusId(c); } },
    "sep",
    { label: "Delete", icon: "🗑", danger: true, onClick: () => deletePackItem(it.id) },
  ];

  const pct = progress.total ? Math.round((progress.packed / progress.total) * 100) : 0;

  return (
    <aside className="detail note-editor pack-editor" aria-label="Packing list">
      <div className="note-top">
        <button className="icon-btn back-btn" aria-label="Back to packing lists" onClick={() => go(null)}>←</button>
        <span className="spacer" />
        <button className="icon-btn" aria-label="Packing list actions" onClick={(e) => openMenuAt(e.currentTarget, [
          ...listMenu(list).slice(1, 4),
          { label: "Edit categories", icon: "🏷", items: categoryMenu(list) },
          "sep",
          ...listMenu(list).slice(5),
        ], list.name)}>⋯</button>
      </div>
      <div className="note-head">
        <button className="note-icon" aria-label="Change icon" onClick={() => { const v = prompt("Emoji for this list (leave empty for 🧳)", list.icon ?? ""); if (v !== null) updatePackList(id, { icon: v.trim() || null }); }}>
          {list.icon ?? "🧳"}
        </button>
        <CellInput className="note-title" label="Packing list name" value={list.name} placeholder="Untitled" onCommit={(v) => updatePackList(id, { name: v.trim() || "Untitled" })} />
      </div>

      <div className="pack-progress" aria-label={`${progress.packed} of ${progress.total} packed`}>
        <div className="pack-bar"><div style={{ width: `${pct}%` }} /></div>
        <span>{progress.packed} of {progress.total} packed</span>
        {progress.packed > 0 && <button className="link-btn" onClick={() => { if (confirm("Untick every item, ready for the next trip?")) void unpackAll(id); }}>Unpack all</button>}
      </div>

      <div className="pack-toolbar">
        <div className="segmented" role="group" aria-label="Layout">
          {(["table", "board", "checklist"] as const).map((l) => (
            <button key={l} aria-pressed={layout === l} onClick={() => setLayout(l)}>{{ table: "▤ Table", board: "▦ Board", checklist: "☑ Checklist" }[l]}</button>
          ))}
        </div>
        <span className="spacer" />
        <button className={`pill-toggle${hidePacked ? " on" : ""}`} aria-pressed={hidePacked} onClick={() => setHidePacked(!hidePacked)}>Hide packed</button>
        <button className={`pill-toggle${toBuy ? " on" : ""}`} aria-pressed={toBuy} onClick={() => setToBuy(!toBuy)}>🛒 To buy</button>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as PackSort)} className="pack-select">
          <option value="manual">Sort: added</option>
          <option value="priority">Sort: priority</option>
          <option value="category">Sort: category</option>
          <option value="name">Sort: name</option>
        </select>
        <input type="search" className="pack-search" placeholder="Search" aria-label="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {layout === "table" && (
        <div className="pack-table-wrap">
          <table className="pack-table">
            <thead>
              <tr>
                <th className="c-check" aria-label="Packed">✓</th>
                <th className="c-item">Aa Item</th>
                <th>Category</th>
                <th className="c-qty"># Qty</th>
                <th>Priority</th>
                <th className="c-notes">Notes</th>
                <th className="c-buy">To buy</th>
                <th className="c-more" />
              </tr>
            </thead>
            <tbody>
              {visible.map(({ item, depth }) => (
                <tr key={item.id} className={item.packed ? "packed" : ""} onContextMenu={(e) => openContextMenu(e, itemMenu(item), item.title || "Item")} data-testid="pack-row">
                  <td className="c-check"><input type="checkbox" className="check" aria-label={`Packed: ${item.title}`} checked={item.packed} onChange={(e) => updatePackItem(item.id, { packed: e.target.checked })} /></td>
                  <td className="c-item">
                    <div className="item-cell" style={{ paddingLeft: depth * 20 }}>
                      {hasKids.has(item.id) ? (
                        <button className="expander" aria-label={collapsed.has(item.id) ? "Expand" : "Collapse"} onClick={() => toggle(item.id)}>{collapsed.has(item.id) ? "▸" : "▾"}</button>
                      ) : <span className="expander" />}
                      <CellInput label="Item" value={item.title} placeholder="Untitled" autoFocus={focusId === item.id}
                        onCommit={(v) => updatePackItem(item.id, { title: v })}
                        onEnter={() => newItem({ parentId: item.parentId, category: item.category })} />
                      {!item.parentId && <button className="icon-btn row-add" aria-label={`Add sub-item to ${item.title}`} title="Add sub-item" onClick={() => newItem({ parentId: item.id, category: item.category })}>＋</button>}
                    </div>
                  </td>
                  <td><CategorySelect list={list} value={item.category} onChange={(c) => updatePackItem(item.id, { category: c })} /></td>
                  <td className="c-qty"><CellInput label="Quantity" type="number" value={item.quantity == null ? "" : String(item.quantity)} onCommit={(v) => { const n = parseFloat(v); updatePackItem(item.id, { quantity: Number.isFinite(n) ? n : null }); }} /></td>
                  <td><PrioritySelect value={item.priority} onChange={(p) => updatePackItem(item.id, { priority: p })} /></td>
                  <td className="c-notes"><CellInput label="Notes" value={item.notes} onCommit={(v) => updatePackItem(item.id, { notes: v })} /></td>
                  <td className="c-buy"><input type="checkbox" className="check buy" aria-label={`Need to buy: ${item.title}`} checked={item.purchaseNeeded} onChange={(e) => updatePackItem(item.id, { purchaseNeeded: e.target.checked })} /></td>
                  <td className="c-more"><button className="icon-btn" aria-label={`More for ${item.title}`} onClick={(e) => openMenuAt(e.currentTarget, itemMenu(item), item.title)}>⋯</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="pack-new" onClick={() => newItem()}>＋ New</button>
        </div>
      )}

      {layout === "board" && <Board list={list} rows={visible} onNew={newItem} itemMenu={itemMenu} focusId={focusId} />}

      {layout === "checklist" && <Checklist list={list} rows={visible} onNew={newItem} itemMenu={itemMenu} focusId={focusId} />}

      {rows.length === 0 && progress.total > 0 && <p className="empty">Nothing matches.</p>}
      {progress.total === 0 && <p className="empty">Nothing on this list yet. Click <b>＋ New</b> to add the first item.</p>}
    </aside>
  );
}

function categoryMenu(list: PackList): MenuItem[] {
  return [
    ...list.categories.map((c): MenuItem => ({
      label: c,
      icon: "●",
      items: [
        { label: "Rename", icon: "✎", onClick: () => { const n = prompt(`Rename "${c}"`, c); if (n?.trim()) void renamePackCategory(list.id, c, n.trim()); } },
        { label: "Move up", icon: "↑", onClick: () => moveCategory(list, c, -1) },
        { label: "Move down", icon: "↓", onClick: () => moveCategory(list, c, 1) },
        { label: "Delete", icon: "🗑", danger: true, onClick: () => { if (confirm(`Delete the "${c}" category? Its items stay, with no category.`)) void deletePackCategory(list.id, c); } },
      ],
    })),
    "sep",
    { label: "Add category", icon: "＋", onClick: () => { const n = prompt("New category"); if (n?.trim() && !list.categories.includes(n.trim())) updatePackList(list.id, { categories: [...list.categories, n.trim()] }); } },
  ];
}

function moveCategory(list: PackList, c: string, by: number) {
  const cats = [...list.categories];
  const i = cats.indexOf(c);
  const j = i + by;
  if (i < 0 || j < 0 || j >= cats.length) return;
  [cats[i], cats[j]] = [cats[j]!, cats[i]!];
  updatePackList(list.id, { categories: cats });
}

/** A text cell that edits locally and saves on blur or Enter, so syncing never moves the cursor. */
function CellInput({ value, onCommit, onEnter, label, placeholder, className = "cell-input", type = "text", autoFocus }: {
  value: string; onCommit: (v: string) => void; onEnter?: () => void; label: string; placeholder?: string; className?: string; type?: string; autoFocus?: boolean;
}) {
  const [v, setV] = useState(value);
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setV(value); }, [value, editing]);
  const commit = () => { setEditing(false); if (v !== value) onCommit(v); };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); commit(); (e.target as HTMLInputElement).blur(); onEnter?.(); }
    if (e.key === "Escape") { setV(value); setEditing(false); (e.target as HTMLInputElement).blur(); }
  };
  return (
    <input className={className} aria-label={label} placeholder={placeholder} type={type} value={v} autoFocus={autoFocus}
      inputMode={type === "number" ? "decimal" : undefined}
      onFocus={() => setEditing(true)} onChange={(e) => { setEditing(true); setV(e.target.value); }} onBlur={commit} onKeyDown={onKey} />
  );
}

const NEW_CATEGORY = "\u0000new";

function CategorySelect({ list, value, onChange }: { list: PackList; value: string | null; onChange: (c: string | null) => void }) {
  const color = categoryColor(list, value);
  return (
    <select className={`tag-pill c-${color}`} aria-label="Category" value={value ?? ""} onChange={(e) => {
      const v = e.target.value;
      if (v === NEW_CATEGORY) {
        const n = prompt("New category")?.trim();
        if (!n) return;
        if (!list.categories.includes(n)) updatePackList(list.id, { categories: [...list.categories, n] });
        onChange(n);
      } else onChange(v || null);
    }}>
      <option value="">—</option>
      {list.categories.map((c) => <option key={c} value={c}>{c}</option>)}
      {value && !list.categories.includes(value) && <option value={value}>{value}</option>}
      <option value={NEW_CATEGORY}>＋ New category…</option>
    </select>
  );
}

const PRIORITY_COLOR: Record<PackPriority, string> = { High: "red", Medium: "orange", Low: "blue" };

function PrioritySelect({ value, onChange }: { value: PackPriority | null; onChange: (p: PackPriority | null) => void }) {
  return (
    <select className={`tag-pill c-${value ? PRIORITY_COLOR[value] : "none"}`} aria-label="Priority" value={value ?? ""} onChange={(e) => onChange((e.target.value || null) as PackPriority | null)}>
      <option value="">—</option>
      {PACK_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
    </select>
  );
}

type Rows = { item: PackItem; depth: number }[];
interface GroupProps { list: PackList; rows: Rows; onNew: (f?: Partial<PackItem>) => void; itemMenu: (i: PackItem) => MenuItem[]; focusId: string | null }

/** Category groups in the list's order, then "No category". Sub-items stay with their parent. */
function groups(list: PackList, rows: Rows): { name: string | null; rows: Rows }[] {
  const out = new Map<string | null, Rows>();
  for (const c of list.categories) out.set(c, []);
  let parentCat: string | null = null;
  for (const r of rows) {
    const cat = r.depth ? parentCat : r.item.category;
    if (!r.depth) parentCat = r.item.category;
    if (!out.has(cat)) out.set(cat, []);
    out.get(cat)!.push(r);
  }
  if (!out.has(null)) out.set(null, []);
  return [...out.entries()].map(([name, rows]) => ({ name, rows }));
}

function Board({ list, rows, onNew, itemMenu, focusId }: GroupProps) {
  const [over, setOver] = useState<string | null>(null);
  const drop = (e: DragEvent, cat: string | null) => {
    e.preventDefault();
    setOver(null);
    const itemId = e.dataTransfer.getData("text/gsd-packitem");
    if (itemId) updatePackItem(itemId, { category: cat });
  };
  return (
    <div className="board pack-board">
      {groups(list, rows).map((g) => {
        const key = g.name ?? "";
        const top = g.rows.filter((r) => !r.depth);
        const packed = top.filter((r) => r.item.packed).length;
        return (
          <div key={key} className={`column${over === key ? " drop" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(key); }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(e, g.name)} data-testid="pack-column">
            <div className="column-head">
              <span><span className={`tag-pill static c-${categoryColor(list, g.name)}`}>{g.name ?? "No category"}</span></span>
              <span className="muted">{packed}/{top.length}</span>
            </div>
            {top.map(({ item }) => {
              const subs = g.rows.filter((r) => r.depth && r.item.parentId === item.id);
              return (
                <div key={item.id} className={`card pack-card${item.packed ? " packed" : ""}`} draggable onDragStart={(e) => e.dataTransfer.setData("text/gsd-packitem", item.id)} onContextMenu={(e) => openContextMenu(e, itemMenu(item), item.title)}>
                  <div className="pack-card-main">
                    <input type="checkbox" className="check" aria-label={`Packed: ${item.title}`} checked={item.packed} onChange={(e) => updatePackItem(item.id, { packed: e.target.checked })} />
                    <CellInput label="Item" value={item.title} placeholder="Untitled" autoFocus={focusId === item.id} onCommit={(v) => updatePackItem(item.id, { title: v })} />
                  </div>
                  <div className="pack-card-meta">
                    {item.quantity != null && item.quantity !== 1 && <span className="muted">×{item.quantity}</span>}
                    {item.priority && <span className={`tag-pill static c-${PRIORITY_COLOR[item.priority]}`}>{item.priority}</span>}
                    {item.purchaseNeeded && <span title="Need to buy">🛒</span>}
                    {subs.length > 0 && <span className="muted">{subs.filter((s) => s.item.packed).length}/{subs.length} inside</span>}
                  </div>
                  {item.notes && <div className="pack-card-notes muted">{item.notes}</div>}
                </div>
              );
            })}
            <button className="pack-new" onClick={() => onNew({ category: g.name })}>＋ New</button>
          </div>
        );
      })}
    </div>
  );
}

function Checklist({ list, rows, onNew, itemMenu, focusId }: GroupProps) {
  return (
    <div className="pack-checklist">
      {groups(list, rows).filter((g) => g.rows.length).map((g) => (
        <section key={g.name ?? ""} className="pack-group">
          <h2 className="pack-group-head">
            <span className={`tag-pill static c-${categoryColor(list, g.name)}`}>{g.name ?? "No category"}</span>
            <span className="muted">{g.rows.filter((r) => r.item.packed).length}/{g.rows.length}</span>
          </h2>
          {g.rows.map(({ item, depth }) => (
            <label key={item.id} className={`pack-check-row${item.packed ? " packed" : ""}`} style={{ paddingLeft: 8 + depth * 28 }} onContextMenu={(e) => openContextMenu(e, itemMenu(item), item.title)} data-testid="pack-check-row">
              <input type="checkbox" className="check" checked={item.packed} onChange={(e) => updatePackItem(item.id, { packed: e.target.checked })} />
              {focusId === item.id && !item.title
                ? <CellInput label="Item" value={item.title} placeholder="Untitled" autoFocus onCommit={(v) => updatePackItem(item.id, { title: v })} />
                : <span className="pack-check-title">{item.title || "Untitled"}</span>}
              {item.quantity != null && item.quantity !== 1 && <span className="muted">×{item.quantity}</span>}
              {item.purchaseNeeded && <span title="Need to buy">🛒</span>}
              {item.notes && <span className="pack-check-notes muted">{item.notes}</span>}
            </label>
          ))}
          <button className="pack-new" onClick={() => onNew({ category: g.name })}>＋ Add to {g.name ?? "No category"}</button>
        </section>
      ))}
      {rows.length === 0 && <button className="pack-new" onClick={() => onNew()}>＋ New</button>}
    </div>
  );
}
