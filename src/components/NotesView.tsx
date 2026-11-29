"use client";

import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerDownRight,
  CornerUpLeft,
  Download,
  FileText,
  GripVertical,
  ListPlus,
  MessageSquare,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  StickyNote,
  Trash2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import {
  childrenOf,
  exportNotes,
  notesActions,
  searchThreads,
  sortThreads,
  threadMarkdown,
  useNotes,
  type EntityKind,
  type NotesEntity,
  type NotesProject,
  type NotesThread,
} from "@/lib/notes";
import { cx } from "./ui";

const KIND: Record<EntityKind, { label: string; Icon: LucideIcon; tone: string }> = {
  prompt: { label: "Prompt", Icon: FileText, tone: "text-[#c9b7e3]" },
  response: { label: "Response", Icon: MessageSquare, tone: "text-[#9cc3b0]" },
  question: { label: "Question", Icon: ListPlus, tone: "text-faint" },
  note: { label: "Note", Icon: StickyNote, tone: "text-[#c9b28f]" },
};
const MODES: EntityKind[] = ["prompt", "response", "question", "note"];
const NOTE_DRAG = "text/x-focuship-note";

/** 44px for touch, 32px under a mouse. */
const iconButton =
  "inline-grid size-11 shrink-0 cursor-pointer place-items-center rounded-[10px] text-faint transition-colors hover:bg-white/[0.05] hover:text-fg active:bg-white/[0.08] disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent pointer-fine:size-8";
/** The small inline row actions a mouse reveals on hover. */
const rowButton =
  "inline-grid size-7 shrink-0 cursor-pointer place-items-center rounded-[7px] text-faint transition-colors hover:bg-white/[0.06] hover:text-fg active:bg-white/[0.1] disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent";
const field =
  "rounded-[12px] border border-edge bg-surface text-fg outline-none transition-colors placeholder:text-faint focus:border-muted";
const primaryButton =
  "inline-flex h-11 shrink-0 cursor-pointer items-center justify-center rounded-[12px] bg-accent px-4 text-[0.8125rem] font-semibold text-accent-ink transition-[filter,scale] hover:brightness-110 active:scale-[0.98] disabled:cursor-default disabled:opacity-40 pointer-fine:h-9";
const textButton =
  "inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-[8px] px-1.5 text-xs text-faint transition-colors hover:text-fg pointer-fine:min-h-7";
const rowReveal = "opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100";

/**
 * Below this width of the Notes area, the thread list and the open thread take turns on screen, as on phones;
 * at 768–1000px windows the sidebar leaves too little room for both side by side. (Tailwind classes repeat it as
 * `@max-[760px]/notes:` / `@min-[760px]/notes:`.)
 */
const SIDE_BY_SIDE = 760;

// Dates -------------------------------------------------------------------------

const dayTime = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayYear = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" });
const full = new Intl.DateTimeFormat("en", { dateStyle: "full", timeStyle: "short" });

/** Local time: "Nov 28, 14:05" this year, "Nov 28, 2025" before. Notes only render in the browser, never prerendered. */
function When({ ts, className }: { ts: number; className?: string }) {
  if (!ts) return null;
  const d = new Date(ts);
  const label = d.getFullYear() === new Date().getFullYear() ? dayTime.format(d) : dayYear.format(d);
  return (
    <time dateTime={d.toISOString()} title={full.format(d)} className={cx("font-mono text-[0.6875rem] whitespace-nowrap text-faint tabular-nums", className)}>
      {label}
    </time>
  );
}

// The view ------------------------------------------------------------------------

/** The Notes tab: a threads panel (projects, search, threads) beside the open thread's timeline and composer. */
export function NotesView() {
  const root = useRef<HTMLDivElement>(null);
  const hydrated = useNotes((s) => s.hydrated);
  const [threadsOpen, setThreadsOpen] = useState(true);
  const [addingThread, setAddingThread] = useState(false);

  useEffect(() => {
    notesActions.hydrate();
  }, []);

  if (!hydrated) return null;

  const startThread = () => {
    setThreadsOpen(true);
    setAddingThread(true);
  };

  return (
    <div ref={root} className="@container/notes relative flex h-full min-h-[440px] overflow-hidden rounded-[20px] border border-edge bg-bg">
      {threadsOpen && (
        <ThreadsPanel
          adding={addingThread}
          onAdding={setAddingThread}
          onCollapse={() => setThreadsOpen(false)}
          // When they take turns, opening a thread swaps the list for it.
          onOpened={() => {
            const width = root.current?.clientWidth ?? 0;
            if (width > 0 && width < SIDE_BY_SIDE) setThreadsOpen(false);
          }}
        />
      )}
      <Editor threadsOpen={threadsOpen} onToggleThreads={() => setThreadsOpen((open) => !open)} onNewThread={startThread} />
      <Toast />
    </div>
  );
}

