import { useSyncExternalStore } from "react";

/**
 * Things picked with Shift-click (a range), Cmd/Ctrl-click (one at a time), or by tapping while
 * in Select mode (for phones), for actions on several at once. A plain click clears it.
 */
export function createPicker() {
  let picked: ReadonlySet<string> = new Set();
  let anchor: string | null = null;
  let selecting = false;
  let version = 0;
  const listeners = new Set<() => void>();
  const emit = () => { version++; for (const l of listeners) l(); };
  const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

  const api = {
    get: () => picked,
    isSelecting: () => selecting,
    usePicked: (): ReadonlySet<string> => useSyncExternalStore(subscribe, () => picked),
    useSelecting: (): boolean => useSyncExternalStore(subscribe, () => selecting),
    /** Select mode: taps pick instead of open. Leaving it clears the selection. */
    setSelecting(on: boolean) {
      if (selecting === on) return;
      selecting = on;
      if (!on) { picked = new Set(); anchor = null; }
      emit();
    },
    clear() {
      if (!picked.size && !anchor && !selecting) return;
      picked = new Set();
      anchor = null;
      selecting = false;
      emit();
    },
    /** A plain click: this becomes the anchor for the next Shift-click. */
    setAnchor(id: string) {
      anchor = id;
      if (picked.size) { picked = new Set(); emit(); }
    },
    /** Cmd/Ctrl-click or a tap in Select mode. `current` (the open item) joins the selection. */
    toggle(id: string, current: string | null) {
      const next = new Set(picked);
      if (!next.size && current && current !== id && !selecting) next.add(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      picked = next;
      anchor = id;
      emit();
    },
    /** Shift-click: everything between the anchor and this one, in the order shown. */
    range(id: string, ordered: string[], current: string | null) {
      const from = anchor ?? current;
      const a = from ? ordered.indexOf(from) : -1;
      const b = ordered.indexOf(id);
      if (a < 0 || b < 0) { api.toggle(id, current); return; }
      const [lo, hi] = a < b ? [a, b] : [b, a];
      picked = new Set(ordered.slice(lo, hi + 1));
      emit();
    },
    version: () => version,
  };
  return api;
}

export const taskPicker = createPicker();
export const listPicker = createPicker();

// Shorthands used by the task list.
export const getPicked = () => taskPicker.get();
export const usePicked = () => taskPicker.usePicked();
export const clearPicked = () => taskPicker.clear();
export const setAnchor = (id: string) => taskPicker.setAnchor(id);
export const togglePicked = (id: string, current: string | null) => taskPicker.toggle(id, current);
export const pickRange = (id: string, ordered: string[], current: string | null) => taskPicker.range(id, ordered, current);
