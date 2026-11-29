// @vitest-environment jsdom
// The notes store's behaviour at its public seam: actions in, state (via getNotesState)
// and localStorage out. A fresh module per test keeps the module-level state isolated.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NotesEntity, NotesState } from "@/lib/notes";

const KEY = "focuship:notes:v1";

async function loadNotes(saved?: object) {
  vi.resetModules();
  localStorage.clear();
  if (saved) localStorage.setItem(KEY, JSON.stringify(saved));
  const notes = await import("@/lib/notes");
  const read = <T>(select: (s: NotesState) => T): T => select(notes.getNotesState());
  const saved$ = () => JSON.parse(localStorage.getItem(KEY) ?? "null");
  return { ...notes, read, saved: saved$ };
}

/** A hydrated store with one thread, "T", open. */
async function seed() {
  const notes = await loadNotes();
  notes.notesActions.hydrate();
  const pid = notes.read((s) => s.projects[0].id);
  notes.notesActions.createThread(pid, "T");
  const tid = notes.read((s) => s.activeThreadId)!;
  return { notes, pid, tid };
}

const project = (id: string, name: string, order = 0) => ({ id, name, color: "#ffffff", createdAt: 1, order });
const thread = (id: string, projectId: string, title: string, extra: object = {}) => ({
  id,
  projectId,
  title,
  pinned: false,
  createdAt: 2,
  updatedAt: 2,
  order: 0,
  ...extra,
});
const entity = (id: string, threadId: string, kind: string, text: string, parentId: string | null = null, order = 0) => ({
  id,
  threadId,
  kind,
  text,
  parentId,
  asked: false,
  createdAt: 3,
  order,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("hydrate", () => {
  it("seeds an Inbox project on first visit", async () => {
    const notes = await loadNotes();
    notes.notesActions.hydrate();
    const state = notes.read((s) => s);
    expect(state.hydrated).toBe(true);
    expect(state.projects).toHaveLength(1);
    expect(state.projects[0].name).toBe("Inbox");
    expect(state.activeProjectId).toBe(state.projects[0].id);
    expect(state.activeThreadId).toBeNull();
  });

  it("restores saved projects, threads and entities, opening the first thread", async () => {
    const notes = await loadNotes({
      version: 1,
      projects: [project("p1", "Focuship")],
      threads: [thread("t1", "p1", "Caching")],
      entities: [entity("e1", "t1", "prompt", "why blob URLs?")],
    });
    notes.notesActions.hydrate();
    expect(notes.read((s) => s.projects[0].name)).toBe("Focuship");
    expect(notes.read((s) => s.threads[0].title)).toBe("Caching");
    expect(notes.read((s) => s.entities[0].text)).toBe("why blob URLs?");
    expect(notes.read((s) => s.activeThreadId)).toBe("t1");
    // Older records without updatedAt take their createdAt.
    expect(notes.read((s) => s.entities[0].updatedAt)).toBe(3);
  });

  it("drops entities whose thread or project is missing (corrupt storage)", async () => {
    const notes = await loadNotes({
      version: 1,
      projects: [project("p1", "A")],
      threads: [thread("t1", "gone", "orphan thread")],
      entities: [entity("e1", "t1", "note", "orphan")],
    });
    notes.notesActions.hydrate();
    expect(notes.read((s) => s.threads)).toHaveLength(0);
    expect(notes.read((s) => s.entities)).toHaveLength(0);
  });

  it("gives an emptied notebook a fresh Inbox instead of failing", async () => {
    const notes = await loadNotes({ version: 1, projects: [], threads: [], entities: [] });
    expect(() => notes.notesActions.hydrate()).not.toThrow();
    expect(notes.read((s) => s.projects.map((p) => p.name))).toEqual(["Inbox"]);
  });

  it("survives unreadable storage", async () => {
    vi.resetModules();
    localStorage.setItem(KEY, "{not json");
    const notes = await import("@/lib/notes");
    notes.notesActions.hydrate();
    expect(notes.getNotesState().projects).toHaveLength(1);
  });

  it("lifts an entity whose parent is missing or part of a cycle to the top level", async () => {
    const notes = await loadNotes({
      version: 1,
      projects: [project("p1", "A")],
      threads: [thread("t1", "p1", "T")],
      entities: [
        entity("a", "t1", "question", "a", "b"),
        entity("b", "t1", "question", "b", "a"),
        entity("c", "t1", "note", "c", "nowhere"),
      ],
    });
    notes.notesActions.hydrate();
    const top = notes.childrenOf(notes.read((s) => s.entities), "t1", null).map((e: NotesEntity) => e.id);
    expect(top).toEqual(expect.arrayContaining(["a", "b", "c"]));
  });

  it("follows notes another tab saves", async () => {
    const { notes, tid } = await seed();
    notes.notesActions.addEntity(tid, "prompt", "mine");
    const other = { ...notes.saved(), entities: [...notes.saved().entities, entity("x", tid, "note", "from the other tab", null, 1)] };
    window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: JSON.stringify(other) }));
    expect(notes.read((s) => s.entities.map((e) => e.text))).toEqual(["mine", "from the other tab"]);
    expect(notes.read((s) => s.activeThreadId)).toBe(tid);
  });
});

