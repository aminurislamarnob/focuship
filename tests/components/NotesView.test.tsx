import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** A fresh notes store per test: it keeps module-level state. */
async function renderNotes(saved?: object) {
  vi.resetModules();
  localStorage.clear();
  if (saved) localStorage.setItem("focuship:notes:v1", JSON.stringify(saved));
  const { NotesView } = await import("@/components/NotesView");
  const notes = await import("@/lib/notes");
  const view = render(<NotesView />);
  await screen.findByRole("complementary", { name: "Threads" });
  return { ...view, notes, user: userEvent.setup() };
}

async function newThread(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(within(screen.getByRole("complementary", { name: "Threads" })).getByRole("button", { name: "New thread" }));
  await user.type(screen.getByRole("textbox", { name: "Thread title" }), `${title}{Enter}`);
}

const project = (id: string, name: string, order = 0) => ({ id, name, color: "#ffffff", createdAt: 1, order });
const thread = (id: string, projectId: string, title: string) => ({ id, projectId, title, pinned: false, createdAt: 2, updatedAt: 2, order: 0 });
const entity = (id: string, threadId: string, kind: string, text: string, parentId: string | null = null, order = 0) => ({
  id,
  threadId,
  kind,
  text,
  parentId,
  asked: false,
  createdAt: Date.UTC(2026, 10, 28, 9, 30),
  order,
});

