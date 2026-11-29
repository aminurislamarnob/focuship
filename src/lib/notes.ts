import { useSyncExternalStore } from "react";

/**
 * The notes feature: projects → threads → entities (prompts, responses, nested
 * questions, free-floating notes). Local-first, in a normalized shape (flat lists,
 * UUIDs, created/updated stamps on every record) so the Focuship API can back it up
 * later without a rewrite.
 *
 * The store mirrors src/lib/store.ts: module-level state, a `useNotes` hook over
 * `useSyncExternalStore`, all mutations through `notesActions.*`, persisted to
 * localStorage under its own key so audio state and notes never trip each other.
 * Another browser tab writing the same key is picked up through the `storage` event.
 */

export type EntityKind = "prompt" | "response" | "question" | "note";

export interface NotesProject {
  id: string;
  name: string;
  /** Dot color from the palette. */
  color: string;
  createdAt: number;
  updatedAt: number;
  order: number;
}

export interface NotesThread {
  id: string;
  projectId: string;
  title: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  order: number;
}

export interface NotesEntity {
  id: string;
  threadId: string;
  kind: EntityKind;
  text: string;
  /** The entity it nests under (child question) or attaches to (note); null = top level of the thread. */
  parentId: string | null;
  /** Only questions track whether they have been asked. */
  asked: boolean;
  createdAt: number;
  updatedAt: number;
  /** Order among siblings (same threadId + parentId). */
  order: number;
}

/** A short message about the last change; `undo` when that change can be taken back. */
export interface NotesToast {
  id: number;
  message: string;
  undo: boolean;
}

export interface NotesState {
  projects: NotesProject[];
  threads: NotesThread[];
  entities: NotesEntity[];
  activeProjectId: string | null;
  activeThreadId: string | null;
  toast: NotesToast | null;
  hydrated: boolean;
}

const STORAGE_KEY = "focuship:notes:v1";
const STORAGE_VERSION = 1;

export const PROJECT_COLORS = ["#f08a4b", "#9cc3b0", "#c9b7e3", "#c9b28f", "#8fb3d9", "#d98f8f"];

const initialState: NotesState = {
  projects: [],
  threads: [],
  entities: [],
  activeProjectId: null,
  activeThreadId: null,
  toast: null,
  hydrated: false,
};

let state = initialState;
const listeners = new Set<() => void>();
/** What a destructive action replaced, so the toast's Undo can put it back. Never persisted. */
let undoSnapshot: Pick<NotesState, "projects" | "threads" | "entities" | "activeProjectId" | "activeThreadId"> | null = null;
let toastSeq = 0;

function uid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // randomUUID needs a secure context; a dev server opened over a LAN address is not one.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}
const now = () => Date.now();

function set(patch: Partial<NotesState>, save = true) {
  state = { ...state, ...patch };
  if (save) persist();
  listeners.forEach((listener) => listener());
}

function persist() {
  if (!state.hydrated) return;
  try {
    localStorage.setItem(STORAGE_KEY, serialize(false));
  } catch {}
}

function serialize(pretty: boolean): string {
  const doc = { version: STORAGE_VERSION, projects: state.projects, threads: state.threads, entities: state.entities };
  return pretty ? JSON.stringify(doc, null, 2) : JSON.stringify(doc);
}

/** Remembers the current records so the next toast can offer Undo. */
function snapshot() {
  const { projects, threads, entities, activeProjectId, activeThreadId } = state;
  undoSnapshot = { projects, threads, entities, activeProjectId, activeThreadId };
}

function toast(message: string, undo = false): NotesToast {
  if (!undo) undoSnapshot = null;
  return { id: ++toastSeq, message, undo };
}

// Structure helpers -----------------------------------------------------------

/** A thread's entities whose parent is `parentId`, in order. */
export function childrenOf(entities: NotesEntity[], threadId: string, parentId: string | null): NotesEntity[] {
  return entities.filter((e) => e.threadId === threadId && e.parentId === parentId).sort((a, b) => a.order - b.order);
}

/** The ids of an entity and everything nested under it. */
function subtree(entities: NotesEntity[], id: string): Set<string> {
  const ids = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of entities) {
      if (e.parentId && ids.has(e.parentId) && !ids.has(e.id)) {
        ids.add(e.id);
        grew = true;
      }
    }
  }
  return ids;
}