describe("projects and threads", () => {
  it("creates a project, selects it, and persists", async () => {
    const notes = await loadNotes();
    notes.notesActions.hydrate();
    notes.notesActions.createProject("Client work");
    const created = notes.read((s) => s.projects[1]);
    expect(created.name).toBe("Client work");
    expect(notes.read((s) => s.activeProjectId)).toBe(created.id);
    expect(notes.saved().projects.map((p: { name: string }) => p.name)).toContain("Client work");
  });

  it("renames projects and threads, ignoring blank names", async () => {
    const { notes, pid, tid } = await seed();
    notes.notesActions.renameProject(pid, "  Work  ");
    notes.notesActions.renameThread(tid, "Caching");
    notes.notesActions.renameThread(tid, "   ");
    expect(notes.read((s) => s.projects[0].name)).toBe("Work");
    expect(notes.read((s) => s.threads[0].title)).toBe("Caching");
  });

  it("creating a thread selects the thread and its project", async () => {
    const { notes, pid } = await seed();
    expect(notes.read((s) => s.threads)).toHaveLength(1);
    expect(notes.read((s) => s.activeThreadId)).toBe(notes.read((s) => s.threads[0].id));
    expect(notes.read((s) => s.activeProjectId)).toBe(pid);
  });

  it("ignores a thread for a missing project and empty titles", async () => {
    const notes = await loadNotes();
    notes.notesActions.hydrate();
    notes.notesActions.createThread("nope", "x");
    notes.notesActions.createThread(notes.read((s) => s.projects[0].id), "   ");
    expect(notes.read((s) => s.threads)).toHaveLength(0);
  });

  it("selecting a project opens its first thread, pinned ones first", async () => {
    const notes = await loadNotes({
      version: 1,
      projects: [project("p1", "A"), project("p2", "B", 1)],
      threads: [thread("t1", "p1", "one"), thread("t2", "p2", "two"), thread("t3", "p2", "three", { pinned: true, order: 1 })],
      entities: [],
    });
    notes.notesActions.hydrate();
    notes.notesActions.selectProject("p2");
    expect(notes.read((s) => s.activeThreadId)).toBe("t3");
  });

  it("deleting a thread opens a sibling, and Undo brings it back", async () => {
    const { notes, pid, tid } = await seed();
    notes.notesActions.addEntity(tid, "prompt", "keep me");
    notes.notesActions.createThread(pid, "Other");
    notes.notesActions.selectThread(tid);
    notes.notesActions.deleteThread(tid);
    expect(notes.read((s) => s.threads.map((t) => t.title))).toEqual(["Other"]);
    expect(notes.read((s) => s.entities)).toHaveLength(0);
    expect(notes.read((s) => s.activeThreadId)).toBe(notes.read((s) => s.threads[0].id));
    expect(notes.read((s) => s.toast)).toMatchObject({ message: "Deleted “T”", undo: true });

    notes.notesActions.undo();
    expect(notes.read((s) => s.threads.map((t) => t.title)).sort()).toEqual(["Other", "T"]);
    expect(notes.read((s) => s.entities.map((e) => e.text))).toEqual(["keep me"]);
    expect(notes.read((s) => s.activeThreadId)).toBe(tid);
    expect(notes.saved().entities).toHaveLength(1);
  });

  it("deleting a project removes its threads and entities; the last one leaves an empty Inbox", async () => {
    const { notes, pid, tid } = await seed();
    notes.notesActions.addEntity(tid, "prompt", "p");
    notes.notesActions.deleteProject(pid);
    expect(notes.read((s) => s.projects.map((p) => p.name))).toEqual(["Inbox"]);
    expect(notes.read((s) => s.projects[0].id)).not.toBe(pid);
    expect(notes.read((s) => s.threads)).toHaveLength(0);
    expect(notes.read((s) => s.entities)).toHaveLength(0);

    notes.notesActions.undo();
    expect(notes.read((s) => s.projects.map((p) => p.id))).toEqual([pid]);
    expect(notes.read((s) => s.entities)).toHaveLength(1);
  });

  it("a dismissed toast can no longer undo", async () => {
    const { notes, tid } = await seed();
    notes.notesActions.deleteThread(tid);
    notes.notesActions.dismissToast();
    notes.notesActions.undo();
    expect(notes.read((s) => s.threads)).toHaveLength(0);
  });

  it("pins and unpins", async () => {
    const { notes, tid } = await seed();
    notes.notesActions.togglePin(tid);
    expect(notes.read((s) => s.threads[0].pinned)).toBe(true);
    notes.notesActions.togglePin(tid);
    expect(notes.read((s) => s.threads[0].pinned)).toBe(false);
  });
});

