import { useState } from "react";
import { TickTickSync } from "./TickTickSync";
import { unzipSync } from "fflate";
import { findPackingLists, importNotion, importPackingCsv, importTickTick, isPackingCsv, isTickTickBackup, tickTickNotesToPages, type Page, type PackingImport, type TickTickImport } from "@gsd/core";
import * as store from "./store";

type Stage =
  | { step: "pick" }
  | { step: "preview"; data: TickTickImport; fileName: string }
  | { step: "notion"; pages: Page[]; warnings: string[]; fileName: string; packing: PackingImport[] }
  | { step: "packing"; packing: PackingImport[]; fileName: string }
  | { step: "importing" }
  | { step: "done"; added: number; skipped: number; pages: number; packItems?: number; packListId?: string }
  | { step: "error"; message: string };

export function ImportPage({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const [stage, setStage] = useState<Stage>({ step: "pick" });
  const [includeHistory, setIncludeHistory] = useState(true);

  async function pick(file: File | undefined) {
    if (!file) return;
    if (/\.zip$/i.test(file.name)) {
      try {
        const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
        const files = new Map<string, string | Uint8Array>();
        const decoder = new TextDecoder();
        for (const [path, bytes] of Object.entries(entries)) {
          files.set(path, /\.(md|csv)$/i.test(path) ? decoder.decode(bytes) : bytes);
        }
        // Notion sometimes wraps the export in a second zip.
        for (const [path, bytes] of Object.entries(entries)) {
          if (/\.zip$/i.test(path)) {
            for (const [inner, b] of Object.entries(unzipSync(bytes))) files.set(inner, /\.(md|csv)$/i.test(inner) ? decoder.decode(b) : b);
          }
        }
        const packing = findPackingLists(files);
        let result: { pages: Page[]; warnings: string[] } = { pages: [], warnings: [] };
        try {
          result = importNotion(files);
        } catch (e) {
          // A zip of just a packing list database has no pages, which is fine.
          if (!packing.length) throw e;
        }
        setStage({ step: "notion", pages: result.pages, warnings: result.warnings, fileName: file.name, packing });
      } catch (e) {
        setStage({ step: "error", message: `Couldn't read that Notion export: ${(e as Error).message}` });
      }
      return;
    }
    const text = await file.text();
    if (isPackingCsv(text)) {
      const name = file.name.replace(/\s[0-9a-f]{32}(_all)?\.csv$/i, "").replace(/(_all)?\.csv$/i, "") || "Packing List";
      setStage({ step: "packing", packing: [importPackingCsv(text, name)], fileName: file.name });
      return;
    }
    if (!isTickTickBackup(text)) {
      setStage({ step: "error", message: "This file doesn't look like a TickTick backup. In TickTick, go to Settings → Account → Generate Backup, and choose that CSV." });
      return;
    }
    try {
      setStage({ step: "preview", data: importTickTick(text), fileName: file.name });
    } catch (e) {
      setStage({ step: "error", message: (e as Error).message });
    }
  }

  async function run(data: TickTickImport) {
    setStage({ step: "importing" });
    // Pull first, so a device that hasn't synced yet doesn't re-add tasks edited elsewhere.
    await store.sync();
    // Only add records that aren't already here, so importing again never overwrites edits.
    const has = (type: "folder" | "list" | "section" | "task", id: string) => !!store.get(type, id);
    const tasks = data.tasks.filter((t) => includeHistory || t.status === "open");
    const keep = new Set(tasks.map((t) => t.id));
    for (const t of tasks) if (t.parentId && !keep.has(t.parentId)) t.parentId = null;
    const edits = [
      ...data.folders.filter((f) => !has("folder", f.id)).map((f) => ({ type: "folder" as const, id: f.id, fields: f })),
      ...data.lists.filter((l) => !has("list", l.id)).map((l) => ({ type: "list" as const, id: l.id, fields: l })),
      ...data.sections.filter((s) => !has("section", s.id)).map((s) => ({ type: "section" as const, id: s.id, fields: s })),
      ...tasks.filter((t) => !has("task", t.id)).map((t) => ({ type: "task" as const, id: t.id, fields: t })),
    ];
    const pages = tickTickNotesToPages(data.notes).filter((p) => !store.get("page", p.id));
    const newTasks = edits.filter((e) => e.type === "task").length;
    await store.saveMany([...edits, ...pages.map((p) => ({ type: "page" as const, id: p.id, fields: p }))]);
    setStage({ step: "done", added: newTasks, skipped: tasks.length - newTasks, pages: pages.length });
  }

  async function runNotion(pages: Page[], packing: PackingImport[]) {
    setStage({ step: "importing" });
    await store.sync();
    const fresh = pages.filter((p) => !store.get("page", p.id));
    const pack = packingEdits(packing);
    await store.saveMany([...fresh.map((p) => ({ type: "page" as const, id: p.id, fields: p })), ...pack.edits]);
    setStage({ step: "done", added: 0, skipped: pages.length - fresh.length + pack.skipped, pages: fresh.length, packItems: pack.items, packListId: packing[0]?.list.id });
  }

  /** Only lists and items that aren't here yet, so importing again never undoes ticks or edits. */
  function packingEdits(packing: PackingImport[]) {
    const lists = packing.map((p) => p.list).filter((l) => !store.get("packlist", l.id));
    const all = packing.flatMap((p) => p.items);
    const items = all.filter((i) => !store.get("packitem", i.id));
    return {
      edits: [
        ...lists.map((l) => ({ type: "packlist" as const, id: l.id, fields: { ...l, sortOrder: Date.now() + l.sortOrder } })),
        ...items.map((i) => ({ type: "packitem" as const, id: i.id, fields: i })),
      ],
      items: items.length,
      skipped: all.length - items.length,
    };
  }

  async function runPacking(packing: PackingImport[]) {
    setStage({ step: "importing" });
    await store.sync();
    const pack = packingEdits(packing);
    await store.saveMany(pack.edits);
    setStage({ step: "done", added: 0, skipped: pack.skipped, pages: 0, packItems: pack.items, packListId: packing[0]?.list.id });
  }

  return (
    <section className="list-pane import-page" aria-label="Import">
      <header className="list-header">
        <button className="icon-btn menu-btn" aria-label="Open menu" onClick={onOpenSidebar}>☰</button>
        <h1>Import</h1>
      </header>
      <div className="task-scroll import-body">
        {(stage.step === "pick" || stage.step === "error") && (
          <>
            <p><b>TickTick:</b> open <b>Settings → Account → Generate Backup</b>, then choose the CSV file here. Tasks, lists and notes all come over.</p>
            <p><b>Notion:</b> open <b>Settings → Workspace → Export all workspace content</b>, choose <b>Markdown &amp; CSV</b> with subpages included, then choose the zip file here.</p>
            <p><b>Notion packing list:</b> open the database, choose <b>⋯ → Export → Markdown &amp; CSV</b>, then choose the zip (or the CSV inside it) here. Any Notion database with a <b>Packed</b> column comes over to Packing.</p>
            <label className="file-pick">
              <input type="file" accept=".csv,.zip,text/csv" aria-label="Choose backup file" onChange={(e) => void pick(e.target.files?.[0])} />
            </label>
            {stage.step === "error" && <p className="notice" role="alert">{stage.message}</p>}
            <TickTickSync />
          </>
        )}

        {stage.step === "preview" && (
          <>
            <h2 className="section-title">Ready to import {stage.fileName}</h2>
            <ul className="import-summary">
              <li><b>{stage.data.lists.length}</b> lists in <b>{stage.data.folders.length}</b> folders, plus your Inbox</li>
              <li><b>{stage.data.stats.open}</b> open tasks</li>
              <li><b>{stage.data.stats.completed + stage.data.stats.wontdo}</b> completed and won't-do tasks</li>
              <li><b>{stage.data.stats.subtasks}</b> subtasks and <b>{stage.data.stats.checklistItems}</b> checklist items</li>
              <li><b>{stage.data.stats.repeating}</b> repeating tasks, <b>{stage.data.sections.length}</b> board columns</li>
              {stage.data.notes.length > 0 && <li><b>{stage.data.notes.length}</b> notes, which go into Notes under "From TickTick"</li>}
            </ul>
            {stage.data.warnings.map((w) => <p key={w} className="notice">{w}</p>)}
            <label className="field inline">
              <input type="checkbox" checked={includeHistory} onChange={(e) => setIncludeHistory(e.target.checked)} />
              <span>Include completed and won't-do tasks</span>
            </label>
            <div className="import-actions">
              <button className="primary" onClick={() => void run(stage.data)}>Import</button>
              <button className="link-btn" onClick={() => setStage({ step: "pick" })}>Cancel</button>
            </div>
          </>
        )}

        {stage.step === "notion" && (
          <>
            <h2 className="section-title">Ready to import {stage.fileName}</h2>
            <ul className="import-summary">
              <li><b>{stage.pages.length}</b> Notion pages, including <b>{stage.pages.filter((p) => !p.parentId).length}</b> top-level pages</li>
              <li>Databases come over as tables, with each row's page inside</li>
              {stage.packing.map((p) => <li key={p.list.id}><b>{p.list.name}</b>: a packing list with <b>{p.items.length}</b> items, which goes into Packing</li>)}
            </ul>
            {stage.warnings.map((w) => <p key={w} className="notice">{w}</p>)}
            <div className="import-actions">
              <button className="primary" onClick={() => void runNotion(stage.pages, stage.packing)}>Import</button>
              <button className="link-btn" onClick={() => setStage({ step: "pick" })}>Cancel</button>
            </div>
          </>
        )}

        {stage.step === "packing" && (
          <>
            <h2 className="section-title">Ready to import {stage.fileName}</h2>
            <ul className="import-summary">
              {stage.packing.map((p) => (
                <li key={p.list.id}>
                  <b>{p.list.name}</b>: <b>{p.items.length}</b> items ({p.items.filter((i) => i.parentId).length} of them sub-items),{" "}
                  <b>{p.items.filter((i) => i.packed).length}</b> already packed
                </li>
              ))}
            </ul>
            <div className="import-actions">
              <button className="primary" onClick={() => void runPacking(stage.packing)}>Import</button>
              <button className="link-btn" onClick={() => setStage({ step: "pick" })}>Cancel</button>
            </div>
          </>
        )}

        {stage.step === "importing" && <p className="empty">Importing…</p>}

        {stage.step === "done" && (
          <div role="status">
            <h2 className="section-title">Import finished</h2>
            <p>
              {stage.added > 0 && <>Added <b>{stage.added}</b> tasks. </>}
              {stage.pages > 0 && <>Added <b>{stage.pages}</b> pages to Notes. </>}
              {!!stage.packItems && <>Added <b>{stage.packItems}</b> items to Packing. </>}
              {stage.added === 0 && stage.pages === 0 && !stage.packItems && <>Nothing new to add. </>}
              {stage.skipped > 0 && <>Skipped <b>{stage.skipped}</b> that were already here.</>}
            </p>
            <p className="muted">They'll sync to your other devices in the next few seconds.</p>
            <a href="#/today" className="primary as-link">Go to Today</a>{" "}
            {stage.pages > 0 && <a href="#/notes" className="link-btn">Open Notes</a>}{" "}
            {stage.packListId && <a href={`#/packing/${encodeURIComponent(stage.packListId)}`} className="link-btn">Open packing list</a>}{" "}
            <button className="link-btn" onClick={() => setStage({ step: "pick" })}>Import another file</button>
          </div>
        )}
      </div>
    </section>
  );
}