/**
 * Reindexes the children of (threadId, parentId) 0..n-1, optionally moving `insertId`
 * to `insertIndex` first. Returns a new entities array; nothing else changes.
 */
function reindexChildren(
  entities: NotesEntity[],
  threadId: string,
  parentId: string | null,
  insertId?: string,
  insertIndex?: number,
): NotesEntity[] {
  const children = childrenOf(entities, threadId, parentId);
  if (insertId !== undefined) {
    const at = children.findIndex((e) => e.id === insertId);
    if (at >= 0) {
      const [moved] = children.splice(at, 1);
      const idx = insertIndex === undefined ? children.length : Math.max(0, Math.min(insertIndex, children.length));
      children.splice(idx, 0, moved);
    }
  }
  const rank = new Map(children.map((e, i) => [e.id, i]));
  return entities.map((e) => (rank.has(e.id) && e.order !== rank.get(e.id) ? { ...e, order: rank.get(e.id)! } : e));
}

/** Bump a thread's updatedAt. */
function touch(threads: NotesThread[], threadId: string): NotesThread[] {
  return threads.map((t) => (t.id === threadId ? { ...t, updatedAt: now() } : t));
}

function inboxProject(): NotesProject {
  const t = now();
  return { id: uid(), name: "Inbox", color: PROJECT_COLORS[0], createdAt: t, updatedAt: t, order: 0 };
}

/** Threads in the order they are listed: project order, pinned first, then thread order. */
export function sortThreads(threads: NotesThread[], projects: NotesProject[]): NotesThread[] {
  const projectRank = new Map([...projects].sort((a, b) => a.order - b.order).map((p, i) => [p.id, i]));
  return [...threads].sort(
    (a, b) =>
      (projectRank.get(a.projectId) ?? 0) - (projectRank.get(b.projectId) ?? 0) ||
      Number(b.pinned) - Number(a.pinned) ||
      a.order - b.order,
  );
}

// Sanitizers ------------------------------------------------------------------
// Saved JSON is user-editable and may predate schema changes; never trust it.

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

function sanitizeProjects(raw: unknown): NotesProject[] {
  if (!Array.isArray(raw)) return [];
  const out: NotesProject[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.name !== "string" || seen.has(item.id)) continue;
    seen.add(item.id);
    const createdAt = num(item.createdAt, 0);
    out.push({
      id: item.id,
      name: item.name.trim() || "Untitled",
      color: typeof item.color === "string" && /^#[0-9a-f]{3,8}$/i.test(item.color) ? item.color : PROJECT_COLORS[0],
      createdAt,
      updatedAt: num(item.updatedAt, createdAt),
      order: num(item.order, 0),
    });
  }
  return out;
}

function sanitizeThreads(raw: unknown): NotesThread[] {
  if (!Array.isArray(raw)) return [];
  const out: NotesThread[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.projectId !== "string" || seen.has(item.id)) continue;
    seen.add(item.id);
    const createdAt = num(item.createdAt, 0);
    out.push({
      id: item.id,
      projectId: item.projectId,
      title: typeof item.title === "string" && item.title.trim() ? item.title.trim() : "Untitled",
      pinned: item.pinned === true,
      createdAt,
      updatedAt: num(item.updatedAt, createdAt),
      order: num(item.order, 0),
    });
  }
  return out;
}

function sanitizeEntities(raw: unknown): NotesEntity[] {
  if (!Array.isArray(raw)) return [];
  const out: NotesEntity[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.threadId !== "string" || typeof item.text !== "string") continue;
    if (item.kind !== "prompt" && item.kind !== "response" && item.kind !== "question" && item.kind !== "note") continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const createdAt = num(item.createdAt, 0);
    out.push({
      id: item.id,
      threadId: item.threadId,
      kind: item.kind,
      text: item.text,
      parentId: typeof item.parentId === "string" ? item.parentId : null,
      asked: item.kind === "question" && item.asked === true,
      createdAt,
      updatedAt: num(item.updatedAt, createdAt),
      order: num(item.order, 0),
    });
  }
  // A parent that is missing, in another thread, or part of a cycle would hide the entity: lift it to the top level.
  const byId = new Map(out.map((e) => [e.id, e]));
  return out.map((e) => {
    let parent = e.parentId;
    const path = new Set<string>([e.id]);
    while (parent) {
      const p = byId.get(parent);
      if (!p || p.threadId !== e.threadId || path.has(parent)) return { ...e, parentId: null };
      path.add(parent);
      parent = p.parentId;
    }
    return e;
  });
}

