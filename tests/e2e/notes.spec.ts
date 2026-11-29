import type { Page } from "@playwright/test";
import { expect, playButton, test } from "./fixtures";

const KEY = "focuship:notes:v1";

/** Seeds saved notes before the app loads. */
async function savedNotes(page: Page, doc: object) {
  await page.addInitScript(
    ([key, value]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, value);
    },
    [KEY, JSON.stringify(doc)] as const,
  );
}

const DOC = {
  version: 1,
  projects: [
    { id: "p1", name: "Focuship", color: "#f08a4b", createdAt: 1, order: 0 },
    { id: "p2", name: "Client work", color: "#9cc3b0", createdAt: 1, order: 1 },
  ],
  threads: [
    { id: "t1", projectId: "p1", title: "PWA caching", pinned: false, createdAt: 2, updatedAt: 2, order: 0 },
    { id: "t2", projectId: "p2", title: "Invoice export", pinned: false, createdAt: 2, updatedAt: 2, order: 0 },
  ],
  entities: [
    { id: "e1", threadId: "t1", kind: "prompt", text: "Why do blob: URLs fail on Safari?", parentId: null, asked: false, createdAt: 3, order: 0 },
    { id: "e2", threadId: "t1", kind: "response", text: "Range requests.", parentId: null, asked: false, createdAt: 4, order: 1 },
    { id: "e3", threadId: "t1", kind: "question", text: "Does iOS 17 still need it?", parentId: "e2", asked: false, createdAt: 5, order: 0 },
  ],
};

/** Records every media element the page plays, and marks the document so a full reload would show. */
async function watchAudio(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { played: HTMLMediaElement[] };
    w.played = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      w.played.push(this);
      return play.call(this);
    };
  });
}
const audioPlaying = (page: Page) =>
  page.evaluate(() => (window as unknown as { played: HTMLMediaElement[] }).played.some((el) => !el.paused));

test.describe("notes", () => {
  test("a first visit gets an Inbox; a thread, a prompt and a response are kept after a reload", async ({ page, isMobile }) => {
    await page.goto("/notes");
    await expect(page).toHaveTitle(/^Notes/);
    const threads = page.getByRole("complementary", { name: "Threads" });
    await expect(threads).toBeVisible();
    if (!isMobile) await expect(threads.getByRole("heading", { name: "Inbox" })).toBeVisible();

    await threads.getByRole("button", { name: "New thread" }).click();
    await page.getByRole("textbox", { name: "Thread title" }).fill("Service worker");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Service worker", level: 2 })).toBeVisible();

    await page.getByRole("textbox", { name: "New prompt" }).fill("How do I version the cache?");
    await page.getByRole("button", { name: "Add prompt" }).click();
    await page.getByRole("textbox", { name: "New response" }).fill("Bump VERSION in sw.js.");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.getByRole("article", { name: "Response" })).toContainText("Bump VERSION");

    await page.reload();
    if (isMobile) await page.getByRole("button", { name: /Service worker/ }).click();
    await expect(page.getByRole("article", { name: "Prompt" })).toContainText("How do I version the cache?");
    await expect(page.getByRole("article", { name: "Response" })).toContainText("Bump VERSION in sw.js.");
  });

  test("questions nest under a response and check off; a delete can be undone", async ({ page, isMobile }) => {
    await savedNotes(page, DOC);
    await page.goto("/notes");
    if (isMobile) await page.getByRole("button", { name: /PWA caching/ }).click();

    await page.getByRole("button", { name: "Follow-up" }).click();
    await page.getByRole("textbox", { name: "New follow-up question" }).fill("What about Firefox?");
    await page.keyboard.press("Enter");
    await expect(page.getByText("What about Firefox?")).toBeVisible();

    const ios = page.getByRole("checkbox", { name: "Mark asked" }).first();
    await ios.click();
    await expect(page.getByRole("checkbox", { name: "Mark unasked" })).toBeChecked();

    await page.getByRole("button", { name: "Delete response" }).click();
    await expect(page.getByText("What about Firefox?")).toBeHidden();
    await expect(page.getByRole("status")).toContainText("Deleted response and 2 nested");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("What about Firefox?")).toBeVisible();
    await expect(page.getByRole("article", { name: "Response" })).toContainText("Range requests.");
  });

  test("search finds threads in every project", async ({ page, isMobile }) => {
    await savedNotes(page, DOC);
    await page.goto("/notes");
    await page.getByRole("searchbox", { name: "Search notes" }).fill("invoice");
    const result = page.getByRole("button", { name: /Invoice export/ });
    await expect(result).toContainText("Client work");
    await result.click();
    if (isMobile) await expect(page.getByRole("complementary", { name: "Threads" })).toBeHidden();
    await expect(page.getByRole("heading", { name: "Invoice export", level: 2 })).toBeVisible();
  });

  test("?tab=notes opens the notes tab", async ({ page }) => {
    await page.goto("/?tab=notes");
    await expect(page.getByRole("complementary", { name: "Threads" })).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe("notes on wide screens", () => {
  test.skip(({ isMobile }) => isMobile, "the sidebar and number keys are the desktop layout");

  test("the sound keeps playing from the mixer to Notes and back, and typing never toggles it", async ({ page }) => {
    await watchAudio(page);
    await page.goto("/");
    await playButton(page).click();
    await expect(playButton(page)).toHaveAccessibleName("Pause");
    await page.evaluate(() => ((window as unknown as { sameDocument: boolean }).sameDocument = true));

    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Notes/ }).click();
    await expect(page).toHaveURL(/\/notes$/);
    await expect(page.getByRole("complementary", { name: "Threads" })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument)).toBe(true);
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    expect(await audioPlaying(page)).toBe(true);

    // Spaces typed into notes are text, not the play/pause shortcut.
    await page.getByRole("complementary", { name: "Threads" }).getByRole("button", { name: "New thread" }).click();
    await page.keyboard.type("A thread with spaces");
    await page.keyboard.press("Enter");
    await page.getByRole("textbox", { name: "New prompt" }).fill("");
    await page.getByRole("textbox", { name: "New prompt" }).pressSequentially("one two three");
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    expect(await audioPlaying(page)).toBe(true);

    // The projects list shows under Notes in the sidebar, only on the Notes tab.
    await expect(page.getByRole("button", { name: /Inbox/, exact: false }).first()).toBeVisible();
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("1");
    await expect(page).toHaveURL(/\/$/);
    await expect(playButton(page)).toHaveAccessibleName("Pause");
    expect(await audioPlaying(page)).toBe(true);
    await expect(page.getByRole("button", { name: "New project" })).toHaveCount(0);
  });

  test("number keys reach Notes (4) and You (5)", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#mix-title")).toBeVisible();
    await page.keyboard.press("4");
    await expect(page).toHaveURL(/\/notes$/);
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("5");
    await expect(page).toHaveURL(/\/about$/);
  });

  test("projects in the sidebar switch the thread list; the panel collapses", async ({ page }) => {
    await savedNotes(page, DOC);
    await page.goto("/notes");
    const sidebar = page.getByRole("complementary").filter({ has: page.getByRole("navigation", { name: "Main" }) });
    await sidebar.getByRole("button", { name: /Client work/ }).click();
    await expect(page.getByRole("heading", { name: "Invoice export", level: 2 })).toBeVisible();

    await sidebar.getByRole("button", { name: "New project" }).click();
    await page.getByRole("textbox", { name: "Project name" }).fill("Side project");
    await page.keyboard.press("Enter");
    await expect(sidebar.getByRole("button", { name: /Side project/ })).toHaveAttribute("aria-current", "true");
    await expect(page.getByText("No thread open")).toBeVisible();

    await sidebar.getByRole("button", { name: /Focuship/ }).click();
    await page.getByRole("button", { name: "Hide threads" }).first().click();
    await expect(page.getByRole("complementary", { name: "Threads" })).toBeHidden();
    await page.getByRole("button", { name: "Show threads" }).click();
    await expect(page.getByRole("complementary", { name: "Threads" })).toBeVisible();
  });

  test("a note dragged onto a response attaches to it", async ({ page }) => {
    await savedNotes(page, {
      ...DOC,
      entities: [...DOC.entities, { id: "n1", threadId: "t1", kind: "note", text: "Loose thought", parentId: null, asked: false, createdAt: 6, order: 2 }],
    });
    await page.goto("/notes");
    const note = page.locator("[data-row]", { hasText: "Loose thought" });
    await note.hover();
    await note.locator("[draggable=true]").dragTo(page.getByRole("article", { name: "Response" }));
    const parent = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).entities.find((e: { id: string }) => e.id === "n1").parentId, KEY);
    expect(parent).toBe("e2");
  });
});