/** The projects list under the Notes item in the app sidebar (wide screens, Notes tab only). */
export function NotesProjects() {
  const hydrated = useNotes((s) => s.hydrated);
  const projects = useNotes((s) => s.projects);
  const threads = useNotes((s) => s.threads);
  const activeProjectId = useNotes((s) => s.activeProjectId);
  const [open, setOpen] = useState(true);
  const [adding, setAdding] = useState(false);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of threads) m.set(t.projectId, (m.get(t.projectId) ?? 0) + 1);
    return m;
  }, [threads]);
  const ordered = useMemo(() => [...projects].sort((a, b) => a.order - b.order), [projects]);

  if (!hydrated) return null;

  return (
    <div className="mt-1 mb-2">
      <div className="flex items-center gap-1 pr-1 pl-2.5">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="notes-projects"
          className="flex h-8 flex-1 cursor-pointer items-center gap-2 rounded-[8px] text-[0.6875rem] font-semibold tracking-[0.08em] text-faint uppercase transition-colors hover:text-fg"
        >
          <ChevronRight className={cx("size-3.5 transition-transform", open && "rotate-90")} strokeWidth={1.75} aria-hidden />
          Projects
        </button>
        <button type="button" onClick={() => setAdding(true)} aria-label="New project" title="New project" className={iconButton}>
          <Plus className="size-4" strokeWidth={1.75} />
        </button>
      </div>

      {adding && (
        <div className="py-1 pr-1 pl-6">
          <NameInput
            label="Project name"
            placeholder="Project name"
            onSubmit={(name) => {
              notesActions.createProject(name);
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
            className="h-9 w-full px-2.5 text-[0.8125rem]"
          />
        </div>
      )}

      {open && (
        <ul id="notes-projects" className="ml-[17px] flex flex-col gap-0.5 border-l border-[#1f1f1f] pl-1.5">
          {ordered.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => notesActions.selectProject(p.id)}
                aria-current={p.id === activeProjectId ? "true" : undefined}
                className={cx(
                  "flex h-8 w-full cursor-pointer items-center gap-2 rounded-[9px] px-2.5 text-left text-[0.8125rem] transition-colors",
                  p.id === activeProjectId ? "bg-[#161616] font-[550] text-fg" : "text-muted hover:bg-white/[0.03] hover:text-fg",
                )}
              >
                <span className="size-[7px] shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="font-mono text-[0.6875rem] text-faint tabular-nums">
                  {counts.get(p.id) ?? 0}
                  <span className="sr-only"> threads</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A one-line text field that submits on Enter and gives up on Escape or an empty blur. */
function NameInput({
  label,
  placeholder,
  initial = "",
  onSubmit,
  onCancel,
  className,
}: {
  label: string;
  placeholder: string;
  initial?: string;
  onSubmit(value: string): void;
  onCancel(): void;
  className?: string;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    if (save && value.trim()) onSubmit(value);
    else onCancel();
  };
  return (
    <input
      autoFocus
      aria-label={label}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true);
        }
        if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        }
      }}
      placeholder={placeholder}
      maxLength={120}
      className={cx(field, "min-w-0", className)}
    />
  );
}

// Threads panel -----------------------------------------------------------------

function ThreadsPanel({
  adding,
  onAdding,
  onCollapse,
  onOpened,
}: {
  adding: boolean;
  onAdding(adding: boolean): void;
  onCollapse(): void;
  onOpened(): void;
}) {
  const projects = useNotes((s) => s.projects);
  const threads = useNotes((s) => s.threads);
  const entities = useNotes((s) => s.entities);
  const activeProjectId = useNotes((s) => s.activeProjectId);
  const activeThreadId = useNotes((s) => s.activeThreadId);
  const [query, setQuery] = useState("");
  const searching = query.trim().length > 0;

  const list = useMemo(
    () =>
      searching
        ? searchThreads({ projects, threads, entities }, query)
        : sortThreads(
            threads.filter((t) => t.projectId === activeProjectId),
            projects,
          ),
    [searching, query, projects, threads, entities, activeProjectId],
  );
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const activeProject = activeProjectId ? projectById.get(activeProjectId) : undefined;

  return (
    <aside aria-label="Threads" className="flex w-[288px] shrink-0 flex-col border-r border-edge bg-raised @max-[760px]/notes:w-full @max-[760px]/notes:border-r-0">
      <ProjectBar project={activeProject} projects={projects} onCollapse={onCollapse} />

      <div className={cx("mx-3 mb-2 flex h-11 items-center gap-2 px-3 pointer-fine:h-9", field)}>
        <Search className="size-3.5 shrink-0 text-faint" strokeWidth={1.75} aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          aria-label="Search notes"
          placeholder="Search all projects"
          className="h-full min-w-0 flex-1 bg-transparent text-[0.8125rem] text-fg outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
        />
        {searching && (
          <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="-mr-3 inline-grid size-11 shrink-0 cursor-pointer place-items-center rounded-[10px] text-faint hover:text-fg pointer-fine:-mr-1.5 pointer-fine:size-7">
            <X className="size-3.5" strokeWidth={1.75} />
          </button>
        )}
      </div>

      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {searching && (
          <p className="px-2.5 pt-1 pb-2 text-xs text-faint" aria-live="polite">
            {list.length === 0 ? "No matching threads." : `${list.length} ${list.length === 1 ? "thread" : "threads"} found`}
          </p>
        )}
        <ul className="flex flex-col gap-0.5">
          {list.map((t) => (
            <li key={t.id}>
              <ThreadItem
                thread={t}
                entities={entities}
                project={searching ? projectById.get(t.projectId) : undefined}
                active={t.id === activeThreadId}
                onSelect={() => {
                  notesActions.selectThread(t.id);
                  onOpened();
                }}
              />
            </li>
          ))}
        </ul>
        {!searching && list.length === 0 && (
          <p className="px-4 py-8 text-center text-[0.8125rem] leading-[1.5] text-faint">No threads yet. Start one for each conversation you want to keep.</p>
        )}
      </div>

      <div className="flex items-center gap-1 border-t border-line p-2.5">
        {adding && activeProjectId ? (
          <NameInput
            label="Thread title"
            placeholder="Thread title"
            onSubmit={(title) => {
              notesActions.createThread(activeProjectId, title);
              onAdding(false);
              setQuery("");
              onOpened();
            }}
            onCancel={() => onAdding(false)}
            className="h-11 flex-1 px-3 text-[0.8125rem] pointer-fine:h-9"
          />
        ) : (
          <button
            type="button"
            onClick={() => onAdding(true)}
            disabled={!activeProjectId}
            className="inline-flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[12px] border border-edge px-3 text-[0.8125rem] text-soft transition-colors hover:bg-white/[0.04] hover:text-fg pointer-fine:h-9"
          >
            <Plus className="size-4 shrink-0" strokeWidth={1.75} aria-hidden /> New thread
          </button>
        )}
        <BackupButtons />
      </div>
    </aside>
  );
}