/** Sanitized, linked records from a saved or imported document. */
function readDocument(doc: { projects?: unknown; threads?: unknown; entities?: unknown }) {
  const projects = sanitizeProjects(doc.projects);
  const projectIds = new Set(projects.map((p) => p.id));
  const threads = sanitizeThreads(doc.threads).filter((t) => projectIds.has(t.projectId));
  const threadIds = new Set(threads.map((t) => t.id));
  const entities = sanitizeEntities(doc.entities).filter((e) => threadIds.has(e.threadId));
  return { projects, threads, entities };
}

/** Keeps the current selection when it still exists, otherwise picks the first project and its first thread. */
function selection(projects: NotesProject[], threads: NotesThread[], projectId: string | null, threadId: string | null) {
  const activeProjectId = projects.find((p) => p.id === projectId)?.id ?? [...projects].sort((a, b) => a.order - b.order)[0]?.id ?? null;
  const inProject = sortThreads(
    threads.filter((t) => t.projectId === activeProjectId),
    projects,
  );
  const activeThreadId = inProject.find((t) => t.id === threadId)?.id ?? inProject[0]?.id ?? null;
  return { activeProjectId, activeThreadId };
}

let syncing = false;
/** Another tab saved notes: take its records, keep this tab's selection where it still exists. */
function onStorage(e: StorageEvent) {
  if (e.key !== STORAGE_KEY || e.newValue === null) return;
  let doc: unknown;
  try {
    doc = JSON.parse(e.newValue);
  } catch {
    return;
  }
  if (!isRecord(doc)) return;
  const { projects, threads, entities } = readDocument(doc);
  if (!projects.length) return;
  // An undo from before would bring back this tab's older copy over the other tab's work.
  undoSnapshot = null;
  set(
    {
      projects,
      threads,
      entities,
      ...selection(projects, threads, state.activeProjectId, state.activeThreadId),
      toast: state.toast?.undo ? null : state.toast,
    },
    false,
  );
}

// Actions ---------------------------------------------------------------------

