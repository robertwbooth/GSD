import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import {
  dueLabel,
  subtaskProgress,
  groupByDate,
  INBOX_ID,
  listTasks,
  parseQuickAdd,
  PRIORITY_LABEL,
  repeatCompletions,
  smartListTasks,
  startOfDay,
  tagTasks,
  type Task,
} from "@gsd/core";
import {
  addSection,
  allPages,
  allLists,
  allTasks,
  deleteList,
  deleteSection,
  hiddenListIds,
  quickAdd,
  renameSection,
  restoreTask,
  sectionsFor,
  toggleComplete,
  updateList,
  updateTask,
  type QuickAddContext,
} from "./actions";
import { openContextMenu, openMenuAt } from "./ContextMenu";
import { pageMenu, taskMenu, tasksMenu } from "./menus";
import { clearPicked, getPicked, pickRange, setAnchor, taskPicker, togglePicked, usePicked } from "./selection";
import { describeView, type View } from "./view";
import { useSyncState } from "./hooks";
import { sync } from "./store";

function tasksForView(view: View, tasks: Task[]): Task[] {
  switch (view.kind) {
    case "smart": return smartListTasks(view.id, tasks, new Date(), hiddenListIds());
    case "list": return listTasks(view.id, tasks);
    case "tag": return tagTasks(view.tag, tasks);
    case "search": {
      const q = view.q.toLowerCase();
      return tasks.filter((t) => !t.deleted && (t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)));
    }
    case "feedback":
    case "import":
    case "settings":
    case "notes":
    case "packing": return [];
  }
}

/** Nest subtasks under their parent when the parent is also shown. */
function buildTree(tasks: Task[]): { roots: Task[]; children: Map<string, Task[]> } {
  const ids = new Set(tasks.map((t) => t.id));
  const children = new Map<string, Task[]>();
  const roots: Task[] = [];
  for (const t of tasks) {
    if (t.parentId && ids.has(t.parentId)) {
      const arr = children.get(t.parentId) ?? [];
      arr.push(t);
      children.set(t.parentId, arr);
    } else roots.push(t);
  }
  return { roots, children };
}