describe("entities", () => {
  it("appends entities in order and nests questions", async () => {
    const { notes, tid } = await seed();
    notes.notesActions.addEntity(tid, "prompt", "first");
    const respId = notes.notesActions.addEntity(tid, "response", "second")!;
    const childId = notes.notesActions.addEntity(tid, "question", "child q", respId)!;
    notes.notesActions.addEntity(tid, "question", "grandchild", childId);

    const all = notes.read((s) => s.entities);
    expect(notes.childrenOf(all, tid, null).map((e: NotesEntity) => e.kind)).toEqual(["prompt", "response"]);
    expect(notes.childrenOf(all, tid, respId).map((e: NotesEntity) => e.text)).toEqual(["child q"]);
    expect(notes.childrenOf(all, tid, childId).map((e: NotesEntity) => e.text)).toEqual(["grandchild"]);
  });

  it("rejects empty text and parents from another thread", async () => {
    const { notes, pid, tid } = await seed();
    expect(notes.notesActions.addEntity(tid, "note", "   ")).toBeNull();
    const elsewhere = notes.notesActions.addEntity(tid, "response", "r")!;
    notes.notesActions.createThread(pid, "Other");
    const other = notes.read((s) => s.activeThreadId)!;
    expect(notes.notesActions.addEntity(other, "question", "q", elsewhere)).toBeNull();
    expect(notes.read((s) => s.entities)).toHaveLength(1);
  });

  it("edits text, and clearing the text deletes the entity", async () => {
    const { notes, tid } = await seed();
    const id = notes.notesActions.addEntity(tid, "prompt", "draft")!;
    notes.notesActions.updateEntity(id, "  final  ");
    expect(notes.read((s) => s.entities[0].text)).toBe("final");
    notes.notesActions.updateEntity(id, "   ");
    expect(notes.read((s) => s.entities)).toHaveLength(0);
  });

  it("toggles a question's asked flag, and only a question's", async () => {
    const { notes, tid } = await seed();
    const q = notes.notesActions.addEntity(tid, "question", "q")!;
    notes.notesActions.toggleAsked(q);
    expect(notes.read((s) => s.entities[0].asked)).toBe(true);
    const p = notes.notesActions.addEntity(tid, "prompt", "p")!;
    notes.notesActions.toggleAsked(p);
    expect(notes.read((s) => s.entities[1].asked)).toBe(false);
  });

  it("deleting an entity cascades to children and attached notes, and Undo restores them", async () => {
    const { notes, tid } = await seed();
    const r = notes.notesActions.addEntity(tid, "response", "r")!;
    const q1 = notes.notesActions.addEntity(tid, "question", "q1", r)!;
    notes.notesActions.addEntity(tid, "question", "q2", q1);
    notes.notesActions.addEntity(tid, "note", "sticky", r);
    expect(notes.read((s) => s.entities)).toHaveLength(4);
    notes.notesActions.deleteEntity(r);
    expect(notes.read((s) => s.entities)).toHaveLength(0);
    expect(notes.read((s) => s.toast?.message)).toBe("Deleted response and 3 nested");
    notes.notesActions.undo();
    expect(notes.read((s) => s.entities)).toHaveLength(4);
  });

  it("deleting closes the gap in the siblings' order", async () => {
    const { notes, tid } = await seed();
    notes.notesActions.addEntity(tid, "question", "a");
    const b = notes.notesActions.addEntity(tid, "question", "b")!;
    notes.notesActions.addEntity(tid, "question", "c");
    notes.notesActions.deleteEntity(b);
    expect(notes.childrenOf(notes.read((s) => s.entities), tid, null).map((e: NotesEntity) => [e.text, e.order])).toEqual([
      ["a", 0],
      ["c", 1],
    ]);
  });

  it("moveEntity reorders siblings", async () => {
    const { notes, tid } = await seed();
    const a = notes.notesActions.addEntity(tid, "question", "a")!;
    const b = notes.notesActions.addEntity(tid, "question", "b")!;
    const c = notes.notesActions.addEntity(tid, "question", "c")!;
    notes.notesActions.moveEntity(c, null, 0);
    expect(notes.childrenOf(notes.read((s) => s.entities), tid, null).map((e: NotesEntity) => e.id)).toEqual([c, a, b]);
  });

  it("moveEntity reattaches a note under a different parent (free float)", async () => {
    const { notes, tid } = await seed();
    const r = notes.notesActions.addEntity(tid, "response", "r")!;
    const p = notes.notesActions.addEntity(tid, "prompt", "p")!;
    const note = notes.notesActions.addEntity(tid, "note", "sticky", r)!;
    notes.notesActions.moveEntity(note, p, 0);
    expect(notes.childrenOf(notes.read((s) => s.entities), tid, p).map((e: NotesEntity) => e.id)).toEqual([note]);
    expect(notes.childrenOf(notes.read((s) => s.entities), tid, r)).toHaveLength(0);
    notes.notesActions.moveEntity(note, null, Number.MAX_SAFE_INTEGER);
    expect(notes.childrenOf(notes.read((s) => s.entities), tid, null).map((e: NotesEntity) => e.id)).toEqual([r, p, note]);
  });

  it("moveEntity never nests an entity under itself or its descendants", async () => {
    const { notes, tid } = await seed();
    const q = notes.notesActions.addEntity(tid, "question", "q")!;
    const child = notes.notesActions.addEntity(tid, "question", "child", q)!;
    notes.notesActions.moveEntity(q, child, 0);
    notes.notesActions.moveEntity(q, q, 0);
    expect(notes.read((s) => s.entities.find((e) => e.id === q)!.parentId)).toBeNull();
  });
});

