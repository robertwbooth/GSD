import { useSyncExternalStore } from "react";

/**
 * Tasks picked with Shift-click (a range) or Cmd/Ctrl-click (one at a time), for actions on
 * several tasks at once. A plain click clears it.
 */
let picked: ReadonlySet<string> = new Set();
let anchor: string | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export const getPicked = () => picked;
export function usePicked(): ReadonlySet<string> {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getPicked);
}

export function clearPicked() {
  if (!picked.size && !anchor) return;
  picked = new Set();
  anchor = null;
  emit();
}

/** A plain click: this task becomes the anchor for the next Shift-click. */
export function setAnchor(id: string) {
  anchor = id;
  if (picked.size) { picked = new Set(); emit(); }
}

/** Cmd/Ctrl-click. `current` is the task open in the details pane, which joins the selection. */
export function togglePicked(id: string, current: string | null) {
  const next = new Set(picked);
  if (!next.size && current && current !== id) next.add(current);
  if (next.has(id)) next.delete(id); else next.add(id);
  picked = next;
  anchor = id;
  emit();
}

/** Shift-click: everything between the anchor and this task, in the order shown. */
export function pickRange(id: string, ordered: string[], current: string | null) {
  const from = anchor ?? current;
  const a = from ? ordered.indexOf(from) : -1;
  const b = ordered.indexOf(id);
  if (a < 0 || b < 0) { togglePicked(id, current); return; }
  const [lo, hi] = a < b ? [a, b] : [b, a];
  picked = new Set(ordered.slice(lo, hi + 1));
  emit();
}