test.describe("notes on phones", () => {
  test.skip(({ isMobile }) => !isMobile, "the list-then-thread flow is the phone layout");

  test("the thread list and the open thread take turns, with actions behind More", async ({ page }) => {
    await savedNotes(page, DOC);
    await page.goto("/notes");
    await expect(page.getByRole("navigation", { name: "Tabs" }).getByRole("link", { name: "Notes" })).toHaveAttribute("aria-current", "page");

    await page.getByRole("button", { name: /PWA caching/ }).click();
    await expect(page.getByRole("complementary", { name: "Threads" })).toBeHidden();
    await expect(page.getByRole("heading", { name: "PWA caching", level: 2 })).toBeVisible();

    await page.getByRole("button", { name: "Thread actions" }).click();
    await page.getByRole("button", { name: "Pin thread" }).click();
    await expect(page.getByRole("heading", { name: "PWA caching", level: 2 }).getByLabel("Pinned")).toBeVisible();

    await page.getByRole("button", { name: "More for this question" }).click();
    await page.getByRole("button", { name: "Add child question" }).click();
    await page.getByRole("textbox", { name: "New follow-up question" }).fill("Child of iOS");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Child of iOS")).toBeVisible();

    await page.getByRole("button", { name: "All threads" }).click();
    await expect(page.getByRole("complementary", { name: "Threads" })).toBeVisible();
    await page.getByRole("combobox", { name: "Project" }).selectOption({ label: "Client work" });
    await expect(page.getByRole("button", { name: /Invoice export/ })).toBeVisible();
  });

  test("every tap target in the notes view is at least 44px", async ({ page }) => {
    await savedNotes(page, DOC);
    await page.goto("/notes");
    await page.getByRole("button", { name: /PWA caching/ }).click();
    await expect(page.getByRole("heading", { name: "PWA caching", level: 2 })).toBeVisible();
    const small = await page.evaluate(() =>
      [...document.querySelectorAll("main button, main input, main textarea, main select")]
        .filter((el) => (el as HTMLElement).offsetParent !== null)
        .map((el) => ({ name: el.getAttribute("aria-label") ?? el.textContent?.trim(), box: el.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && Math.min(box.width, box.height) < 44 - 0.5)
        .map(({ name, box }) => `${name}: ${Math.round(box.width)}×${Math.round(box.height)}`),
    );
    expect(small).toEqual([]);
  });
});