describe("export and import", () => {
  it("round-trips everything through exportNotes and importNotes", async () => {
    const { notes, tid } = await seed();
    notes.notesActions.addEntity(tid, "prompt", "hello");
    const q = notes.notesActions.addEntity(tid, "question", "asked?", null)!;
    notes.notesActions.toggleAsked(q);

    const exported = notes.exportNotes();

    const fresh = await loadNotes();
    fresh.notesActions.hydrate();
    expect(fresh.notesActions.importNotes(exported)).toBeNull();
    expect(fresh.read((s) => s.projects)).toHaveLength(1);
    expect(fresh.read((s) => s.threads)).toHaveLength(1);
    expect(fresh.read((s) => s.entities).map((e: NotesEntity) => e.text)).toEqual(["hello", "asked?"]);
    expect(fresh.read((s) => s.entities[1].asked)).toBe(true);
    expect(fresh.read((s) => s.activeThreadId)).toBe(tid);
  });

  it("an import can be undone", async () => {
    const { notes, tid } = await seed();
    notes.notesActions.addEntity(tid, "prompt", "before");
    const backup = JSON.stringify({ version: 1, projects: [project("p9", "Imported")], threads: [], entities: [] });
    expect(notes.notesActions.importNotes(backup)).toBeNull();
    expect(notes.read((s) => s.projects.map((p) => p.name))).toEqual(["Imported"]);
    expect(notes.read((s) => s.toast)).toMatchObject({ message: "Imported 1 project, 0 threads", undo: true });
    notes.notesActions.undo();
    expect(notes.read((s) => s.entities.map((e) => e.text))).toEqual(["before"]);
  });

  it("rejects invalid JSON and empty backups", async () => {
    const notes = await loadNotes();
    notes.notesActions.hydrate();
    expect(notes.notesActions.importNotes("not json")).toBe("That file isn’t valid JSON.");
    expect(notes.notesActions.importNotes("{}")).toBe("That backup has no notes.");
    expect(notes.notesActions.importNotes("[1,2]")).toBe("That backup has no notes.");
    expect(notes.read((s) => s.projects[0].name)).toBe("Inbox");
  });
});