export const notesActions = {
  /** Loads saved notes once, and follows changes other tabs make. An empty notebook gets an "Inbox" project. */
  hydrate() {
    if (state.hydrated) return;
    let saved: unknown = {};
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    } catch {}
    let { projects, threads, entities } = readDocument(isRecord(saved) ? saved : {});
    if (projects.length === 0) {
      projects = [inboxProject()];
      threads = [];
      entities = [];
    }
    set({ projects, threads, entities, ...selection(projects, threads, null, null), hydrated: true });
    if (!syncing && typeof window !== "undefined") {
      syncing = true;
      window.addEventListener("storage", onStorage);
    }
  },

  createProject(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const order = state.projects.reduce((max, p) => Math.max(max, p.order), -1) + 1;
    const t = now();
    const project: NotesProject = {
      id: uid(),
      name: trimmed,
      color: PROJECT_COLORS[state.projects.length % PROJECT_COLORS.length],
      createdAt: t,
      updatedAt: t,
      order,
    };
    set({ projects: [...state.projects, project], activeProjectId: project.id, activeThreadId: null, toast: null });
  },

  renameProject(id: string, name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    set({ projects: state.projects.map((p) => (p.id === id && p.name !== trimmed ? { ...p, name: trimmed, updatedAt: now() } : p)) });
  },

  /** Deletes a project with its threads and their entities (undoable). The last project is replaced by an empty Inbox. */
  deleteProject(id: string) {
    const project = state.projects.find((p) => p.id === id);
    if (!project) return;
    snapshot();
    let projects = state.projects.filter((p) => p.id !== id);
    const threadIds = new Set(state.threads.filter((t) => t.projectId === id).map((t) => t.id));
    const threads = state.threads.filter((t) => t.projectId !== id);
    const entities = state.entities.filter((e) => !threadIds.has(e.threadId));
    if (projects.length === 0) projects = [inboxProject()];
    const keep = state.activeProjectId === id ? null : state.activeProjectId;
    set({ projects, threads, entities, ...selection(projects, threads, keep, state.activeThreadId), toast: toast(`Deleted “${project.name}”`, true) });
  },

  createThread(projectId: string, title: string) {
    const trimmed = title.trim();
    const project = state.projects.find((p) => p.id === projectId);
    if (!project || !trimmed) return;
    const siblings = state.threads.filter((t) => t.projectId === projectId);
    const order = siblings.reduce((max, t) => Math.max(max, t.order), -1) + 1;
    const t = now();
    const thread: NotesThread = { id: uid(), projectId, title: trimmed, pinned: false, createdAt: t, updatedAt: t, order };
    set({ threads: [...state.threads, thread], activeProjectId: projectId, activeThreadId: thread.id, toast: null });
  },

  renameThread(id: string, title: string) {
    const trimmed = title.trim();
    if (!trimmed) return;
    set({ threads: state.threads.map((t) => (t.id === id && t.title !== trimmed ? { ...t, title: trimmed, updatedAt: now() } : t)) });
  },

  /** Deletes a thread and its entities (undoable). */
  deleteThread(id: string) {
    const thread = state.threads.find((t) => t.id === id);
    if (!thread) return;
    snapshot();
    const threads = state.threads.filter((t) => t.id !== id);
    const entities = state.entities.filter((e) => e.threadId !== id);
    const keep = state.activeThreadId === id ? null : state.activeThreadId;
    set({ threads, entities, ...selection(state.projects, threads, state.activeProjectId, keep), toast: toast(`Deleted “${thread.title}”`, true) });
  },

  selectProject(id: string) {
    if (!state.projects.some((p) => p.id === id) || id === state.activeProjectId) return;
    set(selection(state.projects, state.threads, id, null), false);
  },

  selectThread(id: string) {
    const thread = state.threads.find((t) => t.id === id);
    if (!thread) return;
    set({ activeThreadId: id, activeProjectId: thread.projectId }, false);
  },

  togglePin(id: string) {
    set({ threads: state.threads.map((t) => (t.id === id ? { ...t, pinned: !t.pinned, updatedAt: now() } : t)) });
  },

  /** Adds an entity to a thread. `parentId` nests a question under a response/question, or attaches a note. Returns its id. */
  addEntity(threadId: string, kind: EntityKind, text: string, parentId: string | null = null, index?: number): string | null {
    const thread = state.threads.find((t) => t.id === threadId);
    const trimmed = text.trim();
    if (!thread || !trimmed) return null;
    if (parentId !== null && !state.entities.some((e) => e.id === parentId && e.threadId === threadId)) return null;
    const siblings = childrenOf(state.entities, threadId, parentId);
    const order = index === undefined ? siblings.length : Math.max(0, Math.min(index, siblings.length));
    const t = now();
    const entity: NotesEntity = { id: uid(), threadId, kind, text: trimmed, parentId, asked: false, createdAt: t, updatedAt: t, order };
    const entities = reindexChildren([...state.entities, entity], threadId, parentId, entity.id, order);
    set({ entities, threads: touch(state.threads, threadId), activeThreadId: threadId, toast: null });
    return entity.id;
  },

  /** Saves new text; empty text deletes the entity (undoable). */
  updateEntity(id: string, text: string) {
    const entity = state.entities.find((e) => e.id === id);
    if (!entity) return;
    const trimmed = text.trim();
    if (trimmed === entity.text) return;
    if (!trimmed) {
      notesActions.deleteEntity(id);
      return;
    }
    set({
      entities: state.entities.map((e) => (e.id === id ? { ...e, text: trimmed, updatedAt: now() } : e)),
      threads: touch(state.threads, entity.threadId),
    });
  },

  /** Deletes an entity and everything nested under it (child questions, attached notes); undoable. */
  deleteEntity(id: string) {
    const entity = state.entities.find((e) => e.id === id);
    if (!entity) return;
    snapshot();
    const remove = subtree(state.entities, id);
    const entities = reindexChildren(
      state.entities.filter((e) => !remove.has(e.id)),
      entity.threadId,
      entity.parentId,
    );
    const label = entity.kind === "question" ? "question" : entity.kind;
    const extra = remove.size > 1 ? ` and ${remove.size - 1} nested` : "";
    set({ entities, threads: touch(state.threads, entity.threadId), toast: toast(`Deleted ${label}${extra}`, true) });
  },

  toggleAsked(id: string) {
    set({
      entities: state.entities.map((e) => (e.id === id && e.kind === "question" ? { ...e, asked: !e.asked, updatedAt: now() } : e)),
    });
  },

  /**
   * Reorders within siblings, or reattaches an entity under a different parent in the same thread
   * (a free-floating note attaching to a prompt, say). Never under itself or its own descendants.
   */
  moveEntity(id: string, parentId: string | null, index: number) {
    const target = state.entities.find((e) => e.id === id);
    if (!target) return;
    if (parentId !== null) {
      const parent = state.entities.find((e) => e.id === parentId);
      if (!parent || parent.threadId !== target.threadId || subtree(state.entities, id).has(parentId)) return;
    }
    const oldParentId = target.parentId;
    let entities = state.entities.map((e) => (e.id === id ? { ...e, parentId, updatedAt: now() } : e));
    entities = reindexChildren(entities, target.threadId, parentId, id, index);
    if (oldParentId !== parentId) entities = reindexChildren(entities, target.threadId, oldParentId);
    set({ entities });
  },

  /** Replaces everything with an exported backup (undoable); returns an error message, or null on success. */
  importNotes(json: string): string | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      return "That file isn’t valid JSON.";
    }
    if (!isRecord(parsed)) return "That backup has no notes.";
    const { projects, threads, entities } = readDocument(parsed);
    if (projects.length === 0) return "That backup has no notes.";
    if (state.hydrated) snapshot();
    const count = threads.length;
    set({
      projects,
      threads,
      entities,
      ...selection(projects, threads, null, null),
      hydrated: true,
      toast: toast(`Imported ${projects.length} ${projects.length === 1 ? "project" : "projects"}, ${count} ${count === 1 ? "thread" : "threads"}`, state.hydrated),
    });
    return null;
  },

  /** Takes back the last delete or import. */
  undo() {
    if (!undoSnapshot) return;
    const restored = undoSnapshot;
    undoSnapshot = null;
    set({ ...restored, toast: null });
  },

  /** Shows a short message (copy confirmations, import errors). */
  notify(message: string) {
    set({ toast: toast(message) }, false);
  },

  dismissToast(id?: number) {
    if (!state.toast || (id !== undefined && state.toast.id !== id)) return;
    undoSnapshot = null;
    set({ toast: null }, false);
  },
};

