import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { dueLabel, reorder, startOfDay, subtaskProgress, type Task } from "@gsd/core";
import { addSubtask, allTasks, batch, changeTask, setTaskDay, toggleComplete } from "./actions";
import { openContextMenu } from "./ContextMenu";
import { taskMenu } from "./menus";

const pad = (n: number) => String(n).padStart(2, "0");
const toDateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Save a new subtask order with one Undo. */
function applyOrder(subtasks: Task[], id: string, to: number) {
  const changes = reorder(subtasks, id, to);
  if (!changes.size) return;
  batch("Subtasks reordered", () => {
    for (const t of subtasks) {
      const next = changes.get(t.id);
      if (next !== undefined) changeTask(t, { sortOrder: next }, "Subtasks reordered");
    }
  });
}

/**
 * TickTick-style subtask checklist for the details pane: tick, rename in place, give a date,
 * and drag the handle (mouse or touch) to reorder. Arrow keys on the handle move a row too.
 */
export function Subtasks({ task, subtasks, onSelect }: { task: Task; subtasks: Task[]; onSelect: (id: string | null) => void }) {
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const all = allTasks();
  const { done, total } = subtaskProgress(all, task.id);

  // While dragging, show the order the drop would give.
  let shown = subtasks;
  if (drag) {
    const rest = subtasks.filter((s) => s.id !== drag.id);
    const moving = subtasks.find((s) => s.id === drag.id);
    if (moving) shown = [...rest.slice(0, drag.to), moving, ...rest.slice(drag.to)];
  }

  function targetIndex(id: string, y: number) {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-sub-id]") ?? [])].filter((r) => r.dataset.subId !== id);
    return rows.filter((r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2 < y; }).length;
  }

  function down(e: PointerEvent<HTMLButtonElement>, id: string) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id, to: subtasks.findIndex((s) => s.id === id) });
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    if (!drag) return;
    const to = targetIndex(drag.id, e.clientY);
    if (to !== drag.to) setDrag({ ...drag, to });
  }
  function up() {
    if (drag) applyOrder(subtasks, drag.id, drag.to);
    setDrag(null);
  }
  function key(e: KeyboardEvent<HTMLButtonElement>, id: string) {
    const i = subtasks.findIndex((s) => s.id === id);
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      applyOrder(subtasks, id, i + (e.key === "ArrowUp" ? -1 : 1));
      // Keep focus on the handle after React moves the row.
      requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-sub-id="${id}"] .drag-handle`)?.focus());
    }
  }

  return (
    <div className="subtasks">
      <h2>
        Subtasks
        {total > 0 && (
          <span className="muted sub-count" aria-label={`${done} of ${total} subtasks done`}>
            <span className="sub-ring" style={{ ["--p" as string]: `${Math.round((done / total) * 100)}%` }} /> {done}/{total}
          </span>
        )}
      </h2>
      <div className="sub-list" ref={listRef}>
        {shown.map((s) => (
          <SubtaskItem
            key={s.id}
            task={s}
            all={all}
            dragging={drag?.id === s.id}
            onSelect={onSelect}
            handle={{
              onPointerDown: (e) => down(e, s.id),
              onPointerMove: move,
              onPointerUp: up,
              onPointerCancel: () => setDrag(null),
              onKeyDown: (e) => key(e, s.id),
            }}
          />
        ))}
      </div>
      <SubtaskAdd parent={task} />
    </div>
  );
}

type HandleProps = Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onKeyDown">;

function SubtaskItem({ task, all, dragging, onSelect, handle }: { task: Task; all: Task[]; dragging: boolean; onSelect: (id: string | null) => void; handle: HandleProps }) {
  const [title, setTitle] = useState(task.title);
  const [editing, setEditing] = useState(false);
  const due = task.dueDate ? new Date(task.dueDate) : null;
  const overdue = task.status === "open" && due && (task.allDay ? startOfDay(due) < startOfDay(new Date()) : due < new Date());
  const kids = subtaskProgress(all, task.id);
  const name = task.title || "Untitled";

  function commit() {
    setEditing(false);
    const v = title.trim();
    if (v && v !== task.title) changeTask(task, { title: v }, "Renamed");
    else setTitle(task.title);
  }

  return (
    <div
      className={`sub-item${task.status !== "open" ? " done" : ""}${dragging ? " dragging" : ""}`}
      data-sub-id={task.id}
      data-testid="subtask"
      onContextMenu={(e) => openContextMenu(e, taskMenu(task, onSelect), name)}
    >
      <button className="drag-handle" aria-label={`Reorder ${name}`} title="Drag to reorder" {...handle}>⋮⋮</button>
      <input
        type="checkbox"
        className={`check p${task.priority}`}
        checked={task.status !== "open"}
        aria-label={`Complete ${name}`}
        onChange={() => toggleComplete(task)}
      />
      <input
        className="sub-title"
        aria-label="Subtask title"
        value={editing ? title : task.title}
        onFocus={() => { setTitle(task.title); setEditing(true); }}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") { setTitle(task.title); e.stopPropagation(); requestAnimationFrame(() => (e.target as HTMLInputElement).blur()); }
        }}
      />
      {kids.total > 0 && <span className="muted sub-kids" aria-label={`${kids.done} of ${kids.total} subtasks done`}>{kids.done}/{kids.total}</span>}
      <span className={`sub-date${due ? (overdue ? " overdue" : " due") : ""}`}>
        {due ? dueLabel(task.dueDate!, task.allDay) : "📅"}
        <input
          type="date"
          aria-label={`Date for ${name}`}
          value={due ? toDateInput(due) : ""}
          onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* not allowed here */ } }}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) { setTaskDay(task, null, "Date cleared"); return; }
            const [y, m, d] = v.split("-").map(Number) as [number, number, number];
            setTaskDay(task, new Date(y, m - 1, d), "Date set");
          }}
        />
      </span>
      <button className="icon-btn sub-open" aria-label={`Open ${name}`} title="Open details" onClick={() => onSelect(task.id)}>›</button>
    </div>
  );
}

function SubtaskAdd({ parent }: { parent: Task }) {
  const [text, setText] = useState("");
  return (
    <form className="quick-add sub" onSubmit={(e) => { e.preventDefault(); if (addSubtask(parent, text)) setText(""); }}>
      <input placeholder="Add subtask" aria-label="Add subtask" value={text} onChange={(e) => setText(e.target.value)} />
    </form>
  );
}