describe("search", () => {
  it("matches a thread by title or entity text, case-insensitively, across projects", async () => {
    const notes = await loadNotes();
    notes.notesActions.hydrate();
    const pid = notes.read((s) => s.projects[0].id);
    notes.notesActions.createThread(pid, "Caching sounds");
    const a = notes.read((s) => s.activeThreadId)!;
    notes.notesActions.createThread(pid, "Share links");
    const b = notes.read((s) => s.activeThreadId)!;
    notes.notesActions.addEntity(a, "prompt", "why blob: URLs fail on Safari");
    notes.notesActions.createProject("Client");
    const other = notes.read((s) => s.activeProjectId)!;
    notes.notesActions.createThread(other, "Safari bugs");
    const c = notes.read((s) => s.activeThreadId)!;

    expect(notes.searchThreadIds("safari")).toEqual([a, c]);
    expect(notes.searchThreadIds("caching")).toEqual([a]);
    expect(notes.searchThreadIds("  SHARE ")).toEqual([b]);
    expect(notes.searchThreadIds("")).toEqual([]);
  });

  it("lists pinned threads first within a project", async () => {
    const { notes, pid, tid } = await seed();
    notes.notesActions.createThread(pid, "T two");
    const second = notes.read((s) => s.activeThreadId)!;
    notes.notesActions.togglePin(second);
    expect(notes.searchThreadIds("t")).toEqual([second, tid]);
  });
});

describe("threadMarkdown", () => {
  it("writes prompts and responses as sections, questions as a checklist and notes as quotes", async () => {
    const { notes, tid } = await seed();
    notes.notesActions.addEntity(tid, "prompt", "Why?");
    const r = notes.notesActions.addEntity(tid, "response", "Because.")!;
    const q = notes.notesActions.addEntity(tid, "question", "And then?", r)!;
    notes.notesActions.addEntity(tid, "question", "Deeper", q);
    notes.notesActions.toggleAsked(q);
    notes.notesActions.addEntity(tid, "note", "remember this", r);
    const t = notes.read((s) => s.threads[0]);
    expect(notes.threadMarkdown(t, notes.read((s) => s.entities))).toBe(
      ["# T", "", "## Prompt", "", "Why?", "", "## Response", "", "Because.", "", "- [x] And then?", "  - [ ] Deeper", "", "> remember this", ""].join("\n"),
    );
  });
});