/** The current project's name with rename and delete; on phones (no sidebar) also the project switcher and New project. */
function ProjectBar({ project, projects, onCollapse }: { project?: NotesProject; projects: NotesProject[]; onCollapse(): void }) {
  const [mode, setMode] = useState<null | "rename" | "new">(null);
  const ordered = useMemo(() => [...projects].sort((a, b) => a.order - b.order), [projects]);

  if (mode) {
    return (
      <div className="flex items-center gap-1 px-3 pt-3 pb-2">
        <NameInput
          label={mode === "new" ? "Project name" : "Rename project"}
          placeholder="Project name"
          initial={mode === "rename" ? (project?.name ?? "") : ""}
          onSubmit={(name) => {
            if (mode === "new") notesActions.createProject(name);
            else if (project) notesActions.renameProject(project.id, name);
            setMode(null);
          }}
          onCancel={() => setMode(null)}
          className="h-11 flex-1 px-3 text-[0.8125rem] pointer-fine:h-9"
        />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-0.5 pt-2.5 pr-1.5 pb-1.5 pl-3">
      {project && <span className="mr-1 size-[7px] shrink-0 rounded-full" style={{ background: project.color }} aria-hidden />}
      <h2 className="min-w-0 flex-1 truncate text-[0.6875rem] font-semibold tracking-[0.08em] text-faint uppercase max-md:hidden">{project?.name ?? "Notes"}</h2>
      <select
        value={project?.id ?? ""}
        onChange={(e) => notesActions.selectProject(e.target.value)}
        aria-label="Project"
        className="h-11 min-w-0 flex-1 cursor-pointer rounded-[10px] bg-transparent pr-1 text-[0.9375rem] font-semibold text-fg outline-none md:hidden"
      >
        {ordered.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <button type="button" onClick={() => setMode("new")} aria-label="New project" title="New project" className={cx(iconButton, "md:hidden")}>
        <Plus className="size-4" strokeWidth={1.75} />
      </button>
      {project && (
        <>
          <button type="button" onClick={() => setMode("rename")} aria-label="Rename project" title="Rename project" className={iconButton}>
            <Pencil className="size-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => notesActions.deleteProject(project.id)}
            aria-label="Delete project"
            title="Delete project and its threads"
            className={cx(iconButton, "hover:text-danger")}
          >
            <Trash2 className="size-3.5" strokeWidth={1.75} />
          </button>
        </>
      )}
      <button type="button" onClick={onCollapse} aria-label="Hide threads" title="Hide threads" className={cx(iconButton, "@max-[760px]/notes:hidden")}>
        <ChevronLeft className="size-4" strokeWidth={1.75} />
      </button>
    </div>
  );
}

/** Export everything as JSON, or replace everything with a backup (undoable). */
function BackupButtons() {
  const input = useRef<HTMLInputElement>(null);

  const doExport = () => {
    const blob = new Blob([exportNotes()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `focuship-notes-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notesActions.notify("Backup downloaded");
  };

  return (
    <>
      <button type="button" onClick={doExport} aria-label="Export notes" title="Export notes (JSON)" className={iconButton}>
        <Download className="size-4" strokeWidth={1.75} />
      </button>
      <button type="button" onClick={() => input.current?.click()} aria-label="Import notes" title="Import notes from a backup" className={iconButton}>
        <Upload className="size-4" strokeWidth={1.75} />
      </button>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        tabIndex={-1}
        aria-hidden
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          void file
            .text()
            .then((json) => {
              const error = notesActions.importNotes(json);
              if (error) notesActions.notify(error);
            })
            .catch(() => notesActions.notify("Couldn’t read that file."));
        }}
      />
    </>
  );
}

function ThreadItem({
  thread,
  entities,
  project,
  active,
  onSelect,
}: {
  thread: NotesThread;
  entities: NotesEntity[];
  /** Shown while searching across projects. */
  project?: NotesProject;
  active: boolean;
  onSelect(): void;
}) {
  const mine = entities.filter((e) => e.threadId === thread.id);
  const questions = mine.filter((e) => e.kind === "question");
  const open = questions.filter((q) => !q.asked).length;
  const first = childrenOf(entities, thread.id, null).find((e) => e.kind === "prompt" || e.kind === "response") ?? mine[0];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? "true" : undefined}
      className={cx(
        "flex w-full cursor-pointer flex-col gap-0.5 rounded-[12px] border px-3 py-2.5 text-left transition-colors",
        active ? "border-edge bg-[#181818]" : "border-transparent hover:bg-white/[0.03]",
      )}
    >
      <span className="flex items-center gap-1.5">
        {thread.pinned && <Pin className="size-3 shrink-0 text-ember" strokeWidth={2} aria-label="Pinned" />}
        <span className={cx("min-w-0 flex-1 truncate text-[0.8125rem]", active ? "font-[550] text-fg" : "text-soft")}>{thread.title}</span>
      </span>
      {first && <span className="truncate text-xs text-faint">{first.text}</span>}
      <span className="mt-0.5 flex min-w-0 items-center gap-2 font-mono text-[0.6875rem] text-faint">
        {project && (
          <span className="flex min-w-0 items-center gap-1.5 font-sans">
            <span className="size-1.5 shrink-0 rounded-full" style={{ background: project.color }} aria-hidden />
            <span className="truncate">{project.name}</span>
          </span>
        )}
        {mine.length === 0 ? (
          <span>empty</span>
        ) : (
          <span className="whitespace-nowrap">
            {mine.length} {mine.length === 1 ? "entry" : "entries"}
            {questions.length > 0 && ` · ${open} open`}
          </span>
        )}
      </span>
    </button>
  );
}

// The open thread ---------------------------------------------------------------

function Editor({ threadsOpen, onToggleThreads, onNewThread }: { threadsOpen: boolean; onToggleThreads(): void; onNewThread(): void }) {
  const threads = useNotes((s) => s.threads);
  const entities = useNotes((s) => s.entities);
  const activeThreadId = useNotes((s) => s.activeThreadId);
  const thread = threads.find((t) => t.id === activeThreadId);
  const timeline = useRef<HTMLDivElement>(null);
  const top = useMemo(() => (thread ? childrenOf(entities, thread.id, null) : []), [entities, thread]);

  // Opening a thread shows its latest entries, as a conversation does: once per thread, as soon as the timeline is
  // on screen (on phones it is hidden while the list shows).
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    const el = timeline.current;
    if (!el || el.clientHeight === 0 || scrolledFor.current === activeThreadId) return;
    el.scrollTop = el.scrollHeight;
    scrolledFor.current = activeThreadId;
  }, [activeThreadId, threadsOpen]);

  const reveal = (id: string) =>
    requestAnimationFrame(() => document.getElementById(`entity-${id}`)?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }));

  if (!thread) {
    return (
      <section aria-label="Thread" className={cx("flex min-w-0 flex-1 flex-col items-center justify-center gap-4 p-8 text-center", threadsOpen && "@max-[760px]/notes:hidden")}>
        <span className="grid size-12 place-items-center rounded-[14px] border border-edge bg-surface text-faint">
          <MessageSquare className="size-5" strokeWidth={1.6} aria-hidden />
        </span>
        <div className="flex max-w-xs flex-col gap-1.5">
          <p className="text-[0.9375rem] font-semibold">No thread open</p>
          <p className="text-[0.8125rem] leading-[1.5] text-muted">
            A thread keeps one conversation: the prompt you sent, the response you got, and the questions it raised.
          </p>
        </div>
        <button type="button" onClick={onNewThread} className={primaryButton}>
          <Plus className="mr-1.5 size-4" strokeWidth={2} aria-hidden /> New thread
        </button>
      </section>
    );
  }

  return (
    <section aria-label={thread.title} className={cx("@container/editor flex min-w-0 flex-1 flex-col", threadsOpen && "@max-[760px]/notes:hidden")}>
      <ThreadHeader thread={thread} entities={entities} threadsOpen={threadsOpen} onToggleThreads={onToggleThreads} />
      <div
        ref={timeline}
        className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-5 @min-[600px]/editor:px-7 @min-[600px]/editor:py-6"
        {...topLevelDrop(thread.id, top.length)}
      >
        {top.length === 0 ? (
          <div className="mx-auto flex max-w-sm flex-col items-center gap-2 py-12 text-center">
            <p className="text-[0.9375rem] font-semibold">Nothing here yet</p>
            <p className="text-[0.8125rem] leading-[1.55] text-muted">
              Paste the prompt you sent below, then the response. Questions it raises nest under the response as a checklist.
            </p>
          </div>
        ) : (
          <EntityList entities={entities} threadId={thread.id} parentId={null} depth={0} onAdded={reveal} />
        )}
      </div>
      <Composer key={thread.id} threadId={thread.id} onAdded={reveal} />
    </section>
  );
}

function ThreadHeader({
  thread,
  entities,
  threadsOpen,
  onToggleThreads,
}: {
  thread: NotesThread;
  entities: NotesEntity[];
  threadsOpen: boolean;
  onToggleThreads(): void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [more, setMore] = useState(false);

  const copyThread = () => {
    if (!navigator.clipboard) return notesActions.notify("Copying isn’t available here.");
    navigator.clipboard.writeText(threadMarkdown(thread, entities)).then(
      () => notesActions.notify("Thread copied as Markdown"),
      () => notesActions.notify("Couldn’t copy the thread."),
    );
  };
  const actions: RowAction[] = [
    { label: "Rename thread", icon: Pencil, onClick: () => setRenaming(true) },
    { label: thread.pinned ? "Unpin thread" : "Pin thread", icon: thread.pinned ? PinOff : Pin, onClick: () => notesActions.togglePin(thread.id) },
    { label: "Copy as Markdown", icon: Copy, onClick: copyThread },
    { label: "Delete thread", icon: Trash2, onClick: () => notesActions.deleteThread(thread.id), danger: true },
  ];

  return (
    <header className="flex flex-wrap items-center gap-x-1 border-b border-line px-1.5 py-1.5 @min-[600px]/editor:px-4 @min-[600px]/editor:py-2">
      <button
        type="button"
        onClick={onToggleThreads}
        aria-label={threadsOpen ? "Hide threads" : "Show threads"}
        title={threadsOpen ? "Hide threads" : "Show threads"}
        className={cx(iconButton, "@max-[760px]/notes:hidden")}
      >
        <PanelLeft className="size-4" strokeWidth={1.75} />
      </button>
      <button type="button" onClick={onToggleThreads} aria-label="All threads" title="All threads" className={cx(iconButton, "@min-[760px]/notes:hidden")}>
        <ChevronLeft className="size-5" strokeWidth={1.75} />
      </button>
      {renaming ? (
        <NameInput
          label="Thread title"
          placeholder="Thread title"
          initial={thread.title}
          onSubmit={(title) => {
            notesActions.renameThread(thread.id, title);
            setRenaming(false);
          }}
          onCancel={() => setRenaming(false)}
          className="h-11 min-w-0 flex-1 px-3 text-[0.9375rem] font-semibold pointer-fine:h-9"
        />
      ) : (
        <h2 onDoubleClick={() => setRenaming(true)} className="flex min-w-0 flex-1 items-center gap-1.5 px-1 text-[0.9375rem] font-semibold @min-[600px]/editor:text-base">
          {thread.pinned && <Pin className="size-3.5 shrink-0 text-ember @min-[600px]/editor:hidden" strokeWidth={2} aria-label="Pinned" />}
          <span className="truncate">{thread.title}</span>
        </h2>
      )}
      {/* Wide screens: the actions in a row. */}
      <div className="flex items-center @max-[600px]/editor:hidden">
        {!renaming && (
          <button type="button" onClick={() => setRenaming(true)} aria-label="Rename thread" title="Rename thread" className={iconButton}>
            <Pencil className="size-3.5" strokeWidth={1.75} />
          </button>
        )}
        <button
          type="button"
          onClick={() => notesActions.togglePin(thread.id)}
          aria-pressed={thread.pinned}
          aria-label="Pin thread"
          title={thread.pinned ? "Unpin thread" : "Pin thread"}
          className={cx(iconButton, thread.pinned && "text-ember hover:text-ember")}
        >
          <Pin className={cx("size-4", thread.pinned && "fill-current")} strokeWidth={1.75} />
        </button>
        <button type="button" onClick={copyThread} aria-label="Copy thread" title="Copy thread as Markdown" className={iconButton}>
          <Copy className="size-4" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={() => notesActions.deleteThread(thread.id)}
          aria-label="Delete thread"
          title="Delete thread"
          className={cx(iconButton, "hover:text-danger")}
        >
          <Trash2 className="size-4" strokeWidth={1.75} />
        </button>
      </div>
      {/* Narrow: the actions behind one button, so the title keeps its room. */}
      {!renaming && (
        <button
          type="button"
          onClick={() => setMore((m) => !m)}
          aria-expanded={more}
          aria-label="Thread actions"
          title="Thread actions"
          className={cx(iconButton, "@min-[600px]/editor:hidden", more && "bg-white/[0.06] text-fg")}
        >
          <MoreHorizontal className="size-5" strokeWidth={1.75} />
        </button>
      )}
      {more && !renaming && (
        <div className="flex basis-full flex-wrap items-center gap-1.5 px-1.5 pt-1 pb-1.5 @min-[600px]/editor:hidden">
          {actions.map(({ label, icon: Icon, onClick, danger }) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                onClick();
                setMore(false);
              }}
              className={cx(
                "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-edge px-3.5 text-xs text-soft active:bg-white/[0.06]",
                danger && "text-danger",
              )}
            >
              <Icon className="size-3.5" strokeWidth={1.75} aria-hidden /> {label}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}

// Entities ----------------------------------------------------------------------

function EntityList({
  entities,
  threadId,
  parentId,
  depth,
  onAdded,
}: {
  entities: NotesEntity[];
  threadId: string;
  parentId: string | null;
  depth: number;
  onAdded(id: string): void;
}) {
  const children = childrenOf(entities, threadId, parentId);
  if (!children.length) return null;
  return (
    <div className={depth > 0 ? "mt-1 ml-3 border-l border-line pl-2 @min-[600px]/editor:ml-5 @min-[600px]/editor:pl-3" : "mx-auto flex max-w-[880px] flex-col"}>
      {children.map((e, i) => (
        <div key={e.id} id={`entity-${e.id}`} className={depth === 0 && i > 0 ? "mt-4" : undefined}>
          {e.kind === "prompt" || e.kind === "response" ? (
            <MessageCard entity={e} onAdded={onAdded} />
          ) : (
            <ItemRow entity={e} siblings={children} index={i} onAdded={onAdded} />
          )}
          <EntityList entities={entities} threadId={threadId} parentId={e.id} depth={depth + 1} onAdded={onAdded} />
        </div>
      ))}
    </div>
  );
}

/** Drops on the timeline's background lift a dragged note to the top level of the thread. */
function topLevelDrop(threadId: string, count: number) {
  return {
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (e.dataTransfer.types.includes(NOTE_DRAG)) e.preventDefault();
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      const id = e.dataTransfer.getData(NOTE_DRAG);
      if (!id) return;
      e.preventDefault();
      notesActions.moveEntity(id, null, count);
    },
  };
}

/** A drop target for a dragged note: it attaches under this entity. */
function useNoteDrop(entity: NotesEntity) {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (!e.dataTransfer.types.includes(NOTE_DRAG)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!over) setOver(true);
      },
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        setOver(false);
        const id = e.dataTransfer.getData(NOTE_DRAG);
        if (!id) return;
        e.preventDefault();
        e.stopPropagation();
        if (id !== entity.id) notesActions.moveEntity(id, entity.id, Number.MAX_SAFE_INTEGER);
      },
    },
  };
}

/** Whether the clamped text runs past its two lines (measured in the browser; a length guess elsewhere). */
function useClamped(text: string, clamped: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(() => text.length > 160 || text.split("\n").length > 2);
  useEffect(() => {
    const el = ref.current;
    // Expanded text can't be measured against the clamp: keep the last answer.
    if (!el || !clamped || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setOverflows(el.scrollHeight > el.clientHeight + 1));
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, clamped]);
  return { ref, overflows };
}

/** Edit-in-place text: click (without selecting text) or the Edit action to edit; blur or ⌘/Ctrl+Enter saves, Escape cancels. */
function useEditable(entity: NotesEntity) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(entity.text);
  const start = () => {
    setDraft(entity.text);
    setEditing(true);
  };
  const save = () => {
    setEditing(false);
    notesActions.updateEntity(entity.id, draft);
  };
  const onTextClick = () => {
    if (!window.getSelection()?.toString()) start();
  };
  const textarea = (className: string, label: string) => (
    <textarea
      autoFocus
      aria-label={label}
      value={draft}
      rows={Math.min(14, Math.max(2, draft.split("\n").length))}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setEditing(false);
        }
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          save();
        }
      }}
      className={cx("field-sizing-content max-h-[60vh] w-full resize-none bg-transparent outline-none", className)}
    />
  );
  return { editing, start, onTextClick, textarea };
}

function MessageCard({ entity, onAdded }: { entity: NotesEntity; onAdded(id: string): void }) {
  const { label, Icon, tone } = KIND[entity.kind];
  const [expanded, setExpanded] = useState(false);
  const [adding, setAdding] = useState<null | "note" | "question">(null);
  const { editing, start, onTextClick, textarea } = useEditable(entity);
  const { ref, overflows } = useClamped(entity.text, !expanded && !editing);
  const { over, handlers } = useNoteDrop(entity);

  const copy = () => {
    if (!navigator.clipboard) return notesActions.notify("Copying isn’t available here.");
    navigator.clipboard.writeText(entity.text).then(
      () => notesActions.notify(`${label} copied`),
      () => notesActions.notify("Couldn’t copy that."),
    );
  };

  return (
    <article aria-label={label} className="group" {...handlers}>
      <div className="mb-1 flex min-h-7 items-center gap-2 pl-0.5">
        <Icon className={cx("size-3.5", tone)} strokeWidth={1.75} aria-hidden />
        <span className="text-[0.6875rem] font-semibold tracking-[0.09em] text-faint uppercase">{label}</span>
        <When ts={entity.createdAt} className={cx("ml-auto", rowReveal, "pointer-coarse:opacity-100")} />
        {!editing && (
          <div className={cx("flex gap-0.5", rowReveal, "pointer-coarse:opacity-100")}>
            <button type="button" onClick={start} aria-label={`Edit ${label.toLowerCase()}`} title="Edit" className={cx(rowButton, "pointer-coarse:size-11")}>
              <Pencil className="size-3.5" strokeWidth={1.75} />
            </button>
            <button type="button" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`} title="Copy" className={cx(rowButton, "pointer-coarse:size-11")}>
              <Copy className="size-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => notesActions.deleteEntity(entity.id)}
              aria-label={`Delete ${label.toLowerCase()}`}
              title="Delete"
              className={cx(rowButton, "hover:text-danger pointer-coarse:size-11")}
            >
              <Trash2 className="size-3.5" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>

      <div
        className={cx(
          "rounded-[16px] border bg-surface transition-colors",
          over ? "border-[#c9b28f]" : editing ? "border-line-strong" : "border-line",
        )}
      >
        <div className="px-4 pt-3.5 pb-1">
          {editing ? (
            textarea("font-mono text-[0.8125rem] leading-[1.65] text-body", `Edit ${label.toLowerCase()}`)
          ) : (
            <div
              ref={ref}
              onClick={onTextClick}
              className={cx(
                "cursor-text font-mono text-[0.8125rem] leading-[1.65] break-words whitespace-pre-wrap text-body",
                !expanded && "line-clamp-2",
              )}
            >
              {entity.text}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 px-2.5 pb-1.5">
          {!editing && (overflows || expanded) && (
            <button type="button" onClick={() => setExpanded((e) => !e)} aria-expanded={expanded} className={textButton}>
              <ChevronRight className={cx("size-3 transition-transform", expanded ? "-rotate-90" : "rotate-90")} strokeWidth={2} aria-hidden />
              {expanded ? "Show less" : "Show all"}
            </button>
          )}
          {editing && <span className="px-1.5 py-1.5 text-[0.6875rem] text-faint">Esc to cancel · saves when you click away</span>}
          <span className="flex-1" />
          <button type="button" onClick={() => setAdding("note")} className={textButton}>
            <StickyNote className="size-3" strokeWidth={1.75} aria-hidden /> Note
          </button>
          {entity.kind === "response" && (
            <button type="button" onClick={() => setAdding("question")} className={textButton}>
              <ListPlus className="size-3" strokeWidth={1.75} aria-hidden /> Follow-up
            </button>
          )}
        </div>
      </div>

      {adding && (
        <InlineAdd
          threadId={entity.threadId}
          parentId={entity.id}
          kind={adding}
          onAdded={onAdded}
          onDone={() => setAdding(null)}
        />
      )}
    </article>
  );
}

interface RowAction {
  label: string;
  icon: LucideIcon;
  onClick(): void;
  danger?: boolean;
  disabled?: boolean;
}

/** A question (a checkbox) or a note (a sticky): one row, with its actions on hover (mouse) or behind "More" (touch). */
function ItemRow({ entity, siblings, index, onAdded }: { entity: NotesEntity; siblings: NotesEntity[]; index: number; onAdded(id: string): void }) {
  const [adding, setAdding] = useState<null | "question" | "note">(null);
  const [tray, setTray] = useState(false);
  const { editing, start, onTextClick, textarea } = useEditable(entity);
  const { over, handlers } = useNoteDrop(entity);
  const isNote = entity.kind === "note";
  const previous = siblings[index - 1];
  const label = isNote ? "note" : "question";

  const move = (delta: number) => notesActions.moveEntity(entity.id, entity.parentId, index + delta);
  const actions: RowAction[] = [
    { label: `Edit ${label}`, icon: Pencil, onClick: start },
    { label: "Move up", icon: ArrowUp, onClick: () => move(-1), disabled: index === 0 },
    { label: "Move down", icon: ArrowDown, onClick: () => move(1), disabled: index === siblings.length - 1 },
    ...(isNote
      ? entity.parentId !== null
        ? [{ label: "Detach note", icon: CornerUpLeft, onClick: () => notesActions.moveEntity(entity.id, null, Number.MAX_SAFE_INTEGER) }]
        : previous
          ? [{ label: "Attach to entry above", icon: CornerDownRight, onClick: () => notesActions.moveEntity(entity.id, previous.id, Number.MAX_SAFE_INTEGER) }]
          : []
      : [
          { label: "Add child question", icon: ListPlus, onClick: () => setAdding("question") },
          { label: "Attach note", icon: StickyNote, onClick: () => setAdding("note") },
        ]),
    { label: `Delete ${label}`, icon: Trash2, onClick: () => notesActions.deleteEntity(entity.id), danger: true },
  ];

  const onDragStart = (e: DragEvent<HTMLElement>) => {
    e.dataTransfer.setData(NOTE_DRAG, entity.id);
    e.dataTransfer.effectAllowed = "move";
    const row = e.currentTarget.closest("[data-row]");
    if (row) e.dataTransfer.setDragImage(row, 12, 12);
  };

  return (
    <div className="group" {...(isNote ? {} : handlers)}>
      <div
        data-row
        className={cx(
          "relative flex items-start gap-2 rounded-[12px] border px-2 py-1.5 transition-colors",
          isNote
            ? "my-1 max-w-[720px] border-line border-l-2 border-l-[#c9b28f] bg-raised"
            : cx("border-transparent hover:bg-raised", over && "border-[#c9b28f] bg-raised"),
        )}
      >
        {isNote ? (
          <span draggable onDragStart={onDragStart} title="Drag onto an entry to attach" className="mt-[3px] inline-grid size-6 shrink-0 cursor-grab place-items-center text-[#c9b28f] active:cursor-grabbing pointer-coarse:hidden">
            <GripVertical className="size-3.5" strokeWidth={1.75} aria-hidden />
          </span>
        ) : null}
        {isNote ? (
          <StickyNote className="mt-[5px] size-3.5 shrink-0 text-[#c9b28f] pointer-fine:hidden" strokeWidth={1.75} aria-hidden />
        ) : (
          <button
            type="button"
            role="checkbox"
            aria-checked={entity.asked}
            onClick={() => notesActions.toggleAsked(entity.id)}
            aria-label={entity.asked ? "Mark unasked" : "Mark asked"}
            title={entity.asked ? "Asked" : "Not asked yet"}
            className="-m-2.5 inline-grid size-11 shrink-0 cursor-pointer place-items-center rounded-[10px] pointer-fine:-m-1 pointer-fine:size-7"
          >
            <span
              className={cx(
                "grid size-[17px] place-items-center rounded-[5px] border-[1.5px] transition-colors",
                entity.asked ? "border-accent bg-accent text-accent-ink" : "border-[#555] text-transparent hover:border-muted",
              )}
            >
              <Check className="size-3" strokeWidth={3} aria-hidden />
            </span>
          </button>
        )}

        <div className="min-w-0 flex-1 py-[3px]">
          {editing ? (
            textarea("font-mono text-[0.8125rem] leading-[1.55] text-body", `Edit ${label}`)
          ) : (
            <div
              onClick={onTextClick}
              className={cx(
                "cursor-text font-mono text-[0.8125rem] leading-[1.55] break-words whitespace-pre-wrap",
                !isNote && entity.asked ? "text-faint line-through decoration-faint/60" : "text-soft",
              )}
            >
              {entity.text}
            </div>
          )}
        </div>

        {!editing && (
          <>
            {/* Mouse and keyboard: a floating toolbar over the row's top edge, so the text keeps the full width. */}
            <div
              className={cx(
                "pointer-events-none absolute -top-3.5 right-1 z-10 flex items-center gap-0.5 rounded-[10px] border border-edge bg-surface-2 p-0.5 shadow-[0_6px_16px_rgba(0,0,0,0.45)] pointer-coarse:hidden",
                "group-focus-within:pointer-events-auto group-hover:pointer-events-auto",
                rowReveal,
              )}
            >
              <When ts={entity.createdAt} className="px-1.5" />
              {actions.map(({ label, icon: Icon, onClick, danger, disabled }) => (
                <button key={label} type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className={cx(rowButton, danger && "hover:text-danger")}>
                  <Icon className="size-3.5" strokeWidth={1.75} />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setTray((t) => !t)}
              aria-expanded={tray}
              aria-label={`More for this ${label}`}
              className="-my-1.5 -mr-1.5 inline-grid size-11 shrink-0 cursor-pointer place-items-center rounded-[10px] text-faint pointer-fine:hidden"
            >
              <MoreHorizontal className="size-4" strokeWidth={1.75} />
            </button>
          </>
        )}
      </div>

      {tray && !editing && (
        <ActionTray
          createdAt={entity.createdAt}
          actions={actions}
          onDone={() => setTray(false)}
        />
      )}
      {adding && (
        <InlineAdd threadId={entity.threadId} parentId={entity.id} kind={adding} onAdded={onAdded} onDone={() => setAdding(null)} />
      )}
    </div>
  );
}

/** Touch: a row's actions as labelled buttons, with when it was written. */
function ActionTray({ createdAt, actions, onDone }: { createdAt: number; actions: RowAction[]; onDone(): void }) {
  return (
    <div className="mt-1 mb-2 ml-8 flex flex-wrap items-center gap-1.5 rounded-[14px] border border-line bg-raised p-1.5">
      {actions.map(({ label, icon: Icon, onClick, danger, disabled }) => (
        <button
          key={label}
          type="button"
          disabled={disabled}
          onClick={() => {
            onClick();
            onDone();
          }}
          className={cx(
            "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-[10px] border border-edge px-3 text-xs text-soft active:bg-white/[0.06] disabled:opacity-40",
            danger && "text-danger",
          )}
        >
          <Icon className="size-3.5" strokeWidth={1.75} aria-hidden /> {label}
        </button>
      ))}
      <When ts={createdAt} className="px-2" />
    </div>
  );
}

/** Adds a child question or attaches a note under an entity. Enter adds; Shift+Enter starts a new line. */
function InlineAdd({
  threadId,
  parentId,
  kind,
  onAdded,
  onDone,
}: {
  threadId: string;
  parentId: string;
  kind: "note" | "question";
  onAdded(id: string): void;
  onDone(): void;
}) {
  const [text, setText] = useState("");
  const submit = () => {
    const id = notesActions.addEntity(threadId, kind, text, parentId);
    if (id) onAdded(id);
    onDone();
  };
  const label = kind === "note" ? "New note" : "New follow-up question";
  return (
    <div className="mt-2 ml-3 flex items-start gap-1.5 @min-[600px]/editor:ml-8">
      <textarea
        autoFocus
        aria-label={label}
        value={text}
        rows={1}
        onChange={(e) => setText(e.target.value)}
        placeholder={kind === "note" ? "Note…" : "Follow-up question…"}
        onKeyDown={(e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onDone();
          }
        }}
        className={cx(field, "field-sizing-content max-h-48 min-h-11 min-w-0 flex-1 resize-none px-3 py-2.5 font-mono text-[0.8125rem] leading-[1.5] pointer-fine:min-h-9 pointer-fine:py-2")}
      />
      <button type="button" onClick={submit} disabled={!text.trim()} className={primaryButton}>
        Add
      </button>
      <button type="button" onClick={onDone} aria-label="Cancel" title="Cancel" className={iconButton}>
        <X className="size-4" strokeWidth={1.75} />
      </button>
    </div>
  );
}

function Composer({ threadId, onAdded }: { threadId: string; onAdded(id: string): void }) {
  const [mode, setMode] = useState<EntityKind>("prompt");
  const [text, setText] = useState("");
  const [modKey] = useState(() => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"));
  const input = useRef<HTMLTextAreaElement>(null);
  const kind = KIND[mode].label.toLowerCase();

  const submit = () => {
    const id = notesActions.addEntity(threadId, mode, text, null);
    if (!id) return;
    setText("");
    onAdded(id);
    // A prompt is usually followed by its response.
    if (mode === "prompt") setMode("response");
    input.current?.focus();
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="border-t border-line bg-raised px-3 pt-2.5 pb-3 @min-[600px]/editor:px-7 @min-[600px]/editor:pt-3 @min-[600px]/editor:pb-4"
    >
      <div className="mx-auto flex max-w-[880px] flex-col gap-2">
        <textarea
          ref={input}
          value={text}
          rows={2}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
          aria-label={`New ${kind}`}
          placeholder={`Write or paste a ${kind}…`}
          className={cx(field, "field-sizing-content max-h-[32vh] min-h-[3.25rem] w-full resize-none px-3.5 py-2.5 font-mono text-[0.8125rem] leading-[1.6]")}
        />
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Entry type" className="no-scrollbar flex min-w-0 gap-0.5 overflow-x-auto rounded-full border border-line bg-surface p-0.5">
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  input.current?.focus();
                }}
                aria-pressed={mode === m}
                className={cx(
                  "inline-flex h-11 shrink-0 cursor-pointer items-center rounded-full px-2 text-xs transition-colors @min-[480px]/editor:px-3 pointer-fine:h-[30px]",
                  mode === m ? "bg-[#262626] font-medium text-fg" : "text-faint hover:text-fg",
                )}
              >
                {KIND[m].label}
              </button>
            ))}
          </div>
          <p className="min-w-0 flex-1 truncate text-right text-[0.6875rem] text-faint @max-[600px]/editor:hidden">{modKey} + Enter to add</p>
          <button type="submit" disabled={!text.trim()} className={cx(primaryButton, "ml-auto")}>
            {/* One inline run, so the space survives inside the flex button. */}
            <span>
              Add{" "}
              <span className="@max-[480px]/editor:sr-only">{kind}</span>
            </span>
          </button>
        </div>
      </div>
    </form>
  );
}

// Toast -------------------------------------------------------------------------

/** The last change, with Undo after a delete or import; it goes after a few seconds. */
function Toast() {
  const toast = useNotes((s) => s.toast);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => notesActions.dismissToast(toast.id), toast.undo ? 7000 : 3000);
    return () => clearTimeout(id);
  }, [toast]);

  return (
    <div role="status" className="pointer-events-none absolute inset-x-3 top-3 z-30 flex justify-center">
      {toast && <ToastCard key={toast.id} message={toast.message} undo={toast.undo} id={toast.id} />}
    </div>
  );
}

function ToastCard({ id, message, undo }: { id: number; message: string; undo: boolean }): ReactNode {
  return (
    <div className="pointer-events-auto flex max-w-md min-w-0 items-center gap-1 rounded-[14px] border border-line-strong bg-surface-2 py-1 pr-1 pl-4 text-[0.8125rem] shadow-[0_12px_32px_rgba(0,0,0,0.5)] motion-safe:animate-pop-in">
      <span className="min-w-0 flex-1 truncate py-2">{message}</span>
      {undo && (
        <button type="button" onClick={notesActions.undo} className="h-11 cursor-pointer rounded-[10px] px-3 font-semibold text-fg underline-offset-4 hover:underline pointer-fine:h-9">
          Undo
        </button>
      )}
      <button type="button" onClick={() => notesActions.dismissToast(id)} aria-label="Dismiss" className="inline-grid size-11 cursor-pointer place-items-center rounded-[10px] text-faint hover:text-fg pointer-fine:size-9">
        <X className="size-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}