/** One thread as Markdown: prompts and responses as sections, questions as a checklist, notes as quotes. */
export function threadMarkdown(thread: NotesThread, entities: NotesEntity[]): string {
  const lines: string[] = [`# ${thread.title}`];
  const walk = (parentId: string | null, depth: number) => {
    for (const e of childrenOf(entities, thread.id, parentId)) {
      const indent = "  ".repeat(depth);
      if (e.kind === "prompt" || e.kind === "response") {
        lines.push("", `## ${e.kind === "prompt" ? "Prompt" : "Response"}`, "", e.text);
        walk(e.id, 0);
      } else if (e.kind === "question") {
        if (depth === 0) lines.push("");
        lines.push(`${indent}- [${e.asked ? "x" : " "}] ${e.text.replace(/\n/g, `\n${indent}  `)}`);
        walk(e.id, depth + 1);
      } else {
        lines.push("", ...e.text.split("\n").map((line) => `${indent}> ${line}`));
      }
    }
  };
  walk(null, 0);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
}

/** Everything, as a pretty-printed backup file. */
export function exportNotes(): string {
  return serialize(true);
}

/**
 * Threads matching a query, in the order threads are listed (project order, pinned first, then thread order).
 * A thread matches its title or any entity's text; the case-insensitive query is trimmed.
 */
export function searchThreads(s: Pick<NotesState, "projects" | "threads" | "entities">, query: string): NotesThread[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits = new Set(s.entities.filter((e) => e.text.toLowerCase().includes(q)).map((e) => e.threadId));
  return sortThreads(
    s.threads.filter((t) => hits.has(t.id) || t.title.toLowerCase().includes(q)),
    s.projects,
  );
}

/** {@link searchThreads} over the current state, as ids. */
export function searchThreadIds(query: string): string[] {
  return searchThreads(state, query).map((t) => t.id);
}

// React binding ---------------------------------------------------------------

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The current state, for non-React callers (tests, the export). */
export const getNotesState = (): NotesState => state;

export function useNotes<T>(select: (s: NotesState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => select(state),
    () => select(initialState),
  );
}
