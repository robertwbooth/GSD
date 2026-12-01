/** Priority levels, matching TickTick's four levels. */
export type Priority = 0 | 1 | 3 | 5; // none, low, medium, high (TickTick's numeric values)

export const PRIORITY_LABEL: Record<Priority, string> = {
  0: "None",
  1: "Low",
  3: "Medium",
  5: "High",
};

export type TaskStatus = "open" | "completed" | "wontdo";

export type ViewMode = "list" | "board";

export interface ChecklistItem {
  id: string;
  title: string;
  done: boolean;
}

export interface Repeat {
  /** RFC 5545 RRULE body without DTSTART, e.g. "FREQ=WEEKLY;BYDAY=MO". */
  rrule: string;
  /** When true the next date is counted from the completion date, not the due date. */
  fromCompletion?: boolean;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  listId: string;
  parentId: string | null;
  sectionId: string | null;
  tags: string[];
  priority: Priority;
  /** ISO date-time. For all-day items this is local midnight. */
  startDate: string | null;
  dueDate: string | null;
  allDay: boolean;
  repeat: Repeat | null;
  /** Minutes before the due date/time, e.g. [0, 15]. */
  reminders: number[];
  checklist: ChecklistItem[];
  status: TaskStatus;
  completedAt: string | null;
  estimateMinutes: number | null;
  sortOrder: number;
  createdAt: string;
  deleted: boolean;
  /** Original id when imported from another app, used to make re-imports idempotent. */
  sourceId: string | null;
}

export interface TaskList {
  id: string;
  name: string;
  color: string | null;
  folderId: string | null;
  viewMode: ViewMode;
  sortOrder: number;
  deleted: boolean;
  sourceId: string | null;
  /** Hidden lists sit in a collapsed "Hidden" group and stay out of Today, Tomorrow, Next 7 Days and All. */
  hidden?: boolean;
  /** Archived lists are finished with: kept, but moved to "Archived lists" and left out of smart lists. */
  archived?: boolean;
}

export interface Section {
  id: string;
  listId: string;
  name: string;
  sortOrder: number;
  deleted: boolean;
}

export interface Folder {
  id: string;
  name: string;
  sortOrder: number;
  deleted: boolean;
}

export interface Filter {
  id: string;
  name: string;
  rule: FilterRule;
  sortOrder: number;
  deleted: boolean;
}

/** A saved smart-list rule. Empty arrays mean "any". */
export interface FilterRule {
  listIds: string[];
  tags: string[];
  priorities: Priority[];
  /** Date window relative to today. */
  due: "any" | "overdue" | "today" | "tomorrow" | "next7" | "nodate";
  keyword: string;
  match: "all" | "any";
}

/** A Notion-style note page. Pages nest to any depth through parentId. */
export interface Page {
  id: string;
  title: string;
  /** Emoji shown before the title. */
  icon: string | null;
  parentId: string | null;
  /** Rich text stored as HTML (the editor's native format). */
  content: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
  sourceId: string | null;
}

/** A Notion-style packing list database, e.g. one per trip. */
export interface PackList {
  id: string;
  name: string;
  /** Emoji shown before the name. */
  icon: string | null;
  /** Category options in display order (like a Notion select property). */
  categories: string[];
  sortOrder: number;
  createdAt: string;
  deleted: boolean;
  sourceId: string | null;
}

export type PackPriority = "High" | "Medium" | "Low";

/** One row of a packing list. Rows nest one level through parentId, like Notion sub-items. */
export interface PackItem {
  id: string;
  listId: string;
  title: string;
  category: string | null;
  quantity: number | null;
  packed: boolean;
  priority: PackPriority | null;
  notes: string;
  purchaseNeeded: boolean;
  parentId: string | null;
  sortOrder: number;
  deleted: boolean;
  sourceId: string | null;
}

export type EntityType = "task" | "list" | "section" | "folder" | "filter" | "page" | "packlist" | "packitem";

export interface EntityMap {
  task: Task;
  list: TaskList;
  section: Section;
  folder: Folder;
  filter: Filter;
  page: Page;
  packlist: PackList;
  packitem: PackItem;
}

export const INBOX_ID = "inbox";