export function TaskListView({
  view, selectedId, onSelect, onOpenSidebar,
}: { view: View; selectedId: string | null; onSelect: (id: string | null) => void; onOpenSidebar: () => void }) {
  const tasks = allTasks();
  const lists = allLists();
  const list = view.kind === "list" ? lists.find((l) => l.id === view.id) : undefined;
  const shown = tasksForView(view, tasks);
  const title = describeView(view, (id) => lists.find((l) => l.id === id)?.name);
  const readOnly = view.kind === "smart" && ["completed", "wontdo", "trash"].includes(view.id);
  const [showCompleted, setShowCompleted] = useState(false);
  const [limit, setLimit] = useState(300);
  const viewKey = JSON.stringify(view);
  useEffect(() => clearPicked(), [viewKey]);

  const ctx: QuickAddContext = {
    listId: view.kind === "list" ? view.id : INBOX_ID,
    dueToday: view.kind === "smart" && view.id === "today",
    dueTomorrow: view.kind === "smart" && view.id === "tomorrow",
    tag: view.kind === "tag" ? view.tag : undefined,
  };

  const completedInList = view.kind === "list"
    ? tasks.filter((t) => t.listId === view.id && !t.deleted && t.status === "completed").sort((a, b) => Date.parse(b.completedAt ?? "0") - Date.parse(a.completedAt ?? "0"))
    : [];

  return (
    <section className="list-pane" aria-label={title}>
      <header className="list-header">
        <button className="icon-btn menu-btn" aria-label="Open menu" onClick={onOpenSidebar}>☰</button>
        <h1>{title}</h1>
        <SyncWarning />
        {!readOnly && <SelectButton />}
        {list && (
          <div className="list-actions">
            <div className="segmented" role="group" aria-label="View">
              <button aria-pressed={list.viewMode === "list"} onClick={() => updateList(list.id, { viewMode: "list" })}>List</button>
              <button aria-pressed={list.viewMode === "board"} onClick={() => updateList(list.id, { viewMode: "board" })}>Board</button>
            </div>
            <ListMenu listId={list.id} name={list.name} />
          </div>
        )}
      </header>
      <PickedBar />
      {list?.archived && (
        <div className="banner" role="status">
          This list is archived. Its tasks stay out of Today and the other smart lists.
          <button className="link-btn" onClick={() => updateList(list.id, { archived: false })}>Unarchive</button>
        </div>
      )}
      {!readOnly && list?.viewMode !== "board" && <QuickAdd ctx={ctx} primary />}
      {list?.viewMode === "board" ? (
        <BoardView listId={list.id} tasks={shown} selectedId={selectedId} onSelect={onSelect} />
      ) : (
        <div className="task-scroll">
          {view.kind === "search" && <PageMatches q={view.q} />}
          {shown.length === 0 && !(view.kind === "smart" && view.id === "completed") && <EmptyState view={view} />}
          {view.kind === "smart" && view.id === "completed" ? (
            <CompletedView tasks={tasks} selectedId={selectedId} onSelect={onSelect} />
          ) : view.kind === "smart" && ["wontdo", "trash"].includes(view.id) ? (
            <>
              <TaskGroup title={null} tasks={shown.slice(0, limit)} selectedId={selectedId} onSelect={onSelect} trash={view.id === "trash"} />
              {shown.length > limit && (
                <button className="link-btn show-more" onClick={() => setLimit(limit + 300)}>Show more ({shown.length - limit} left)</button>
              )}
            </>
          ) : (
            groupByDate(buildTree(shown).roots).map((g) => (
              <TaskGroup key={g.key} title={g.title} tasks={g.tasks} all={shown} selectedId={selectedId} onSelect={onSelect} overdue={g.key === "overdue"} />
            ))
          )}
          {completedInList.length > 0 && (
            <div className="group">
              <button className="group-title" onClick={() => setShowCompleted(!showCompleted)} aria-expanded={showCompleted}>
                {showCompleted ? "▾" : "▸"} Completed <span className="muted">{completedInList.length}</span>
              </button>
              {showCompleted && completedInList.slice(0, limit).map((t) => <TaskRow key={t.id} task={t} selected={t.id === selectedId} onSelect={onSelect} />)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function EmptyState({ view }: { view: View }) {
  const msg =
    view.kind === "smart" && view.id === "today" ? "Nothing due today. Enjoy it, or add a task above."
    : view.kind === "search" ? "No tasks match."
    : view.kind === "smart" && view.id === "trash" ? "Trash is empty."
    : "No tasks yet.";
  return <p className="empty">{msg}</p>;
}

function ListMenu({ listId, name }: { listId: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="menu-wrap">
      <button className="icon-btn" aria-label="List options" aria-expanded={open} onClick={() => setOpen(!open)}>⋯</button>
      {open && (
        <div className="menu" role="menu" onMouseLeave={() => setOpen(false)}>
          <button role="menuitem" onClick={() => { const n = prompt("Rename list", name); if (n?.trim()) updateList(listId, { name: n.trim() }); setOpen(false); }}>Rename</button>
          <button role="menuitem" onClick={() => { const n = prompt("Section name"); if (n?.trim()) addSection(listId, n.trim()); setOpen(false); }}>Add section</button>
          <button role="menuitem" onClick={() => { const l = allLists().find((x) => x.id === listId); updateList(listId, { hidden: !l?.hidden }); setOpen(false); }}>
            {allLists().find((x) => x.id === listId)?.hidden ? "Show list" : "Hide list"}
          </button>
          <button role="menuitem" onClick={() => { const l = allLists().find((x) => x.id === listId); updateList(listId, { archived: !l?.archived }); setOpen(false); }}>
            {allLists().find((x) => x.id === listId)?.archived ? "Unarchive list" : "Archive list"}
          </button>
          <button role="menuitem" className="danger" onClick={() => {
            const list = allLists().find((l) => l.id === listId);
            if (list && confirm(`Delete "${name}" and its tasks? They go to Trash.`)) { deleteList(list); location.hash = "#/inbox"; }
            setOpen(false);
          }}>Delete list</button>
        </div>
      )}
    </div>
  );
}

export function QuickAdd({ ctx, placeholder, primary }: { ctx: QuickAddContext; placeholder?: string; primary?: boolean }) {
  const [text, setText] = useState("");
  const preview = useMemo(() => (text.trim() ? parseQuickAdd(text, { lists: allLists() }) : null), [text]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (quickAdd(text, ctx)) setText("");
  }

  return (
    <form className="quick-add" onSubmit={submit}>
      <input
        id={primary ? "quick-add" : undefined}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder ?? 'Add task, e.g. "Call mum tomorrow 5pm !high #family"'}
        aria-label="Add task"
        autoComplete="off"
      />
      {preview && (preview.dueDate || preview.priority || preview.tags.length || preview.listName || preview.repeat) ? (
        <div className="chips" aria-live="polite">
          {preview.dueDate && <span className="chip">📅 {dueLabel(preview.dueDate, preview.allDay)}</span>}
          {preview.repeat && <span className="chip">🔁 repeats</span>}
          {preview.priority > 0 && <span className={`chip p${preview.priority}`}>! {PRIORITY_LABEL[preview.priority]}</span>}
          {preview.tags.map((t) => <span key={t} className="chip">#{t}</span>)}
          {preview.listName && <span className="chip">☰ {preview.listName}{preview.listId ? "" : " (new)"}</span>}
        </div>
      ) : null}
    </form>
  );
}

function TaskGroup({
  title, tasks, all, selectedId, onSelect, overdue, trash,
}: { title: string | null; tasks: Task[]; all?: Task[]; selectedId: string | null; onSelect: (id: string | null) => void; overdue?: boolean; trash?: boolean }) {
  const [open, setOpen] = useState(true);
  const tree = buildTree(all ?? tasks);
  return (
    <div className="group">
      {title && (
        <button className={`group-title${overdue ? " overdue" : ""}`} onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "▾" : "▸"} {title} <span className="muted">{tasks.length}</span>
        </button>
      )}
      {open && tasks.map((t) => (
        <TaskRow key={t.id} task={t} selected={t.id === selectedId} onSelect={onSelect} childMap={tree.children} selectedId={selectedId} trash={trash} />
      ))}
    </div>
  );
}

export function TaskRow({
  task, selected, onSelect, childMap, selectedId, depth = 0, trash, draggable,
}: {
  task: Task; selected: boolean; onSelect: (id: string | null) => void; childMap?: Map<string, Task[]>;
  selectedId?: string | null; depth?: number; trash?: boolean; draggable?: boolean;
}) {
  const kids = childMap?.get(task.id) ?? [];
  const [expanded, setExpanded] = useState(true);
  const picked = usePicked();
  const isPicked = picked.has(task.id);

  function click(e: React.MouseEvent<HTMLDivElement>) {
    if (taskPicker.isSelecting()) {
      togglePicked(task.id, null);
    } else if (e.shiftKey) {
      window.getSelection()?.removeAllRanges();
      const pane = e.currentTarget.closest(".list-pane") ?? document;
      const ordered = [...pane.querySelectorAll<HTMLElement>("[data-task-id]")].map((el) => el.dataset.taskId!);
      pickRange(task.id, ordered, selectedId ?? null);
    } else if (e.metaKey || e.ctrlKey) {
      togglePicked(task.id, selectedId ?? null);
    } else {
      setAnchor(task.id);
      onSelect(task.id);
    }
  }

  function contextMenu(e: React.MouseEvent) {
    const ids = getPicked();
    if (ids.has(task.id) && (ids.size > 1 || taskPicker.isSelecting())) {
      const many = allTasks().filter((t) => ids.has(t.id));
      openContextMenu(e, tasksMenu(many), `${many.length} tasks`);
    } else openContextMenu(e, taskMenu(task, onSelect), task.title || "Untitled");
  }
  const listName = allLists().find((l) => l.id === task.listId)?.name;
  const overdue = task.status === "open" && task.dueDate && (task.allDay ? startOfDay(new Date(task.dueDate)) < startOfDay(new Date()) : new Date(task.dueDate) < new Date());
  const doneChecks = task.checklist.filter((c) => c.done).length;
  const subs = subtaskProgress(allTasks(), task.id);

  return (
    <>
      <div
        className={`task-row${selected ? " selected" : ""}${isPicked ? " picked" : ""}${task.status !== "open" ? " done" : ""}`}
        style={{ paddingLeft: 12 + depth * 24 }}
        // Shift and Cmd/Ctrl pick tasks; stop the browser selecting text as well.
        onMouseDown={(e) => { if (e.shiftKey || e.metaKey || e.ctrlKey) e.preventDefault(); }}
        onClick={click}
        onContextMenu={contextMenu}
        aria-selected={isPicked || selected}
        data-task-id={task.id}
        draggable={draggable}
        onDragStart={(e: DragEvent) => e.dataTransfer.setData("text/task-id", task.id)}
        data-testid="task-row"
      >
        {kids.length > 0 ? (
          <button className="expander" aria-label={expanded ? "Collapse subtasks" : "Expand subtasks"} onClick={(e) => { e.stopPropagation(); setExpanded(!expanded); }}>
            {expanded ? "▾" : "▸"}
          </button>
        ) : <span className="expander" />}
        {trash ? (
          <button className="link-btn" onClick={(e) => { e.stopPropagation(); restoreTask(task); }}>Restore</button>
        ) : (
          <input
            type="checkbox"
            className={`check p${task.priority}`}
            checked={task.status !== "open"}
            aria-label={`Complete ${task.title}`}
            onClick={(e) => e.stopPropagation()}
            onChange={() => toggleComplete(task)}
          />
        )}
        <span className="task-title">{task.title || <span className="muted">Untitled</span>}</span>
        <span className="task-meta">
          {subs.total > 0 && (
            <span className="muted sub-count" aria-label={`${subs.done} of ${subs.total} subtasks done`} title="Subtasks done">
              <span className="sub-ring" style={{ ["--p" as string]: `${Math.round((subs.done / subs.total) * 100)}%` }} />
              {subs.done}/{subs.total}
            </span>
          )}
          {task.checklist.length > 0 && <span className="muted">☑ {doneChecks}/{task.checklist.length}</span>}
          {task.tags.map((t) => <span key={t} className="tag">#{t}</span>)}
          {task.repeat && <span title="Repeats" aria-label="Repeats">🔁</span>}
          {listName && depth === 0 && <span className="muted list-name">{listName}</span>}
          {task.dueDate && <span className={overdue ? "overdue" : "due"}>{dueLabel(task.dueDate, task.allDay)}</span>}
        </span>
      </div>
      {expanded && kids.map((k) => (
        <TaskRow key={k.id} task={k} selected={k.id === selectedId} onSelect={onSelect} childMap={childMap} selectedId={selectedId} depth={depth + 1} />
      ))}
    </>
  );
}

function BoardView({ listId, tasks, selectedId, onSelect }: { listId: string; tasks: Task[]; selectedId: string | null; onSelect: (id: string | null) => void }) {
  const sections = sectionsFor(listId);
  const roots = buildTree(tasks).roots;
  const columns = [{ id: null as string | null, name: "Not sectioned" }, ...sections];
  const [over, setOver] = useState<string | null | undefined>(undefined);

  function drop(e: DragEvent, sectionId: string | null) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/task-id");
    if (id) updateTask(id, { sectionId });
    setOver(undefined);
  }

  return (
    <div className="board">
      {columns.map((col) => {
        const colTasks = roots.filter((t) => (t.sectionId ?? null) === col.id || (col.id === null && t.sectionId && !sections.some((s) => s.id === t.sectionId)));
        return (
          <div
            key={col.id ?? "none"}
            className={`column${over === col.id ? " drop" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setOver(col.id); }}
            onDragLeave={() => setOver(undefined)}
            onDrop={(e) => drop(e, col.id)}
            data-testid="board-column"
            aria-label={col.name}
          >
            <div className="column-head">
              <span>{col.name}</span>
              <span className="muted">{colTasks.length}</span>
              {col.id && (
                <span className="column-actions">
                  <button className="icon-btn" aria-label={`Rename ${col.name}`} onClick={() => { const n = prompt("Rename section", col.name); if (n?.trim()) renameSection(col.id!, n.trim()); }}>✎</button>
                  <button className="icon-btn" aria-label={`Delete ${col.name}`} onClick={() => confirm(`Delete section "${col.name}"? Its tasks stay in the list.`) && deleteSection(col.id!)}>✕</button>
                </span>
              )}
            </div>
            <QuickAdd ctx={{ listId, sectionId: col.id }} placeholder="Add task" />
            {colTasks.map((t) => (
              <div key={t.id} className="card">
                <TaskRow task={t} selected={t.id === selectedId} onSelect={onSelect} draggable />
              </div>
            ))}
          </div>
        );
      })}
      <button className="add-column" onClick={() => { const n = prompt("Section name"); if (n?.trim()) addSection(listId, n.trim()); }}>+ Add section</button>
    </div>
  );
}

function PageMatches({ q }: { q: string }) {
  const needle = q.toLowerCase();
  const hits = allPages().filter((p) => p.title.toLowerCase().includes(needle) || p.content.replace(/<[^>]+>/g, " ").toLowerCase().includes(needle)).slice(0, 20);
  if (!hits.length) return null;
  return (
    <div className="group">
      <div className="group-title">Notes <span className="muted">{hits.length}</span></div>
      {hits.map((p) => (
        <a key={p.id} className="page-row" href={`#/note/${p.id}`} data-testid="page-row" onContextMenu={(e) => openContextMenu(e, pageMenu(p.id, (id) => { location.hash = id ? `#/note/${id}` : "#/notes"; }), p.title || "Untitled")}>
          <span className="page-icon" aria-hidden>{p.icon ?? "📄"}</span>
          <span className="page-title">{p.title || "Untitled"}</span>
        </a>
      ))}
    </div>
  );
}

const COMPLETED_MODE = "gsd-completed-mode";

/** Completed tasks by month, newest first, with a switch to show only repeating tasks' history. */
function CompletedView({ tasks, selectedId, onSelect }: { tasks: Task[]; selectedId: string | null; onSelect: (id: string | null) => void }) {
  const [mode, setMode] = useState<"all" | "repeating">(() => {
    try { return localStorage.getItem(COMPLETED_MODE) === "repeating" ? "repeating" : "all"; } catch { return "all"; }
  });
  const [limit, setLimit] = useState(200);
  const sentinel = useRef<HTMLDivElement>(null);
  const items = mode === "repeating" ? repeatCompletions(tasks) : smartListTasks("completed", tasks);
  const shown = items.slice(0, limit);

  // Load more as the end of the list scrolls into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || shown.length >= items.length || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + 200); }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [shown.length, items.length]);

  function choose(m: "all" | "repeating") {
    setMode(m);
    setLimit(200);
    try { localStorage.setItem(COMPLETED_MODE, m); } catch { /* storage unavailable */ }
  }

  const months: { key: string; title: string; tasks: Task[] }[] = [];
  for (const t of shown) {
    const d = t.completedAt ? new Date(t.completedAt) : null;
    const key = d ? `${d.getFullYear()}-${d.getMonth()}` : "none";
    let g = months[months.length - 1];
    if (!g || g.key !== key) {
      g = { key, title: d ? d.toLocaleDateString(undefined, { month: "long", year: "numeric" }) : "No date", tasks: [] };
      months.push(g);
    }
    g.tasks.push(t);
  }

  return (
    <>
      <div className="completed-bar">
        <div className="segmented" role="group" aria-label="Show">
          <button aria-pressed={mode === "all"} onClick={() => choose("all")}>All</button>
          <button aria-pressed={mode === "repeating"} onClick={() => choose("repeating")}>Repeating tasks</button>
        </div>
        <span className="muted">{items.length} done</span>
      </div>
      {items.length === 0 && <p className="empty">{mode === "repeating" ? "No repeating tasks completed yet." : "Nothing completed yet."}</p>}
      {months.map((m) => (
        <div className="group" key={m.key}>
          <div className="group-title">{m.title} <span className="muted">{m.tasks.length}{m === months[months.length - 1] && shown.length < items.length ? "+" : ""}</span></div>
          {m.tasks.map((t) => <TaskRow key={t.id} task={t} selected={t.id === selectedId} onSelect={onSelect} />)}
        </div>
      ))}
      {shown.length < items.length && (
        <div ref={sentinel}>
          <button className="link-btn show-more" onClick={() => setLimit(limit + 200)}>Show more ({items.length - shown.length} left)</button>
        </div>
      )}
    </>
  );
}

/** On phones the sidebar (with its sync status) is hidden, so show trouble in the header too. */
function SyncWarning() {
  const state = useSyncState();
  if (state !== "error" && state !== "offline") return null;
  return (
    <button className="sync-warning" onClick={() => void sync()} title="Tap to retry">
      {state === "offline" ? "Offline" : "Not syncing"} · retry
    </button>
  );
}

/** Turns Select mode on: taps pick tasks instead of opening them (for phones, where there's no Shift). */
function SelectButton() {
  const selecting = taskPicker.useSelecting();
  return (
    <button className="icon-btn select-btn" aria-pressed={selecting} aria-label="Select tasks" title="Select several tasks" onClick={() => taskPicker.setSelecting(!selecting)}>
      ☑
    </button>
  );
}

/** Shown while several tasks are picked: what's picked, and the same actions as right-click. */
function PickedBar() {
  const picked = usePicked();
  const selecting = taskPicker.useSelecting();
  useEffect(() => {
    if (!picked.size && !selecting) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") clearPicked(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked.size, selecting]);
  if (picked.size < 2 && !selecting) return null;
  const tasks = allTasks().filter((t) => picked.has(t.id));
  return (
    <div className="picked-bar" role="toolbar" aria-label="Selected tasks">
      <strong>{tasks.length} selected</strong>
      <button className="primary" disabled={!tasks.length} onClick={(e) => openMenuAt(e.currentTarget, tasksMenu(tasks), `${tasks.length} tasks`)}>Actions</button>
      <button className="link-btn" onClick={clearPicked}>{selecting ? "Done" : "Clear"}</button>
      <span className="muted picked-hint">{selecting ? "Tap tasks to pick them." : "Shift-click picks a range, ⌘/Ctrl-click one at a time."}</span>
    </div>
  );
}