describe("NotesView", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts with an Inbox and an empty state, and creates a thread", async () => {
    const { user } = await renderNotes();
    expect(screen.getByRole("heading", { name: "Inbox" })).toBeInTheDocument();
    expect(screen.getByText(/No threads yet/)).toBeInTheDocument();
    expect(screen.getByText("No thread open")).toBeInTheDocument();

    await newThread(user, "PWA caching");

    expect(screen.getByRole("heading", { name: "PWA caching" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /PWA caching/, current: true })).toBeInTheDocument();
    expect(screen.getByText("Nothing here yet")).toBeInTheDocument();
  });

  it("the empty state's New thread opens the title field", async () => {
    const { user } = await renderNotes();
    const editor = screen.getByRole("region", { name: "Thread" });
    await user.click(within(editor).getByRole("button", { name: "New thread" }));
    expect(screen.getByRole("textbox", { name: "Thread title" })).toHaveFocus();
  });

  it("adds a prompt from the composer, then offers a response next", async () => {
    const { user } = await renderNotes();
    await newThread(user, "T");

    const add = screen.getByRole("button", { name: "Add prompt" });
    expect(add).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: "New prompt" }), "why blob URLs?");
    await user.click(add);

    expect(screen.getByRole("article", { name: "Prompt" })).toHaveTextContent("why blob URLs?");
    expect(screen.getByRole("button", { name: "Response", pressed: true })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "New response" })).toHaveValue("");
  });

  it("adds with Ctrl+Enter and keeps line breaks", async () => {
    const { user, notes } = await renderNotes();
    await newThread(user, "T");
    await user.type(screen.getByRole("textbox", { name: "New prompt" }), "line one{Shift>}{Enter}{/Shift}line two");
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(notes.getNotesState().entities[0].text).toBe("line one\nline two");
  });

  it("nests a follow-up question under a response and checks it off", async () => {
    const { user, notes } = await renderNotes();
    await newThread(user, "T");

    await user.click(screen.getByRole("button", { name: "Response" }));
    await user.type(screen.getByRole("textbox", { name: "New response" }), "the answer");
    await user.click(screen.getByRole("button", { name: "Add response" }));

    await user.click(screen.getByRole("button", { name: "Follow-up" }));
    await user.type(screen.getByRole("textbox", { name: "New follow-up question" }), "what about range requests?{Enter}");
    expect(screen.getByText("what about range requests?")).toBeInTheDocument();
    const [response, question] = notes.getNotesState().entities;
    expect(question.parentId).toBe(response.id);

    await user.click(screen.getByRole("checkbox", { name: "Mark asked" }));
    expect(screen.getByRole("checkbox", { name: "Mark unasked" })).toBeChecked();
  });

  it("edits an entry in place; Escape cancels", async () => {
    const { user, notes } = await renderNotes({
      version: 1,
      projects: [project("p1", "A")],
      threads: [thread("t1", "p1", "T")],
      entities: [entity("e1", "t1", "prompt", "first draft")],
    });

    await user.click(screen.getByRole("button", { name: "Edit prompt" }));
    const box = screen.getByRole("textbox", { name: "Edit prompt" });
    await user.clear(box);
    await user.type(box, "thrown away{Escape}");
    expect(notes.getNotesState().entities[0].text).toBe("first draft");

    await user.click(within(screen.getByRole("article", { name: "Prompt" })).getByText("first draft"));
    await user.clear(screen.getByRole("textbox", { name: "Edit prompt" }));
    await user.type(screen.getByRole("textbox", { name: "Edit prompt" }), "final{Control>}{Enter}{/Control}");
    expect(notes.getNotesState().entities[0].text).toBe("final");
  });

  it("collapses long entries to two lines with Show all", async () => {
    const { user } = await renderNotes({
      version: 1,
      projects: [project("p1", "A")],
      threads: [thread("t1", "p1", "T")],
      entities: [entity("e1", "t1", "response", "one\ntwo\nthree\nfour")],
    });
    const showAll = screen.getByRole("button", { name: "Show all" });
    expect(showAll).toHaveAttribute("aria-expanded", "false");
    await user.click(showAll);
    expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
  });

  it("deleting a thread can be undone from the toast", async () => {
    const { user } = await renderNotes({
      version: 1,
      projects: [project("p1", "A")],
      threads: [thread("t1", "p1", "Keep me")],
      entities: [entity("e1", "t1", "prompt", "precious")],
    });

    await user.click(screen.getByRole("button", { name: "Delete thread" }));
    expect(screen.queryByRole("heading", { name: "Keep me" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Deleted “Keep me”");

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("heading", { name: "Keep me" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Prompt" })).toHaveTextContent("precious");
  });

  it("renames a thread and a project", async () => {
    const { user } = await renderNotes({
      version: 1,
      projects: [project("p1", "A")],
      threads: [thread("t1", "p1", "Old title")],
      entities: [],
    });
    await user.click(screen.getByRole("button", { name: "Rename thread" }));
    const title = screen.getByRole("textbox", { name: "Thread title" });
    await user.clear(title);
    await user.type(title, "New title{Enter}");
    expect(screen.getByRole("heading", { name: "New title" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rename project" }));
    const name = screen.getByRole("textbox", { name: "Rename project" });
    await user.clear(name);
    await user.type(name, "Work{Enter}");
    expect(screen.getByRole("heading", { name: "Work" })).toBeInTheDocument();
  });

  it("searches every project and opens a result", async () => {
    const { user } = await renderNotes({
      version: 1,
      projects: [project("p1", "Focuship"), project("p2", "Client", 1)],
      threads: [thread("t1", "p1", "Caching"), thread("t2", "p2", "Invoices")],
      entities: [entity("e1", "t2", "prompt", "Safari prints the PDF blank")],
    });
    expect(screen.getByRole("heading", { name: "Caching" })).toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: "Search notes" }), "safari");
    expect(screen.getByText("1 thread found")).toBeInTheDocument();
    const result = screen.getByRole("button", { name: /Invoices/ });
    expect(result).toHaveTextContent("Client");
    await user.click(result);
    expect(screen.getByRole("heading", { name: "Invoices" })).toBeInTheDocument();

    await user.clear(screen.getByRole("searchbox", { name: "Search notes" }));
    await user.type(screen.getByRole("searchbox", { name: "Search notes" }), "nothing like it");
    expect(screen.getByText("No matching threads.")).toBeInTheDocument();
  });

  it("attaches a free-floating note to the entry above, and detaches it", async () => {
    const { user, notes } = await renderNotes({
      version: 1,
      projects: [project("p1", "A")],
      threads: [thread("t1", "p1", "T")],
      entities: [entity("e1", "t1", "prompt", "the prompt"), entity("n1", "t1", "note", "a stray thought", null, 1)],
    });
    await user.click(screen.getByRole("button", { name: "Attach to entry above" }));
    expect(notes.getNotesState().entities.find((e) => e.id === "n1")!.parentId).toBe("e1");
    await user.click(screen.getByRole("button", { name: "Detach note" }));
    expect(notes.getNotesState().entities.find((e) => e.id === "n1")!.parentId).toBeNull();
  });

  it("imports a backup file and can undo it", async () => {
    const { user, container } = await renderNotes();
    const backup = {
      version: 1,
      projects: [project("p1", "Restored")],
      threads: [thread("t1", "p1", "From backup")],
      entities: [entity("e1", "t1", "prompt", "hello again")],
    };
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await user.upload(input, new File([JSON.stringify(backup)], "notes.json", { type: "application/json" }));

    expect(await screen.findByRole("heading", { name: "From backup" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Imported 1 project, 1 thread");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("heading", { name: "Inbox" })).toBeInTheDocument();
  });

  it("explains a file that is not a backup", async () => {
    const { user, container } = await renderNotes();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await user.upload(input, new File(["nope"], "notes.json", { type: "application/json" }));
    expect(await screen.findByText("That file isn’t valid JSON.")).toBeInTheDocument();
  });

  it("exports a dated JSON backup", async () => {
    const { user } = await renderNotes();
    const createObjectURL = vi.fn(() => "blob:backup");
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await user.click(screen.getByRole("button", { name: "Export notes" }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toMatch(/^focuship-notes-\d{4}-\d{2}-\d{2}\.json$/);
    expect(screen.getByRole("status")).toHaveTextContent("Backup downloaded");
  });
});
