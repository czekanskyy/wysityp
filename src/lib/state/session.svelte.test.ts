// @vitest-environment jsdom
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MetadataSnapshot, Settings, TreeNode } from "../../bindings";
import type { StartupAppearance } from "../appearance";
import { initLocale } from "../locale";
import { m } from "../../paraglide/messages.js";

const hoisted = vi.hoisted(() => ({
  api: {
    listTemplates: vi.fn(),
    listGlobalRecents: vi.fn(),
    listRecentNotes: vi.fn(),
    createBlankNote: vi.fn(),
    createFromTemplate: vi.fn(),
    restoreSession: vi.fn(),
    restoreDrafts: vi.fn(),
    saveSession: vi.fn(),
    setTheme: vi.fn(),
    setLocale: vi.fn(),
    setPageColor: vi.fn(),
    setFonts: vi.fn(),
    setSetting: vi.fn(),
    setKeys: vi.fn(),
    chooseDraftsDir: vi.fn(),
    holdClose: vi.fn(),
    saveNote: vi.fn(),
    saveDraftAs: vi.fn(),
    renderNote: vi.fn(),
    noteChangedOnDisk: vi.fn(),
    listDrafts: vi.fn(),
    openWorkspace: vi.fn(),
    listRecentFolders: vi.fn(),
    openRecentFolder: vi.fn(),
    listTree: vi.fn(),
    releaseWorkspacePaths: vi.fn(),
    adoptOpenPaths: vi.fn(),
    closeWorkspace: vi.fn(),
    noteFullPath: vi.fn(),
    openNote: vi.fn(),
    createFolder: vi.fn(),
    renameEntry: vi.fn(),
    deleteEntry: vi.fn(),
    duplicateNote: vi.fn(),
    revealInExplorer: vi.fn(),
    listSymbols: vi.fn(),
    listTypstCompletions: vi.fn(),
    indexNoteRefs: vi.fn(),
    indexWorkspaceRefs: vi.fn(),
    checkSpelling: vi.fn(),
    suggestSpelling: vi.fn(),
    listDictionary: vi.fn(),
    addDictionaryWord: vi.fn(),
    removeDictionaryWord: vi.fn(),
    listRecentSymbols: vi.fn(),
    recordRecentSymbol: vi.fn(),
    listNoteImages: vi.fn(),
    pickNoteImage: vi.fn(),
    readNoteImage: vi.fn(),
    searchNotes: vi.fn(),
    getMetadata: vi.fn(),
    setItemDeco: vi.fn(),
    setNoteTags: vi.fn(),
    upsertTagDef: vi.fn(),
    createAndAssignTag: vi.fn(),
    deleteTagDef: vi.fn(),
    createTitledNote: vi.fn(),
    searchNotesPalette: vi.fn(),
  },
  close: {
    handler: null as null | ((event: { preventDefault(): void }) => unknown),
    destroy: vi.fn(),
  },
}));

vi.mock("../api", () => ({ api: hoisted.api }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.2.3" }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onCloseRequested: async (
      handler: (event: { preventDefault(): void }) => unknown,
    ) => {
      hoisted.close.handler = handler;
      return () => undefined;
    },
    destroy: hoisted.close.destroy,
  }),
}));

import App from "../../App.svelte";
import { closeTopLayer, openLayerCount } from "../layers";
import { EMPTY_METADATA } from "../metadata";
import { isAbsoluteKey } from "../tabs";
import NoteStage from "../shell/NoteStage.svelte";
import { installBrowserGaps, render } from "../ui/testSupport.svelte";
import { Session } from "./session.svelte";

const api = hoisted.api;

function settings(over: Partial<Settings> = {}): Settings {
  return {
    locale: "pl",
    theme: "system",
    page_color: "beige",
    page_follow: false,
    accent: "blue",
    ui_size: "m",
    source_font: "JetBrains Mono",
    render_font: "Inter",
    source_size: 13,
    ligatures: false,
    render_size: 17,
    line_height: 1.65,
    align: "left",
    view: "split",
    line_numbers: true,
    wrap: true,
    autopair: true,
    list_continue: true,
    autocomplete: true,
    autosave: true,
    autosave_delay: 1,
    restore_tabs: true,
    pdf_paper: "A4",
    pdf_margin: 2.5,
    pdf_numbers: true,
    pdf_open: false,
    packages_online: true,
    drafts_dir: "",
    drafts_dir_in_use: "C:\\Data\\drafts",
    keys: {},
    preview_tabs: true,
    confirm_delete: true,
    spellcheck: true,
    toolbar: "compact",
    status_bar: true,
    ui_style: "fixed",
    top_autohide: false,
    sb_autohide: false,
    status_autohide: false,
    vtb_autohide: true,
    typst_version: "0.15.1",
    ...over,
  };
}

function startupFor(saved: Settings): StartupAppearance {
  return {
    theme: saved.theme as StartupAppearance["theme"],
    pageColor: saved.page_color as StartupAppearance["pageColor"],
    pageFollow: saved.page_follow,
    accent: saved.accent as StartupAppearance["accent"],
    uiSize: saved.ui_size as StartupAppearance["uiSize"],
    restoreTabs: saved.restore_tabs,
    sourceFont: saved.source_font,
    renderFont: saved.render_font,
    settings: saved,
    error: "",
  };
}

/** A stand in for Windows dark mode that the test can flip. */
function fakeSystemTheme(initialDark: boolean) {
  let dark = initialDark;
  const listeners = new Set<() => void>();
  const query = {
    get matches() {
      return dark;
    },
    media: "(prefers-color-scheme: dark)",
    addEventListener: (_: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      listeners.delete(listener),
  };
  window.matchMedia = (() => query) as unknown as typeof window.matchMedia;
  return {
    set(next: boolean) {
      dark = next;
      for (const listener of [...listeners]) listener();
      flushSync();
    },
    listeners,
  };
}

let stop: (() => void) | undefined;

async function start(saved: Settings = settings()) {
  // main.ts does this before the page mounts. It also registers the
  // custom strategy that lets applyLocale switch messages in memory.
  initLocale(saved.locale);
  let session!: Session;
  stop = $effect.root(() => {
    session = new Session(startupFor(saved));
  });
  flushSync();
  await settle();
  return session;
}

async function settle() {
  for (let round = 0; round < 3; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
  }
}

function chord(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
}

const CTRL_COMMA = { key: ",", code: "Comma", ctrlKey: true };

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.listTemplates.mockResolvedValue({
    shipped: [],
    yours: [],
    folder_ready: true,
  });
  api.listGlobalRecents.mockResolvedValue([]);
  api.listRecentFolders.mockResolvedValue([]);
  api.listRecentNotes.mockResolvedValue([]);
  api.restoreSession.mockResolvedValue({ files: [], active: "" });
  api.restoreDrafts.mockResolvedValue({ files: [], active: "" });
  api.saveSession.mockResolvedValue(null);
  api.holdClose.mockResolvedValue(undefined);
  api.listDrafts.mockResolvedValue([]);
  api.listSymbols.mockResolvedValue([]);
  api.listTypstCompletions.mockResolvedValue([]);
  api.indexNoteRefs.mockResolvedValue({ targets: [], linked_files: [] });
  api.indexWorkspaceRefs.mockResolvedValue({ files: [] });
  api.checkSpelling.mockResolvedValue([]);
  api.suggestSpelling.mockResolvedValue([]);
  api.listDictionary.mockResolvedValue([]);
  api.addDictionaryWord.mockResolvedValue([]);
  api.removeDictionaryWord.mockResolvedValue([]);
  api.listRecentSymbols.mockResolvedValue([]);
  api.recordRecentSymbol.mockImplementation(async (name: string) => [name]);
  api.getMetadata.mockResolvedValue(EMPTY_METADATA);
  hoisted.close.handler = null;
  hoisted.close.destroy.mockReset();
  fakeSystemTheme(false);
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.accent;
  delete document.documentElement.dataset.uiSize;
});

afterEach(() => {
  stop?.();
  stop = undefined;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("restore_tabs", () => {
  // covers: AC-15
  it("opens the stored tabs when restore_tabs is on", async () => {
    api.restoreSession.mockResolvedValue({
      files: [
        {
          path: "C:\\Data\\drafts\\a.typ",
          text: "= A",
          fingerprint: { size: 3, modified: 1 },
          draft: true,
          template: false,
        },
      ],
      active: "C:\\Data\\drafts\\a.typ",
    });
    const session = await start(settings({ restore_tabs: true }));
    expect(api.restoreSession).toHaveBeenCalledTimes(1);
    expect(session.tabs).toHaveLength(1);
  });

  // covers: AC-15
  it("starts on the welcome page and never reads the stored session when it is off", async () => {
    const session = await start(settings({ restore_tabs: false }));
    expect(api.restoreSession).not.toHaveBeenCalled();
    expect(session.tabs).toHaveLength(0);
    // Templates and recents still load for the welcome page.
    expect(api.listTemplates).toHaveBeenCalled();
    expect(api.listGlobalRecents).toHaveBeenCalled();
  });

  it("still opens drafts that hold text when it is off, and skips blank ones", async () => {
    const draft = (name: string, text: string) => ({
      path: `C:\\Data\\drafts\\${name}`,
      text,
      fingerprint: { size: text.length, modified: 1 },
      draft: true,
      template: false,
    });
    api.restoreDrafts.mockResolvedValue({
      files: [
        draft("a.typ", "= Tytuł\n"),
        draft("b.typ", "= Wykład 3\nTreść"),
        draft("c.typ", "  \n"),
      ],
      active: "C:\\Data\\drafts\\a.typ",
    });
    const session = await start(settings({ restore_tabs: false }));
    expect(api.restoreSession).not.toHaveBeenCalled();
    expect(session.tabs.map((tab) => tab.key)).toEqual([
      "C:\\Data\\drafts\\b.typ",
    ]);
    expect(session.active?.key).toBe("C:\\Data\\drafts\\b.typ");
  });

  // covers: AC-15
  it("does not overwrite the stored session on close while it is off", async () => {
    await start(settings({ restore_tabs: false }));
    await hoisted.close.handler?.({ preventDefault: () => undefined });
    expect(api.saveSession).not.toHaveBeenCalled();
    expect(hoisted.close.destroy).toHaveBeenCalledTimes(1);
  });

  // covers: AC-15
  it("writes the session on close while it is on", async () => {
    await start(settings({ restore_tabs: true }));
    await hoisted.close.handler?.({ preventDefault: () => undefined });
    expect(api.saveSession).toHaveBeenCalledTimes(1);
    expect(hoisted.close.destroy).toHaveBeenCalledTimes(1);
  });

  // covers: AC-15
  it("starts writing the session again once it is turned back on", async () => {
    const session = await start(settings({ restore_tabs: false }));
    api.setSetting.mockResolvedValue(settings({ restore_tabs: true }));
    await session.setSetting({ key: "restore_tabs", value: true });
    expect(session.restoreTabs).toBe(true);
    await hoisted.close.handler?.({ preventDefault: () => undefined });
    expect(api.saveSession).toHaveBeenCalledTimes(1);
  });
});

describe("the view setting", () => {
  // covers: AC-18
  it("starts in the saved view, mapping page to the rendered view", async () => {
    for (const [saved, shown] of [
      ["source", "source"],
      ["split", "split"],
      ["page", "rendered"],
    ] as const) {
      const session = await start(settings({ view: saved }));
      expect(session.viewMode, saved).toBe(shown);
      stop?.();
    }
  });

  // covers: AC-18
  it("starts in split when the view is missing or unknown", async () => {
    const session = await start(settings({ view: "wide" }));
    expect(session.viewMode).toBe("split");
  });

  // covers: AC-18
  it("saves and shows a view chosen in settings at once", async () => {
    const session = await start(settings({ view: "split" }));
    api.setSetting.mockResolvedValue(settings({ view: "page" }));
    await session.setStartView("rendered");
    expect(api.setSetting).toHaveBeenCalledWith({
      key: "view",
      value: "page",
    });
    expect(session.viewMode).toBe("rendered");
    expect(session.settingsView.startView).toBe("rendered");
  });

  // covers: AC-18
  it("keeps a toolbar or shortcut switch for the session and does not write it", async () => {
    const session = await start(settings({ view: "split" }));
    session.setView("source");
    await settle();
    expect(session.viewMode).toBe("source");
    expect(api.setSetting).not.toHaveBeenCalled();
    // The saved choice, shown in settings, is still split.
    expect(session.settingsView.startView).toBe("split");
  });

  // covers: AC-8, AC-18
  it("does not switch the view when the write is refused", async () => {
    const session = await start(settings({ view: "split" }));
    api.setSetting.mockRejectedValue(new Error("refused"));
    await session.setStartView("source");
    expect(session.viewMode).toBe("split");
    expect(session.settingsView.startView).toBe("split");
  });
});

describe("theme, accent, and UI size on html", () => {
  // covers: AC-11
  it("leaves data-theme off html for system and sets it for light and dark", async () => {
    const session = await start();
    const root = document.documentElement;
    session.applySettings(settings({ theme: "dark" }));
    expect(root.dataset.theme).toBe("dark");
    session.applySettings(settings({ theme: "light" }));
    expect(root.dataset.theme).toBe("light");
    session.applySettings(settings({ theme: "system" }));
    expect("theme" in root.dataset).toBe(false);
    expect(root.hasAttribute("data-theme")).toBe(false);
  });

  // covers: AC-11
  it("reads an unknown theme word as system", async () => {
    const session = await start();
    session.applySettings(settings({ theme: "dark" }));
    session.applySettings(settings({ theme: "sepia" }));
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    expect(session.theme).toBe("system");
  });

  // covers: AC-12
  it("leaves data-accent off html for blue and sets it for the others", async () => {
    const session = await start();
    const root = document.documentElement;
    for (const accent of ["teal", "violet", "amber", "green"]) {
      session.applySettings(settings({ accent }));
      expect(root.dataset.accent).toBe(accent);
    }
    session.applySettings(settings({ accent: "blue" }));
    expect(root.hasAttribute("data-accent")).toBe(false);
  });

  // covers: AC-13
  it("leaves data-ui-size off html for medium and sets it for small and large", async () => {
    const session = await start();
    const root = document.documentElement;
    session.applySettings(settings({ ui_size: "l" }));
    expect(root.dataset.uiSize).toBe("l");
    session.applySettings(settings({ ui_size: "s" }));
    expect(root.dataset.uiSize).toBe("s");
    session.applySettings(settings({ ui_size: "m" }));
    expect(root.hasAttribute("data-ui-size")).toBe(false);
  });

  // covers: AC-10
  it("switches the language at once and shows the saved settings", async () => {
    const session = await start();
    api.setLocale.mockResolvedValue(settings({ locale: "en", theme: "dark" }));
    await session.changeLocale("en");
    expect(session.locale).toBe("en");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(session.settingsCopy.general).toBe("General");
    api.setLocale.mockResolvedValue(settings({ locale: "pl" }));
    await session.changeLocale("pl");
    expect(session.settingsCopy.general).toBe("Ogólne");
  });
});

describe("page_follow", () => {
  // covers: AC-14
  it("shows the stored page colour while page_follow is off", async () => {
    const session = await start(settings({ page_color: "beige" }));
    expect(session.pageColor).toBe("beige");
    expect(session.settingsView.shownPage).toBe("beige");
  });

  // covers: AC-14
  it("shows white on a light theme and graphite on a dark one, keeping page_color", async () => {
    const session = await start(
      settings({ page_follow: true, theme: "light", page_color: "oled" }),
    );
    expect(session.pageColor).toBe("white");
    session.applySettings(
      settings({ page_follow: true, theme: "dark", page_color: "oled" }),
    );
    expect(session.pageColor).toBe("graphite");
    expect(session.settingsView.pageColor).toBe("oled");
    expect(session.settingsView.shownPage).toBe("graphite");
  });

  // covers: AC-14
  it("follows a Windows switch live when the theme is system", async () => {
    const system = fakeSystemTheme(false);
    const session = await start(
      settings({ page_follow: true, theme: "system", page_color: "beige" }),
    );
    expect(session.pageColor).toBe("white");
    system.set(true);
    expect(session.pageColor).toBe("graphite");
    expect(session.settingsView.systemDark).toBe(true);
    system.set(false);
    expect(session.pageColor).toBe("white");
  });

  // covers: AC-14
  it("ignores Windows when the theme is forced, and when page_follow is off", async () => {
    const system = fakeSystemTheme(false);
    const forced = await start(
      settings({ page_follow: true, theme: "light", page_color: "beige" }),
    );
    system.set(true);
    expect(forced.pageColor).toBe("white");
    stop?.();

    const manual = await start(
      settings({ page_follow: false, theme: "system", page_color: "beige" }),
    );
    system.set(false);
    system.set(true);
    expect(manual.pageColor).toBe("beige");
  });

  // covers: AC-14
  it("stops listening to Windows when the session ends", async () => {
    const system = fakeSystemTheme(false);
    await start();
    expect(system.listeners.size).toBe(1);
    stop?.();
    stop = undefined;
    expect(system.listeners.size).toBe(0);
  });
});

describe("opening and closing settings", () => {
  // covers: AC-1
  it("opens and closes from the settings action, as the Ctrl+Comma chord toggles it", async () => {
    const session = await start();
    const open = chord(CTRL_COMMA);
    session.onWindowKey(open);
    expect(open.defaultPrevented).toBe(true);
    expect(session.settingsOpen).toBe(true);
    const close = chord(CTRL_COMMA);
    session.onWindowKey(close);
    expect(close.defaultPrevented).toBe(true);
    expect(session.settingsOpen).toBe(false);
  });

  // covers: AC-1
  it("opens from the palette entry named Ustawienia", async () => {
    const session = await start();
    session.palette = "commands";
    const entry = session.commands.find((command) => command.id === "settings");
    expect(entry?.label).toBe("Ustawienia");
    session.perform("settings");
    expect(session.settingsOpen).toBe(true);
    expect(session.palette).toBe("closed");
  });

  // covers: AC-1
  it("has no appearance action any more", async () => {
    const session = await start();
    expect(
      session.commands.some((command) => command.id === "appearance"),
    ).toBe(false);
    expect(session.perform("appearance")).toBe(false);
    expect(session.settingsOpen).toBe(false);
  });

  // covers: AC-1
  it("remembers the focused element and forgets the page body as an opener", async () => {
    const session = await start();
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    session.openSettings();
    expect(session.settingsTrigger).toBe(button);
    session.closeSettings();
    button.blur();
    session.openSettings();
    expect(session.settingsTrigger).toBeNull();
  });

  // covers: AC-1
  it("closes the palette and the shortcut sheet when it opens, and clears an old error", async () => {
    const session = await start();
    session.palette = "notes";
    session.shortcutsOpen = true;
    session.settingsError = "old";
    session.openSettings();
    expect(session.palette).toBe("closed");
    expect(session.shortcutsOpen).toBe(false);
    expect(session.settingsError).toBe("");
  });

  // covers: AC-1, AC-4
  it("lets only its own chord through while the modal is open", async () => {
    const session = await start();
    session.openSettings();
    const save = chord({ key: "s", code: "KeyS", ctrlKey: true });
    session.onWindowKey(save);
    // The modal owns the keyboard: the window did not run Save.
    expect(save.defaultPrevented).toBe(false);
    const newNote = chord({ key: "n", code: "KeyN", ctrlKey: true });
    session.onWindowKey(newNote);
    expect(newNote.defaultPrevented).toBe(false);
    expect(session.settingsOpen).toBe(true);
  });

  // covers: AC-24
  it("leaves every key to the recorder while a shortcut is recorded", async () => {
    const session = await start();
    session.openSettings();
    session.recordingKeys = true;
    const toggle = chord(CTRL_COMMA);
    session.onWindowKey(toggle);
    expect(toggle.defaultPrevented).toBe(false);
    expect(session.settingsOpen).toBe(true);
    session.recordingKeys = false;
    session.onWindowKey(chord(CTRL_COMMA));
    expect(session.settingsOpen).toBe(false);
  });

  // covers: AC-1
  it("opens over the palette with the same chord", async () => {
    const session = await start();
    session.openPalette("commands");
    session.onWindowKey(chord(CTRL_COMMA));
    expect(session.settingsOpen).toBe(true);
    expect(session.palette).toBe("closed");
  });

  // covers: AC-38
  it("steps aside for the shortcut sheet from the About button", async () => {
    const session = await start();
    session.openSettings();
    session.showShortcutsFromSettings();
    expect(session.settingsOpen).toBe(false);
    expect(session.shortcutsOpen).toBe(true);
  });

  // covers: AC-38
  it("reads the app version from Tauri", async () => {
    const session = await start();
    await expect(session.appVersion()).resolves.toBe("1.2.3");
  });
});

describe("writing a setting", () => {
  // covers: AC-6
  it("shows what Rust returned, not what the control asked for", async () => {
    const session = await start();
    api.setSetting.mockResolvedValue(settings({ accent: "teal" }));
    await session.setSetting({ key: "accent", value: "violet" });
    expect(session.accent).toBe("teal");
    expect(document.documentElement.dataset.accent).toBe("teal");
  });

  // covers: AC-8
  it("keeps the saved value and shows the reason in the open modal on a refusal", async () => {
    const session = await start();
    session.openSettings();
    api.setSetting.mockRejectedValue(new Error("BadSetting: line_height"));
    await session.setSetting({ key: "line_height", value: 1.33 });
    expect(session.settingsView.prefs.lineHeight).toBe(1.65);
    expect(session.settingsError).toContain("line_height");
    expect(session.toasts).toEqual([]);
  });

  // covers: AC-8
  it("shows the reason as an err toast when the modal is closed", async () => {
    const session = await start();
    api.setSetting.mockRejectedValue(new Error("disk full"));
    await session.setSetting({ key: "wrap", value: false });
    expect(session.settingsError).toBe("");
    expect(session.toasts).toHaveLength(1);
    expect(session.toasts[0]?.type).toBe("err");
    expect(session.toasts[0]?.text).toContain("disk full");
  });

  // covers: AC-8
  it("clears an old error after the next good write", async () => {
    const session = await start();
    session.openSettings();
    api.setSetting.mockRejectedValueOnce(new Error("refused"));
    await session.setSetting({ key: "wrap", value: false });
    expect(session.settingsError).not.toBe("");
    api.setSetting.mockResolvedValue(settings({ wrap: false }));
    await session.setSetting({ key: "wrap", value: false });
    expect(session.settingsError).toBe("");
    expect(session.settingsView.prefs.wrap).toBe(false);
  });

  // covers: AC-8
  it("shows a refused theme, page colour, font, and key write the same way", async () => {
    const session = await start();
    session.openSettings();
    api.setTheme.mockRejectedValue(new Error("theme refused"));
    await session.setTheme("dark");
    expect(session.settingsError).toContain("theme refused");
    api.setPageColor.mockRejectedValue(new Error("page refused"));
    await session.setPageColor("oled");
    expect(session.settingsError).toContain("page refused");
    api.setFonts.mockRejectedValue(new Error("font refused"));
    await session.setFonts("Nope", "Inter");
    expect(session.settingsError).toContain("font refused");
    api.setKeys.mockRejectedValue(new Error("BadShortcut: save"));
    await session.setKeys({ save: "S" });
    expect(session.settingsError).toContain("BadShortcut");
    expect(session.theme).toBe("system");
    expect(session.sourceFont).toBe("JetBrains Mono");
  });

  // covers: AC-6
  it("serialises quick changes so they land in the order they were made", async () => {
    const session = await start();
    const order: string[] = [];
    api.setSetting.mockImplementation(async (change: { key: string }) => {
      order.push(`start:${change.key}`);
      await new Promise((resolve) =>
        setTimeout(resolve, change.key === "wrap" ? 20 : 0),
      );
      order.push(`end:${change.key}`);
      return settings();
    });
    await Promise.all([
      session.setSetting({ key: "wrap", value: false }),
      session.setSetting({ key: "autopair", value: false }),
    ]);
    expect(order).toEqual([
      "start:wrap",
      "end:wrap",
      "start:autopair",
      "end:autopair",
    ]);
  });
});

describe("shortcut overrides", () => {
  // covers: AC-25
  it("takes effect at once for the window, the sheet, and the palette", async () => {
    const session = await start();
    expect(session.shortcutFor("show-shortcuts")).toEqual(["Ctrl", "/"]);
    api.setKeys.mockResolvedValue(
      settings({ keys: { "show-shortcuts": "Ctrl+Alt+J" } }),
    );
    await session.setKeys({ "show-shortcuts": "Ctrl+Alt+J" });
    expect(session.shortcutFor("show-shortcuts")).toEqual(["Ctrl", "Alt", "J"]);

    const old = chord({ key: "/", code: "Slash", ctrlKey: true });
    session.onWindowKey(old);
    expect(old.defaultPrevented).toBe(false);
    expect(session.shortcutsOpen).toBe(false);

    const fresh = chord({
      key: "j",
      code: "KeyJ",
      ctrlKey: true,
      altKey: true,
    });
    session.onWindowKey(fresh);
    expect(fresh.defaultPrevented).toBe(true);
    expect(session.shortcutsOpen).toBe(true);

    const row = session.shortcutEntries.find(
      (entry) => entry.id === "show-shortcuts",
    );
    expect(JSON.stringify(row)).toContain("J");
  });

  // covers: AC-26
  it("ignores a bad entry on its own and applies the good one", async () => {
    const session = await start(
      settings({ keys: { save: "S", "toggle-sidebar": "Ctrl+Alt+J" } }),
    );
    expect(session.shortcutFor("save")).toEqual(["Ctrl", "S"]);
    expect(session.shortcutFor("toggle-sidebar")).toEqual(["Ctrl", "Alt", "J"]);
  });

  // covers: AC-25
  it("a removed shortcut stops running its action", async () => {
    const session = await start(settings({ keys: { settings: "" } }));
    const event = chord(CTRL_COMMA);
    session.onWindowKey(event);
    expect(event.defaultPrevented).toBe(false);
    expect(session.settingsOpen).toBe(false);
    expect(session.shortcutFor("settings")).toEqual([]);
  });

  // covers: AC-27
  it("starts with Settings on Ctrl+Comma", async () => {
    const session = await start();
    expect(session.shortcutFor("settings")).toEqual(["Ctrl", ","]);
  });
});

describe("what the modal is shown", () => {
  // covers: AC-6
  it("reads every resolved value from the saved settings", async () => {
    const session = await start(
      settings({
        autosave: false,
        autosave_delay: 5,
        packages_online: false,
        pdf_paper: "Letter",
        pdf_margin: 3.5,
        pdf_numbers: false,
        pdf_open: true,
        drafts_dir_in_use: "D:\\Notes",
        typst_version: "0.15.9",
        restore_tabs: false,
        view: "source",
      }),
    );
    const view = session.settingsView;
    expect(view).toMatchObject({
      autosave: false,
      autosaveDelay: 5,
      packagesOnline: false,
      pdf: { paper: "Letter", marginCm: 3.5, numbers: false, open: true },
      draftsDir: "D:\\Notes",
      typstVersion: "0.15.9",
      restoreTabs: false,
      startView: "source",
    });
  });

  // covers: AC-5
  it("draws the preview from the same saved values", async () => {
    const session = await start(
      settings({
        source_size: 18,
        ligatures: true,
        line_numbers: false,
        render_size: 21,
        line_height: 1.9,
        align: "justify",
        source_font: "Fira Code",
        render_font: "Georgia",
      }),
    );
    expect(session.previewLook).toEqual({
      sourceFont: "Fira Code",
      sourceSize: 18,
      ligatures: true,
      lineNumbers: false,
      renderFont: "Georgia",
      renderSize: 21,
      lineHeight: 1.9,
      align: "justify",
    });
    api.setSetting.mockResolvedValue(settings({ line_height: 1.95 }));
    await session.setSetting({ key: "line_height", value: 1.95 });
    expect(session.previewLook.lineHeight).toBe(1.95);
  });

  // covers: AC-7
  it("opens on the defaults when the settings could not be read", async () => {
    let session!: Session;
    stop = $effect.root(() => {
      session = new Session({
        ...startupFor(settings()),
        theme: "system",
        pageColor: "white",
        settings: null,
        error: "settings.json is broken",
      });
    });
    flushSync();
    await settle();
    expect(session.settingsView).toMatchObject({
      autosave: true,
      autosaveDelay: 1,
      packagesOnline: true,
      startView: "split",
      pdf: { paper: "A4", marginCm: 2.5, numbers: true, open: false },
    });
    expect(session.toasts[0]?.type).toBe("err");
    expect(session.toasts[0]?.text).toContain("settings.json is broken");
  });
});

describe("changing the drafts folder", () => {
  // covers: AC-33
  it("returns null and changes nothing when the picker is cancelled", async () => {
    const session = await start();
    api.chooseDraftsDir.mockResolvedValue(null);
    await expect(session.changeDraftsDir()).resolves.toBeNull();
    expect(session.settingsView.draftsDir).toBe("C:\\Data\\drafts");
  });

  // covers: AC-33
  it("shows the new folder and says how many drafts moved", async () => {
    const session = await start();
    api.chooseDraftsDir.mockResolvedValue({
      settings: settings({ drafts_dir_in_use: "D:\\New" }),
      moved: [
        { from: "C:\\Data\\drafts\\a.typ", to: "D:\\New\\a.typ" },
        { from: "C:\\Data\\drafts\\b.typ", to: "D:\\New\\b.typ" },
      ],
    });
    await expect(session.changeDraftsDir()).resolves.toBe(2);
    expect(session.settingsView.draftsDir).toBe("D:\\New");
  });

  // covers: AC-34
  it("passes Rust's refusal on and keeps the old folder", async () => {
    const session = await start();
    api.chooseDraftsDir.mockRejectedValue(new Error("DraftNameTaken: a.typ"));
    await expect(session.changeDraftsDir()).rejects.toThrow("DraftNameTaken");
    expect(session.settingsView.draftsDir).toBe("C:\\Data\\drafts");
  });
});

describe("closing the active tab", () => {
  const note = (name: string, text: string) => ({
    path: `C:\\Notes\\${name}`,
    text,
    fingerprint: { size: text.length, modified: 1 },
    draft: false,
    template: false,
  });

  /** Two note tabs with the real stage (tab strip and editor) mounted. */
  async function twoTabs(
    saved: Settings,
    texts: [string, string] = ["= Sample\n", "= Second\n"],
  ) {
    // CodeMirror measures text ranges, which jsdom does not lay out.
    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();
    api.restoreSession.mockResolvedValue({
      files: [note("sample.typ", texts[0]), note("second.typ", texts[1])],
      active: "C:\\Notes\\sample.typ",
    });
    api.saveNote.mockResolvedValue(null);
    api.noteChangedOnDisk.mockResolvedValue(false);
    api.renderNote.mockReturnValue(new Promise(() => undefined));
    const session = await start(saved);
    const stage = render(NoteStage, { session });
    await settle();
    return { session, stage };
  }

  function writesTo(path: string): string[] {
    return api.saveNote.mock.calls
      .filter(([target]) => target === path)
      .map(([, text]) => text as string);
  }

  // covers: AC-22
  it("keeps each tab's own text when you switch tabs", async () => {
    const { session, stage } = await twoTabs(settings({ autosave: false }));
    session.editor?.insertText("abc");
    flushSync();
    const typed = session.editor?.getText() ?? "";
    const second = session.tabs.find(
      (tab) => tab.key === "C:\\Notes\\second.typ",
    );
    await session.focusTab(second?.id ?? 0);
    await settle();

    expect(session.tabs.map((tab) => [tab.key, tab.text])).toEqual([
      ["C:\\Notes\\sample.typ", typed],
      ["C:\\Notes\\second.typ", "= Second\n"],
    ]);
    expect(session.editor?.getText()).toBe("= Second\n");
    expect(writesTo("C:\\Notes\\second.typ")).not.toContain(typed);
    expect(writesTo("C:\\Notes\\sample.typ")).not.toContain("= Second\n");
    stage.unmount();
  });

  it("leaves a clean tab clean when you switch away from it", async () => {
    const { session, stage } = await twoTabs(settings({ autosave: false }));
    const first = session.tabs.find(
      (tab) => tab.key === "C:\\Notes\\sample.typ",
    );
    const second = session.tabs.find(
      (tab) => tab.key === "C:\\Notes\\second.typ",
    );
    await session.focusTab(second?.id ?? 0);
    await settle();
    await session.focusTab(first?.id ?? 0);
    await settle();

    for (const tab of session.tabs) {
      expect([tab.key, tab.dirty, tab.savePhase]).toEqual([
        tab.key,
        false,
        "saved",
      ]);
    }
    expect(api.saveNote).not.toHaveBeenCalled();
    stage.unmount();
  });

  const crlf: [string, string] = [
    "= Sample\r\nfirst line\r\nsecond line\r\n",
    "= Second\r\nother line\r\n",
  ];

  it.each([true, false])(
    "never writes a clean CRLF note when you switch away from it (autosave %s)",
    async (autosave) => {
      const { session, stage } = await twoTabs(settings({ autosave }), crlf);
      const first = session.tabs.find(
        (tab) => tab.key === "C:\\Notes\\sample.typ",
      );
      const second = session.tabs.find(
        (tab) => tab.key === "C:\\Notes\\second.typ",
      );
      await session.focusTab(second?.id ?? 0);
      await settle();
      await session.focusTab(first?.id ?? 0);
      await settle();

      for (const tab of session.tabs) {
        expect([tab.key, tab.dirty, tab.savePhase]).toEqual([
          tab.key,
          false,
          "saved",
        ]);
      }
      expect(api.saveNote).not.toHaveBeenCalled();
      stage.unmount();
    },
  );

  it.each([true, false])(
    "never writes a clean CRLF note when you close it (autosave %s)",
    async (autosave) => {
      const { session, stage } = await twoTabs(settings({ autosave }), crlf);
      await session.closeTab(session.activeId);
      await settle();
      const left = session.activeId;
      await session.closeTab(left);
      await settle();

      expect(session.tabs).toEqual([]);
      expect(api.saveNote).not.toHaveBeenCalled();
      stage.unmount();
    },
  );

  it("saves an edited CRLF note once, with the edit", async () => {
    const { session, stage } = await twoTabs(
      settings({ autosave: false }),
      crlf,
    );
    session.editor?.insertText("Q");
    flushSync();
    await session.saveActive();
    await settle();

    const writes = writesTo("C:\\Notes\\sample.typ");
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain("Q");
    expect(session.active?.dirty).toBe(false);
    stage.unmount();
  });

  // A note that has not changed is never written (AGENTS.md, invariants).
  it("never writes an unchanged CRLF note on Ctrl+S, then saves once after an edit", async () => {
    const { session, stage } = await twoTabs(
      settings({ autosave: false }),
      crlf,
    );
    await session.saveActive();
    await settle();
    expect(api.saveNote).not.toHaveBeenCalled();

    session.editor?.insertText("Q");
    flushSync();
    await session.saveActive();
    await settle();
    expect(writesTo("C:\\Notes\\sample.typ")).toHaveLength(1);

    await session.saveActive();
    await settle();
    expect(writesTo("C:\\Notes\\sample.typ")).toHaveLength(1);
    stage.unmount();
  });

  it("still opens Save As on Ctrl+S for an unchanged draft", async () => {
    api.restoreSession.mockResolvedValue({
      files: [
        {
          path: "C:\\Data\\drafts\\untitled.typ",
          text: "= \n",
          fingerprint: { size: 3, modified: 1 },
          draft: true,
          template: false,
        },
      ],
      active: "C:\\Data\\drafts\\untitled.typ",
    });
    api.saveDraftAs.mockResolvedValue(null);
    const session = await start(settings());

    await session.saveActive();
    await settle();

    expect(api.saveDraftAs).toHaveBeenCalledWith(
      "C:\\Data\\drafts\\untitled.typ",
    );
    expect(api.saveNote).not.toHaveBeenCalled();
  });

  // covers: AC-22
  it.each([true, false])(
    "removes the tab and never writes its text into the neighbour (autosave %s)",
    async (autosave) => {
      const { session, stage } = await twoTabs(settings({ autosave }));
      expect(session.active?.key).toBe("C:\\Notes\\sample.typ");
      const closing = session.activeId;
      session.editor?.insertText("abc");
      flushSync();
      const typed = session.editor?.getText() ?? "";
      expect(typed).toContain("abc");

      await session.closeTab(closing);
      await settle();

      expect(writesTo("C:\\Notes\\sample.typ")).toContain(typed);
      expect(session.tabs.map((tab) => tab.key)).toEqual([
        "C:\\Notes\\second.typ",
      ]);
      expect(stage.host.textContent).not.toContain("sample.typ");
      expect(session.active?.key).toBe("C:\\Notes\\second.typ");
      expect(session.editor?.getText()).toBe("= Second\n");

      // A later flush (Ctrl+S, blur, autosave) saves the neighbour as it is.
      await session.saveActive();
      await settle();
      expect(writesTo("C:\\Notes\\second.typ")).not.toContain(typed);
      stage.unmount();
    },
  );
});

describe("the folder, Luźne pliki, and Szkice (spec 0011)", () => {
  const ROOT = "C:\\Notes\\";
  const file = (name: string, text: string) => ({
    path: `${ROOT}${name}`,
    text,
    fingerprint: { size: text.length, modified: 1 },
    draft: false,
    template: false,
  });
  const folderNode = (path: string) => ({
    name: path.split("/").pop() ?? path,
    path,
    kind: "folder" as const,
    children: [],
  });
  const noteNode = (path: string) => ({
    name: path.split("/").pop() ?? path,
    path,
    kind: "note" as const,
    children: [],
  });

  /** Two notes of the folder C:\Notes, opened as a folder, stage mounted. */
  async function inFolder(saved: Settings = settings({ autosave: false })) {
    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();
    api.restoreSession.mockResolvedValue({
      files: [file("a.typ", "= A\n"), file("b.typ", "= B\n")],
      active: `${ROOT}a.typ`,
    });
    api.saveNote.mockResolvedValue(null);
    api.noteChangedOnDisk.mockResolvedValue(false);
    // The page render is not under test here; a refused render is quiet.
    api.renderNote.mockRejectedValue(new Error("no render in tests"));
    api.releaseWorkspacePaths.mockImplementation(async (keys: string[]) =>
      keys.map((key) => (key.includes(":") ? key : `${ROOT}${key}`)),
    );
    api.adoptOpenPaths.mockImplementation(async (keys: string[]) =>
      keys.map((key) => (key.startsWith(ROOT) ? key.slice(ROOT.length) : key)),
    );
    api.openWorkspace.mockResolvedValue({ root_name: "Notes", notes: [] });
    api.listTree.mockResolvedValue([
      folderNode("Nowy folder"),
      noteNode("a.typ"),
      noteNode("b.typ"),
    ]);
    api.closeWorkspace.mockResolvedValue(undefined);
    const session = await start(saved);
    const stage = render(NoteStage, { session });
    await settle();
    await session.openFolder();
    await settle();
    return { session, stage };
  }

  // covers: AC-40
  it("keeps an unsaved edit in its own tab after Zamknij folder and never writes it to another file", async () => {
    const { session, stage } = await inFolder();
    expect(session.tabs.map((tab) => tab.key)).toEqual(["a.typ", "b.typ"]);
    session.editor?.insertText("unsaved ");
    flushSync();
    const typed = session.editor?.getText() ?? "";

    await session.closeFolder();
    await settle();

    const release = api.releaseWorkspacePaths.mock.invocationCallOrder[1];
    const close = api.closeWorkspace.mock.invocationCallOrder[0];
    expect(release).toBeLessThan(close);
    expect(session.rootName).toBe("");
    expect(session.tree).toEqual([]);
    expect(session.tabs.map((tab) => [tab.key, tab.text])).toEqual([
      [`${ROOT}a.typ`, typed],
      [`${ROOT}b.typ`, "= B\n"],
    ]);
    for (const [target, text] of api.saveNote.mock.calls) {
      if (text === typed) expect(String(target)).toMatch(/a\.typ$/);
      expect(String(target)).not.toMatch(/b\.typ$/);
    }
    // Both tabs now show under Luźne pliki, non-renamable, with compact icon/tag menu (spec 0021 AC-13).
    expect(session.sidebarRoots.map((root) => root.id)).toEqual(["loose"]);
    const loose = session.sidebarItems.filter(
      (item) => item.sectionId === "loose",
    );
    expect(loose.map((item) => item.label)).toEqual(["a.typ", "b.typ"]);
    expect(loose.every((item) => !item.renamable)).toBe(true);
    expect(
      loose.every(
        (item) =>
          item.menu?.map((e) => ("label" in e ? e.label : "sep")).join(",") ===
          "Zmień ikonę i kolor…,Tagi…",
      ),
    ).toBe(true);
    stage.unmount();
  });

  it("offers Zamknij folder in the palette only while a folder is open", async () => {
    const { session, stage } = await inFolder();
    const ids = () => session.commands.map((item) => item.id);
    expect(ids()).toContain("close-folder");
    await session.closeFolder();
    await settle();
    expect(ids()).not.toContain("close-folder");
    stage.unmount();
  });

  // covers: AC-8
  it("lists drafts under Szkice and opens a row once, as a draft tab", async () => {
    const path = "C:/Data/drafts/Szkic 1.typ";
    api.listDrafts.mockResolvedValue([{ name: "Szkic 1.typ", path }]);
    api.openNote.mockResolvedValue({
      path,
      text: "= Szkic\n",
      fingerprint: { size: 8, modified: 1 },
      draft: true,
      template: false,
    });
    const { session, stage } = await inFolder();
    expect(session.sidebarRoots.map((root) => root.id)).toEqual([
      "folder",
      "drafts",
    ]);
    const row = session.sidebarItems.find(
      (item) => item.sectionId === "drafts",
    );
    expect(row?.renamable).toBeUndefined();
    expect(row?.metaPath).toBe(path);
    expect(row?.menu?.map((e) => ("label" in e ? e.label : "sep"))).toEqual([
      "Zmień ikonę i kolor…",
      "Tagi…",
    ]);
    await session.openSidebarRow(row?.id ?? "");
    await settle();
    expect(session.active?.kind).toBe("draft");
    expect(session.active?.key).toBe(path);
    await session.openSidebarRow(row?.id ?? "");
    await settle();
    expect(api.openNote).toHaveBeenCalledTimes(1);
    stage.unmount();
  });

  // covers: AC-13
  it("names a new folder with the first free number and renames it in place", async () => {
    const { session, stage } = await inFolder();
    api.createFolder.mockResolvedValue("Nowy folder 2");
    api.listTree.mockResolvedValue([
      folderNode("Nowy folder"),
      folderNode("Nowy folder 2"),
      noteNode("a.typ"),
      noteNode("b.typ"),
    ]);
    await session.newFolder();
    await settle();
    expect(api.createFolder).toHaveBeenCalledWith("", "Nowy folder 2");
    expect(session.sidebarRename?.id).toBe("Nowy folder 2");
    expect(session.sidebarRename?.value).toBe("Nowy folder 2");

    // A taken name keeps the input open with the message under it.
    api.renameEntry.mockRejectedValue(
      new Error("a file or folder already has that name: Nowy folder"),
    );
    session.sidebarRename?.onInput("Nowy folder");
    await session.applyRename();
    await settle();
    expect(session.sidebarRename?.id).toBe("Nowy folder 2");
    expect(session.sidebarRename?.error).toBe("Ta nazwa jest już zajęta.");
    expect(api.renameEntry).toHaveBeenCalledWith(
      "Nowy folder 2",
      "Nowy folder",
    );

    session.sidebarRename?.onCancel();
    expect(session.sidebarRename).toBeNull();
    stage.unmount();
  });

  it("renames a note by its name only and keeps .typ", async () => {
    const { session, stage } = await inFolder();
    api.renameEntry.mockResolvedValue("c.typ");
    api.openNote.mockResolvedValue(file("c.typ", "= A\n"));
    session.startRename("a.typ");
    expect(session.sidebarRename?.value).toBe("a");
    session.sidebarRename?.onInput("c");
    await session.applyRename();
    await settle();
    expect(api.renameEntry).toHaveBeenCalledWith("a.typ", "c.typ");
    expect(session.sidebarRename).toBeNull();
    stage.unmount();
  });

  // covers: AC-6, AC-13
  it("creates folders and notes from the root row in the root even when a subfolder is chosen", async () => {
    const { session, stage } = await inFolder();
    api.listTree.mockResolvedValue([
      folderNode("math"),
      noteNode("a.typ"),
      noteNode("b.typ"),
    ]);
    await session.openFolder();
    await settle();
    session.chooseFolder("math");

    const menuAction = (icon: string) => {
      const entry = session.folderMenu.find(
        (item) => "onclick" in item && item.icon === icon,
      );
      if (entry && "onclick" in entry) entry.onclick();
    };

    api.createFolder.mockResolvedValue("Nowy folder");
    const root = session.sidebarRoots.find((entry) => entry.id === "folder")!;
    root.actions?.find((action) => action.icon === "folderPlus")?.onclick();
    await settle();
    expect(api.createFolder).toHaveBeenLastCalledWith("", "Nowy folder");

    menuAction("folderPlus");
    await settle();
    expect(api.createFolder).toHaveBeenLastCalledWith("", "Nowy folder");

    // Root actions open the dialog targeting root, and cancel clears the override.
    api.listTemplates.mockResolvedValue({
      shipped: ["lecture"],
      yours: [],
      folder_ready: true,
    });
    api.createBlankNote.mockResolvedValue(file("unsaved.typ", "= \n"));
    api.createFromTemplate.mockResolvedValue(
      file("unsaved2.typ", "= Wykład\n"),
    );

    root.actions?.find((action) => action.icon === "plus")?.onclick();
    await settle();
    session.highlight = 0;
    await session.confirmNewNote();
    await settle();
    expect(api.createBlankNote).toHaveBeenLastCalledWith("");

    menuAction("plus");
    await settle();
    session.highlight = 1;
    await session.confirmNewNote();
    await settle();
    expect(api.createFromTemplate).toHaveBeenLastCalledWith(
      "",
      "shipped",
      "lecture",
    );

    // Cancelling a root-started dialog restores the chosen subfolder for plain requests.
    root.actions?.find((action) => action.icon === "plus")?.onclick();
    await settle();
    session.closeNewNote();
    await session.requestNewNote();
    await settle();
    session.highlight = 0;
    await session.confirmNewNote();
    await settle();
    expect(api.createBlankNote).toHaveBeenLastCalledWith("math");
    stage.unmount();
  });
});

describe("tabs, preview tabs, and reopening (spec 0011 M5)", () => {
  const note = (path: string, text: string) => ({
    path,
    text,
    fingerprint: { size: text.length, modified: 1 },
    draft: false,
    template: false,
  });
  const noteNode = (path: string) => ({
    name: path,
    path,
    kind: "note" as const,
    children: [],
  });
  const REOPEN = { key: "W", code: "KeyW", ctrlKey: true, shiftKey: true };

  /** A folder with notes a to d; a and b are open as normal tabs. */
  async function folder(saved: Settings = settings({ autosave: false })) {
    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();
    api.restoreSession.mockResolvedValue({
      files: [note("a.typ", "= A\n"), note("b.typ", "= B\n")],
      active: "a.typ",
    });
    api.saveNote.mockResolvedValue(null);
    api.noteChangedOnDisk.mockResolvedValue(false);
    api.renderNote.mockRejectedValue(new Error("no render in tests"));
    api.releaseWorkspacePaths.mockImplementation(
      async (keys: string[]) => keys,
    );
    api.adoptOpenPaths.mockImplementation(async (keys: string[]) => keys);
    api.openWorkspace.mockResolvedValue({ root_name: "Notes", notes: [] });
    api.listTree.mockResolvedValue(
      ["a.typ", "b.typ", "c.typ", "d.typ"].map(noteNode),
    );
    api.openNote.mockImplementation(async (path: string) =>
      note(path, `= ${path}\n`),
    );
    const session = await start(saved);
    const stage = render(NoteStage, { session });
    await settle();
    await session.openFolder();
    await settle();
    return { session, stage };
  }

  function writesTo(path: string): string[] {
    return api.saveNote.mock.calls
      .filter(([target]) => String(target).endsWith(path))
      .map(([, text]) => text as string);
  }

  // covers: AC-19
  it("replaces a clean preview tab with the next single click", async () => {
    const { session, stage } = await folder();
    await session.openSidebarRow("c.typ");
    await settle();
    expect(session.active?.key).toBe("c.typ");
    expect(session.active?.preview).toBe(true);
    expect(stage.host.querySelector(".tab.preview .lbl")?.textContent).toBe(
      "c.typ",
    );

    await session.openSidebarRow("d.typ");
    await settle();
    expect(session.tabs.map((tab) => tab.key)).toEqual([
      "a.typ",
      "b.typ",
      "d.typ",
    ]);
    expect(session.active?.key).toBe("d.typ");
    expect(session.editor?.getText()).toBe("= d.typ\n");
    // A replaced preview is not a closed tab, and nothing was written.
    expect(session.closedTabs).toEqual([]);
    expect(api.saveNote).not.toHaveBeenCalled();
    stage.unmount();
  });

  // covers: AC-19
  it.each([true, false])(
    "keeps an edited preview tab and its text when the next click opens another (autosave %s)",
    async (autosave) => {
      const { session, stage } = await folder(settings({ autosave }));
      await session.openSidebarRow("c.typ");
      await settle();
      session.editor?.insertText("typed ");
      flushSync();
      const typed = session.editor?.getText() ?? "";
      expect(typed).toContain("typed");

      await session.openSidebarRow("d.typ");
      await settle();
      expect(session.tabs.map((tab) => tab.key)).toEqual([
        "a.typ",
        "b.typ",
        "c.typ",
        "d.typ",
      ]);
      const kept = session.tabs.find((tab) => tab.key === "c.typ");
      expect(kept?.preview).toBe(false);
      expect(kept?.text).toBe(typed);
      expect(session.active?.key).toBe("d.typ");
      expect(session.active?.preview).toBe(true);
      expect(session.editor?.getText()).toBe("= d.typ\n");
      // The edit never lands in another file.
      for (const [target, text] of api.saveNote.mock.calls) {
        if (text === typed) expect(String(target)).toMatch(/c\.typ$/);
      }
      expect(writesTo("d.typ")).toEqual([]);
      stage.unmount();
    },
  );

  // covers: AC-19
  it("keeps a preview tab after a double click and with preview_tabs off", async () => {
    const { session, stage } = await folder();
    await session.openSidebarRow("c.typ");
    await session.pinSidebarRow("c.typ");
    await settle();
    expect(session.active?.preview).toBe(false);
    await session.openSidebarRow("d.typ");
    await settle();
    expect(session.tabs.map((tab) => tab.key)).toContain("c.typ");

    stop?.();
    const off = await folder(
      settings({ autosave: false, preview_tabs: false }),
    );
    await off.session.openSidebarRow("c.typ");
    await settle();
    expect(off.session.active?.preview).toBe(false);
    stage.unmount();
    off.stage.unmount();
  });

  // covers: AC-18
  it("reopens closed notes newest first with Ctrl+Shift+W, then says there is none", async () => {
    const { session, stage } = await folder();
    await session.closeTab(session.activeId);
    await settle();
    await session.closeTab(session.activeId);
    await settle();
    expect(session.tabs).toEqual([]);
    expect(session.closedTabs).toEqual(["a.typ", "b.typ"]);

    const first = chord(REOPEN);
    session.onWindowKey(first);
    await settle();
    expect(first.defaultPrevented).toBe(true);
    expect(session.active?.key).toBe("b.typ");
    session.onWindowKey(chord(REOPEN));
    await settle();
    expect(session.tabs.map((tab) => tab.key)).toEqual(["b.typ", "a.typ"]);

    session.onWindowKey(chord(REOPEN));
    await settle();
    expect(session.tabs).toHaveLength(2);
    expect(session.toasts.at(-1)?.text).toBe(
      "Brak zamkniętych kart do przywrócenia.",
    );
    stage.unmount();
  });

  // covers: AC-17
  it("closes a tab only after its pending save lands, then offers it for reopening", async () => {
    const { session, stage } = await folder();
    let finish: (value: null) => void = () => undefined;
    api.saveNote.mockReturnValue(
      new Promise<null>((resolve) => {
        finish = resolve;
      }),
    );
    session.editor?.insertText("pending ");
    flushSync();
    const typed = session.editor?.getText() ?? "";

    const closing = session.closeTab(session.activeId);
    await settle();
    expect(session.tabs.map((tab) => tab.key)).toEqual(["a.typ", "b.typ"]);
    finish(null);
    await closing;
    await settle();

    expect(session.tabs.map((tab) => tab.key)).toEqual(["b.typ"]);
    expect(writesTo("a.typ")).toEqual([typed]);
    expect(writesTo("b.typ")).toEqual([]);
    expect(session.closedTabs).toEqual(["a.typ"]);
    expect(session.editor?.getText()).toBe("= B\n");
    stage.unmount();
  });

  // covers: AC-16, AC-17
  it("keeps a tab whose save failed open with a banner and a toast that retries", async () => {
    const { session, stage } = await folder();
    api.saveNote.mockRejectedValue(new Error("disk full"));
    session.editor?.insertText("lost? ");
    flushSync();

    await session.closeTab(session.activeId);
    await settle();
    expect(session.tabs.map((tab) => tab.key)).toEqual(["a.typ", "b.typ"]);
    expect(session.active?.saveFailed).toBe(true);
    expect(stage.host.querySelector(".banner.danger")).not.toBeNull();
    const toast = session.toasts.at(-1);
    expect(toast?.text).toBe("Nie udało się zapisać: a.typ");
    expect(toast?.action?.label).toBe("Spróbuj ponownie");

    api.saveNote.mockResolvedValue(null);
    toast?.action?.run();
    await settle();
    expect(session.active?.saveFailed).toBe(false);
    expect(stage.host.querySelector(".banner.danger")).toBeNull();
    stage.unmount();
  });

  // covers: AC-17
  it("Zamknij zapisane karty leaves a tab with unsaved work open", async () => {
    const { session, stage } = await folder();
    session.editor?.insertText("unsaved ");
    flushSync();
    await session.closeTabs("saved");
    await settle();
    expect(session.tabs.map((tab) => tab.key)).toEqual(["a.typ"]);
    expect(api.saveNote).not.toHaveBeenCalled();
    stage.unmount();
  });
});

describe("the status bar (spec 0011 M7)", () => {
  const note = (path: string, text: string) => ({
    path,
    text,
    fingerprint: { size: text.length, modified: 1 },
    draft: false,
    template: false,
  });
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

  /** The folder Notes with a.typ open, the stage mounted. */
  async function bar(saved: Settings = settings({ autosave: false })) {
    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();
    api.restoreSession.mockResolvedValue({
      files: [note("a.typ", "= A\nbb\n")],
      active: "a.typ",
    });
    api.saveNote.mockResolvedValue(null);
    api.noteChangedOnDisk.mockResolvedValue(false);
    api.renderNote.mockRejectedValue(new Error("no render in tests"));
    api.releaseWorkspacePaths.mockImplementation(
      async (keys: string[]) => keys,
    );
    api.adoptOpenPaths.mockImplementation(async (keys: string[]) => keys);
    api.openWorkspace.mockResolvedValue({ root_name: "Notes", notes: [] });
    api.listTree.mockResolvedValue([
      { name: "a.typ", path: "a.typ", kind: "note", children: [] },
    ]);
    const session = await start(saved);
    const stage = render(NoteStage, { session });
    await settle();
    await session.openFolder();
    await settle();
    const root = () => stage.host.querySelector<HTMLElement>(".status");
    return { session, stage, root };
  }

  // covers: AC-29
  it("shows the save state, and a click on it saves", async () => {
    const { session, stage, root } = await bar();
    expect(root()?.dataset.save).toBe("saved");
    expect(root()?.querySelector(".save")?.textContent).toContain("Zapisano");

    session.editor?.insertText("x");
    flushSync();
    expect(root()?.dataset.save).toBe("unsaved");
    expect(root()?.querySelector(".save")?.textContent).toContain(
      "Nie zapisano",
    );
    expect(root()?.querySelector(".save-dot")).not.toBeNull();

    root()?.querySelector<HTMLButtonElement>("button.save")?.click();
    await settle();
    expect(api.saveNote).toHaveBeenCalledTimes(1);
    expect(root()?.dataset.save).toBe("saved");
    stage.unmount();
  });

  // covers: AC-29
  it("shows a failed save and a conflict in their own words", async () => {
    const { session, stage, root } = await bar();
    api.saveNote.mockRejectedValue(new Error("disk full"));
    session.editor?.insertText("x");
    flushSync();
    await session.saveActive();
    await settle();
    expect(root()?.dataset.save).toBe("failed");
    expect(root()?.querySelector(".save")?.textContent).toContain(
      "Błąd zapisu",
    );
    stage.unmount();
  });

  // covers: AC-29
  it("copies the note path on a click and says so in a toast", async () => {
    const { session, stage, root } = await bar();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    api.noteFullPath.mockResolvedValue("C:\\Studia\\Notes\\a.typ");
    const path = root()?.querySelector<HTMLButtonElement>("button.path");
    expect(path?.textContent?.trim()).toBe("a.typ");
    expect(path?.title).toBe("Kopiuj ścieżkę");
    path?.click();
    await settle();
    // The real path comes from Rust, never from the folder name.
    expect(api.noteFullPath).toHaveBeenCalledWith("a.typ");
    expect(writeText).toHaveBeenCalledWith("C:\\Studia\\Notes\\a.typ");
    expect(session.toasts.at(-1)?.text).toBe(
      "Skopiowano ścieżkę: C:\\Studia\\Notes\\a.typ",
    );
    stage.unmount();
  });

  // covers: AC-29, spec 0011 Assumption 23
  it("copies nothing when Rust cannot give the real path", async () => {
    const { session, stage, root } = await bar();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    api.noteFullPath.mockRejectedValue(new Error("not-found: a.typ"));
    root()?.querySelector<HTMLButtonElement>("button.path")?.click();
    await settle();
    expect(writeText).not.toHaveBeenCalled();
    expect(session.toasts.at(-1)?.type).toBe("err");
    stage.unmount();
  });

  // covers: AC-29, AC-38
  it("shows a translated toast instead of raw engine text when the clipboard rejects", async () => {
    const raw =
      "Failed to execute 'writeText' on 'Clipboard': Document is not focused.";
    const writeText = vi.fn().mockRejectedValue(new DOMException(raw));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const pl = await bar(settings({ locale: "pl" }));
    api.noteFullPath.mockResolvedValue("C:\\Studia\\Notes\\a.typ");
    pl.root()?.querySelector<HTMLButtonElement>("button.path")?.click();
    await settle();
    expect(pl.session.toasts.at(-1)?.type).toBe("err");
    expect(pl.session.toasts.at(-1)?.text).toBe(
      "Nie udało się skopiować ścieżki do schowka.",
    );
    expect(pl.session.toasts.at(-1)?.text).not.toContain(raw);
    pl.stage.unmount();
    stop?.();

    const en = await bar(settings({ locale: "en" }));
    api.noteFullPath.mockResolvedValue("C:\\Studia\\Notes\\a.typ");
    en.root()?.querySelector<HTMLButtonElement>("button.path")?.click();
    await settle();
    expect(en.session.toasts.at(-1)?.type).toBe("err");
    expect(en.session.toasts.at(-1)?.text).toBe(
      "Could not copy the path to the clipboard.",
    );
    expect(en.session.toasts.at(-1)?.text).not.toContain(raw);
    en.stage.unmount();
  });

  // covers: AC-29
  it("shows the caret line and column, the words, and the Typst version", async () => {
    const { session, stage, root } = await bar();
    const items = () =>
      [...(root()?.querySelectorAll(".si") ?? [])].map((el) =>
        el.textContent?.trim(),
      );
    session.editor?.setSelection(6);
    flushSync();
    await wait(400);
    flushSync();
    expect(items()).toContain("Wr 2, kol 3");
    expect(items()).toContain("2 słowa");
    expect(items()).toContain("Typst 0.15.1");

    session.editor?.insertText(" jeden dwa trzy ");
    flushSync();
    await wait(400);
    flushSync();
    expect(items()).toContain("5 słów");
    stage.unmount();
  });

  // covers: AC-29
  it("counts the errors and warnings of the render, or says there are none", async () => {
    const { session, stage, root } = await bar();
    expect(root()?.querySelector(".ok-cnt")?.textContent).toContain(
      "Bez błędów",
    );
    const item = (severity: string) => ({
      severity,
      file: "a.typ",
      start: 0,
      end: 1,
      message: "m",
      hints: [],
    });
    session.diagnostics = [item("error"), item("error"), item("warning")];
    flushSync();
    expect(root()?.querySelector(".err-cnt")?.textContent).toContain("2 błędy");
    expect(root()?.querySelector(".warn-cnt")?.textContent).toContain(
      "1 ostrzeżenie",
    );
    expect(root()?.querySelector(".ok-cnt")).toBeNull();
    stage.unmount();
  });

  // covers: AC-30
  it("is not drawn when status_bar is off and returns when it is on", async () => {
    const { session, stage, root } = await bar();
    expect(root()).not.toBeNull();
    api.setSetting.mockResolvedValue(settings({ status_bar: false }));
    await session.setSetting({ key: "status_bar", value: false });
    await settle();
    expect(api.setSetting).toHaveBeenCalledWith({
      key: "status_bar",
      value: false,
    });
    expect(session.settingsView.statusBar).toBe(false);
    expect(root()).toBeNull();
    api.setSetting.mockResolvedValue(settings({ status_bar: true }));
    await session.setSetting({ key: "status_bar", value: true });
    await settle();
    expect(root()).not.toBeNull();
    stage.unmount();
  });

  // covers: AC-29
  it("starts with the bar drawn when the setting is missing", async () => {
    const saved = settings();
    const without = { ...saved } as Partial<Settings>;
    delete without.status_bar;
    const session = await start(without as Settings);
    expect(session.statusBarOn).toBe(true);
  });

  // covers: AC-29
  it("picks the Polish and English word forms", async () => {
    const pl = await start(settings());
    const forms = [0, 1, 2, 5, 12, 22, 25].map((n) => pl.statusCopy.words(n));
    expect(forms).toEqual([
      "0 słów",
      "1 słowo",
      "2 słowa",
      "5 słów",
      "12 słów",
      "22 słowa",
      "25 słów",
    ]);
    stop?.();
    const en = await start(settings({ locale: "en" }));
    expect([0, 1, 2].map((n) => en.statusCopy.words(n))).toEqual([
      "0 words",
      "1 word",
      "2 words",
    ]);
    expect(en.statusCopy.caret(2, 3)).toBe("Ln 2, Col 3");
  });

  // covers: AC-29
  it("counts problems as 1 błąd, 2 błędy, 5 błędów, and in English", async () => {
    const pl = await start(settings());
    expect([0, 1, 2, 5, 12, 22].map((n) => pl.statusCopy.errors(n))).toEqual([
      "0 błędów",
      "1 błąd",
      "2 błędy",
      "5 błędów",
      "12 błędów",
      "22 błędy",
    ]);
    expect([1, 2, 5].map((n) => pl.statusCopy.warnings(n))).toEqual([
      "1 ostrzeżenie",
      "2 ostrzeżenia",
      "5 ostrzeżeń",
    ]);
    stop?.();
    const en = await start(settings({ locale: "en" }));
    expect([1, 2].map((n) => en.statusCopy.errors(n))).toEqual([
      "1 error",
      "2 errors",
    ]);
    expect([1, 2].map((n) => en.statusCopy.warnings(n))).toEqual([
      "1 warning",
      "2 warnings",
    ]);
  });
});

describe("the start page and the welcome page (spec 0011 M8)", () => {
  const note = (path: string, text: string) => ({
    path,
    text,
    fingerprint: { size: text.length, modified: 1 },
    draft: false,
    template: false,
  });

  /** The folder Notes with a.typ and b.typ open, no stage mounted. */
  async function home(saved: Settings = settings({ autosave: false })) {
    api.restoreSession.mockResolvedValue({
      files: [note("a.typ", "= A\n"), note("b.typ", "= B\n")],
      active: "a.typ",
    });
    api.saveNote.mockResolvedValue(null);
    api.noteChangedOnDisk.mockResolvedValue(false);
    api.renderNote.mockRejectedValue(new Error("no render in tests"));
    api.releaseWorkspacePaths.mockImplementation(
      async (keys: string[]) => keys,
    );
    api.adoptOpenPaths.mockImplementation(async (keys: string[]) => keys);
    api.closeWorkspace.mockResolvedValue(undefined);
    api.openWorkspace.mockResolvedValue({ root_name: "Notes", notes: [] });
    api.listTree.mockResolvedValue([
      { name: "a.typ", path: "a.typ", kind: "note", children: [] },
      { name: "b.typ", path: "b.typ", kind: "note", children: [] },
    ]);
    const session = await start(saved);
    await session.openFolder();
    await settle();
    return session;
  }

  // covers: AC-34
  it("covers the tabs without closing them, and Wróć do kart brings them back", async () => {
    const session = await home();
    const before = session.tabs.map((tab) => tab.id);
    const active = session.activeId;
    expect(session.startVisible).toBe(false);

    session.toggleStart();
    expect(session.startVisible).toBe(true);
    expect(session.tabs.map((tab) => tab.id)).toEqual(before);
    expect(session.activeId).toBe(active);

    session.toggleStart();
    expect(session.startVisible).toBe(false);
    expect(session.activeId).toBe(active);
  });

  // covers: AC-34
  it("runs show-start through perform, and a tab that takes focus ends it", async () => {
    const session = await home();
    expect(session.perform("show-start")).toBe(false);
    expect(session.startShown).toBe(true);
    const other = session.tabs.find((tab) => tab.id !== session.activeId);
    await session.focusTab(other?.id ?? -1);
    await settle();
    expect(session.startShown).toBe(false);
    expect(session.activeId).toBe(other?.id);
  });

  // covers: AC-34, AC-41
  it("swaps the stage for the start page, and Esc brings the tabs back", async () => {
    installBrowserGaps();
    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();
    api.restoreSession.mockResolvedValue({
      files: [note("a.typ", "= A\n")],
      active: "a.typ",
    });
    api.noteChangedOnDisk.mockResolvedValue(false);
    api.renderNote.mockRejectedValue(new Error("no render in tests"));
    api.openWorkspace.mockResolvedValue({ root_name: "Notes", notes: [] });
    api.listTree.mockResolvedValue([]);
    api.releaseWorkspacePaths.mockImplementation(
      async (keys: string[]) => keys,
    );
    api.adoptOpenPaths.mockImplementation(async (keys: string[]) => keys);
    initLocale("pl");
    const app = render(App, { startup: startupFor(settings()) });
    await settle();
    await settle();
    const host = app.host;
    expect(host.querySelector(".editor-host")).not.toBeNull();
    expect(host.querySelector(".home")).toBeNull();
    const before = openLayerCount();

    const start = host.querySelector<HTMLButtonElement>(
      ".sb-head button[aria-label='Strona startowa']",
    );
    expect(start).not.toBeNull();
    start?.click();
    await settle();
    expect(host.querySelector(".welcome")).not.toBeNull();
    expect(start?.getAttribute("aria-pressed")).toBe("true");
    expect(openLayerCount()).toBe(before + 1);

    expect(closeTopLayer()).toBe(true);
    await settle();
    expect(host.querySelector(".welcome")).toBeNull();
    expect(host.querySelector(".editor-host")).not.toBeNull();
    expect(openLayerCount()).toBe(before);
    app.unmount();
  });

  it("resizes the sidebar from the keyboard on its focusable separator", async () => {
    installBrowserGaps();
    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();
    api.restoreSession.mockResolvedValue({ files: [], active: null });
    api.renderNote.mockRejectedValue(new Error("no render in tests"));
    initLocale("pl");
    const app = render(App, { startup: startupFor(settings()) });
    await settle();
    const handle = app.host.querySelector<HTMLElement>(".sb-resize")!;
    expect(handle.getAttribute("aria-hidden")).toBeNull();
    expect(handle.tabIndex).toBe(0);
    expect(handle.getAttribute("aria-label")).toBe("Szerokość paska bocznego");
    expect(handle.getAttribute("aria-valuemin")).toBe("240");
    expect(handle.getAttribute("aria-valuemax")).toBe("440");
    expect(handle.getAttribute("aria-valuenow")).toBe("264");
    const key = (name: string) => {
      const event = new KeyboardEvent("keydown", {
        key: name,
        bubbles: true,
        cancelable: true,
      });
      handle.dispatchEvent(event);
      return event;
    };

    expect(key("ArrowRight").defaultPrevented).toBe(true);
    await settle();
    expect(handle.getAttribute("aria-valuenow")).toBe("280");
    key("End");
    await settle();
    expect(handle.getAttribute("aria-valuenow")).toBe("440");
    key("Enter");
    await settle();
    expect(handle.getAttribute("aria-valuenow")).toBe("264");
    expect(key("Tab").defaultPrevented).toBe(false);
    app.unmount();
  });

  // covers: AC-34
  it("does not close a tab by Ctrl+W while the start page covers it", async () => {
    const session = await home();
    session.showStart();
    session.perform("close-tab");
    await settle();
    expect(session.tabs).toHaveLength(2);
    session.backToTabs();
    session.perform("close-tab");
    await settle();
    expect(session.tabs).toHaveLength(1);
  });

  // covers: AC-34
  it("has no start page to show without an active tab, and shows it by itself", async () => {
    const session = await start(settings());
    expect(session.active).toBeUndefined();
    expect(session.startVisible).toBe(true);
    session.showStart();
    expect(session.startShown).toBe(false);
    session.toggleStart();
    expect(session.startShown).toBe(false);
  });

  // covers: AC-35
  it("lists up to eight recent notes of the folder and clears them on Zamknij folder", async () => {
    const names = Array.from({ length: 11 }, (_, i) => `n${i}.typ`);
    api.listRecentNotes.mockResolvedValue(names);
    const session = await home();
    await session.refreshStart();
    await settle();
    expect(session.startRecents).toHaveLength(8);
    expect(session.startRecents[0]?.name).toBe("n0.typ");
    expect(session.startRecents[0]?.path).toBe("n0.typ");

    await session.closeFolder();
    await settle();
    expect(session.startRecents).toEqual([]);
    expect(session.rootName).toBe("");
  });

  // covers: AC-35
  it("greets by the hour with no name, and heads the page with the date and folder", async () => {
    const session = await home();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 15, 9, 0));
    expect(session.startCopy.greeting).toBe("Dzień dobry. Co dziś notujemy?");
    expect(session.startCopy.eyebrow.endsWith(" · Notes")).toBe(true);
    vi.setSystemTime(new Date(2026, 5, 15, 21, 0));
    expect(session.startCopy.greeting).toBe("Dobry wieczór. Co dziś notujemy?");
  });

  // covers: AC-35
  it("makes a note from a template card, and the new tab ends the start page", async () => {
    api.listTemplates.mockResolvedValue({
      shipped: ["lecture"],
      yours: ["Moj"],
      folder_ready: true,
    });
    api.createFromTemplate.mockResolvedValue({
      path: "Wyklad.typ",
      text: "= W\n",
      fingerprint: { size: 4, modified: 1 },
      draft: false,
      template: false,
    });
    const session = await home();
    await session.refreshStart();
    const cards = session.startTemplates;
    expect(cards.map((card) => card.meta)).toEqual(["Z aplikacji", "Twoje"]);
    expect(cards[0]?.description).not.toBe("");
    expect(cards[1]?.description).toBe("");
    session.showStart();
    await session.startFromTemplate(cards[0]!.choice);
    await settle();
    expect(api.createFromTemplate).toHaveBeenCalledWith(
      "",
      "shipped",
      "lecture",
    );
    expect(session.active?.key).toBe("Wyklad.typ");
    expect(session.startShown).toBe(false);
  });

  it("describes all ten shipped templates while leaving user templates blank", async () => {
    const shipped = [
      "lecture",
      "problem-set",
      "lab",
      "definitions",
      "proof",
      "example",
      "review",
      "reading",
      "project",
      "formulas",
    ];
    api.listTemplates.mockResolvedValue({
      shipped,
      yours: ["Wlasny"],
      folder_ready: true,
    });
    const session = await home();
    await session.refreshStart();
    const cards = session.startTemplates;
    expect(cards).toHaveLength(11);
    for (const card of cards.slice(0, 10)) {
      expect(card.choice.kind).toBe("shipped");
      expect(card.description.trim()).not.toBe("");
    }
    expect(cards[10]?.choice).toMatchObject({ kind: "user", stem: "Wlasny" });
    expect(cards[10]?.description).toBe("");
  });

  // covers: AC-35
  it("gives each card Otwórz, Pokaż w drzewie, Kopiuj ścieżkę, and Usuń", async () => {
    const session = await home();
    const entries = session.startCardMenu("a.typ");
    const items = entries.filter((entry) => "label" in entry);
    expect(items.map((entry) => entry.label)).toEqual([
      "Otwórz",
      "Pokaż w drzewie",
      "Kopiuj ścieżkę",
      "Usuń",
    ]);
    const run = (label: string) =>
      items.find((entry) => entry.label === label)?.onclick();

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    api.noteFullPath.mockResolvedValue("C:\\Studia\\Notes\\a.typ");
    run("Kopiuj ścieżkę");
    await settle();
    expect(api.noteFullPath).toHaveBeenCalledWith("a.typ");
    expect(writeText).toHaveBeenCalledWith("C:\\Studia\\Notes\\a.typ");

    run("Usuń");
    expect(session.pendingDelete).toBe("a.typ");

    session.notesExpanded = false;
    run("Pokaż w drzewie");
    expect(session.notesExpanded).toBe(true);
  });

  // covers: AC-40
  it("shows the welcome page after Zamknij folder when no tab is open", async () => {
    api.restoreSession.mockResolvedValue({ files: [], active: "" });
    api.openWorkspace.mockResolvedValue({ root_name: "Notes", notes: [] });
    api.listTree.mockResolvedValue([]);
    api.closeWorkspace.mockResolvedValue(undefined);
    api.releaseWorkspacePaths.mockResolvedValue([]);
    const session = await start(settings());
    await session.openFolder();
    await settle();
    expect(session.startVisible).toBe(true);
    expect(session.rootName).toBe("Notes");
    await session.closeFolder();
    await settle();
    expect(session.startVisible).toBe(true);
    expect(session.rootName).toBe("");
  });

  // covers: AC-5
  it("keeps the brand mark on W whether or not a folder is open", async () => {
    api.restoreSession.mockResolvedValue({ files: [], active: "" });
    api.openWorkspace.mockResolvedValue({ root_name: "notes", notes: [] });
    api.listTree.mockResolvedValue([]);
    const session = await start(settings());
    expect(session.brandMark).toBe("W");
    await session.openFolder();
    await settle();
    expect(session.rootName).toBe("notes");
    expect(session.brandMark).toBe("W");
  });

  // covers: AC-36
  it("builds the welcome footer from the live shortcuts", async () => {
    const session = await start(settings());
    const parts = session.welcomeKeys;
    const keys = parts.filter((part) => "keys" in part);
    expect(keys).toHaveLength(3);
    expect(keys.every((part) => part.keys.length > 0)).toBe(true);
    expect(keys[0]?.keys).toEqual(session.shortcutFor("show-palette"));
    expect(parts.some((part) => "text" in part && part.text.length > 0)).toBe(
      true,
    );
  });
});

describe("data safety around closing, reopening, and leaving (spec 0011)", () => {
  const ROOT = "C:\\Notes\\";
  const REOPEN = { key: "W", code: "KeyW", ctrlKey: true, shiftKey: true };
  const note = (path: string, text: string, draft = false) => ({
    path,
    text,
    fingerprint: { size: text.length, modified: 1 },
    draft,
    template: false,
  });
  const noteNode = (path: string) => ({
    name: path,
    path,
    kind: "note" as const,
    children: [],
  });

  /**
   * The folder C:\Notes with a.typ and b.typ open as its tabs (keys a.typ and
   * b.typ), the real stage mounted. Release and adopt behave as Rust does:
   * a key of the folder turns absolute on release and relative on adopt.
   */
  async function inFolder(
    saved: Settings = settings({ autosave: false }),
    texts: [string, string] = ["= A\n", "= B\n"],
  ) {
    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();
    api.restoreSession.mockResolvedValue({
      files: [note(`${ROOT}a.typ`, texts[0]), note(`${ROOT}b.typ`, texts[1])],
      active: `${ROOT}a.typ`,
    });
    api.saveNote.mockResolvedValue(null);
    api.noteChangedOnDisk.mockResolvedValue(false);
    api.renderNote.mockRejectedValue(new Error("no render in tests"));
    api.releaseWorkspacePaths.mockImplementation(async (keys: string[]) =>
      keys.map((key) => (key.includes(":") ? key : `${ROOT}${key}`)),
    );
    api.adoptOpenPaths.mockImplementation(async (keys: string[]) =>
      keys.map((key) => (key.startsWith(ROOT) ? key.slice(ROOT.length) : key)),
    );
    api.openWorkspace.mockResolvedValue({ root_name: "Notes", notes: [] });
    api.listTree.mockResolvedValue(["a.typ", "b.typ", "c.typ"].map(noteNode));
    api.closeWorkspace.mockResolvedValue(undefined);
    api.openNote.mockImplementation(async (path: string) =>
      note(path, `= ${path}\n`),
    );
    const session = await start(saved);
    const stage = render(NoteStage, { session });
    await settle();
    await session.openFolder();
    await settle();
    return { session, stage };
  }

  function writes(): [string, string, boolean][] {
    return api.saveNote.mock.calls.map(([path, text, force]) => [
      String(path),
      String(text),
      Boolean(force),
    ]);
  }

  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const gone = "external-change: the file changed on disk";

  describe("reopening a closed tab (AC-18)", () => {
    it("loads the saved text from disk and never writes on the way back", async () => {
      const { session, stage } = await inFolder();
      expect(session.tabs.map((tab) => tab.key)).toEqual(["a.typ", "b.typ"]);
      session.editor?.insertText("typed ");
      flushSync();
      const typed = session.editor?.getText() ?? "";
      await session.closeTab(session.activeId);
      await settle();
      expect(writes()).toEqual([["a.typ", typed, false]]);

      api.openNote.mockImplementation(async (path: string) =>
        note(path, typed),
      );
      session.onWindowKey(chord(REOPEN));
      await settle();
      expect(api.openNote).toHaveBeenLastCalledWith("a.typ");
      expect(session.active?.key).toBe("a.typ");
      expect(session.active?.preview).toBe(false);
      expect(session.active?.dirty).toBe(false);
      expect(session.editor?.getText()).toBe(typed);
      expect(api.saveNote).toHaveBeenCalledTimes(1);
      stage.unmount();
    });

    it("drops a path that no longer opens with an error toast and keeps the rest", async () => {
      const { session, stage } = await inFolder();
      await session.closeTab(session.activeId);
      await settle();
      await session.closeTab(session.activeId);
      await settle();
      expect(session.closedTabs).toEqual(["a.typ", "b.typ"]);

      api.openNote.mockRejectedValueOnce(new Error("not-found: b.typ"));
      session.onWindowKey(chord(REOPEN));
      await settle();
      const toast = session.toasts.at(-1);
      expect(toast?.type).toBe("err");
      expect(toast?.text.startsWith("Otwarcie się nie powiódł")).toBe(true);
      expect(session.tabs).toEqual([]);
      expect(session.closedTabs).toEqual(["a.typ"]);

      session.onWindowKey(chord(REOPEN));
      await settle();
      expect(session.tabs.map((tab) => tab.key)).toEqual(["a.typ"]);
      expect(session.closedTabs).toEqual([]);
      stage.unmount();
    });

    it("does not stack a draft, and a draft with text is kept by its close", async () => {
      const path = "C:\\Data\\drafts\\d.typ";
      const range = Range.prototype as Partial<Range>;
      range.getClientRects ??= () => [] as unknown as DOMRectList;
      range.getBoundingClientRect ??= () => new DOMRect();
      api.restoreSession.mockResolvedValue({
        files: [note(path, "= Wykład 3\nTreść", true)],
        active: path,
      });
      api.saveNote.mockResolvedValue(null);
      api.noteChangedOnDisk.mockResolvedValue(false);
      api.renderNote.mockRejectedValue(new Error("no render in tests"));
      const session = await start(settings());
      const stage = render(NoteStage, { session });
      await settle();
      expect(session.active?.kind).toBe("draft");
      await session.closeTab(session.activeId);
      await settle();
      expect(session.tabs).toEqual([]);
      expect(session.closedTabs).toEqual([]);
      expect(api.saveNote).not.toHaveBeenCalled();
      session.onWindowKey(chord(REOPEN));
      await settle();
      expect(session.tabs).toEqual([]);
      stage.unmount();
    });

    it("focuses a note that is open again instead of opening a second tab", async () => {
      const { session, stage } = await inFolder();
      await session.closeTab(session.activeId);
      await settle();
      await session.openNote("a.typ");
      await settle();
      expect(session.tabs.map((tab) => tab.key)).toEqual(["b.typ", "a.typ"]);
      await session.focusTab(session.tabs[0]!.id);
      await settle();

      session.onWindowKey(chord(REOPEN));
      await settle();
      expect(session.tabs.map((tab) => tab.key)).toEqual(["b.typ", "a.typ"]);
      expect(session.active?.key).toBe("a.typ");
      expect(session.closedTabs).toEqual([]);
      stage.unmount();
    });

    // A relative key means nothing once the folder is closed: Rust refuses it
    // (spec 0011 AC-40), so the reopen can only fail with an error toast.
    it("does not offer a folder note for reopening after Zamknij folder", async () => {
      const { session, stage } = await inFolder();
      await session.closeTab(session.activeId);
      await settle();
      expect(session.closedTabs).toEqual(["a.typ"]);
      await session.closeFolder();
      await settle();
      expect(session.rootName).toBe("");
      api.openNote.mockClear();

      session.onWindowKey(chord(REOPEN));
      await settle();
      const asked = api.openNote.mock.calls.map(([path]) => String(path));
      expect(asked.filter((path) => !isAbsoluteKey(path))).toEqual([]);
      stage.unmount();
    });

    // The stack holds names relative to the folder that was open. Another
    // folder would answer to the same name with a different file.
    it("forgets the closed tabs of the old folder when another folder opens", async () => {
      const { session, stage } = await inFolder();
      await session.closeTab(session.activeId);
      await settle();
      expect(session.closedTabs).toEqual(["a.typ"]);

      api.openWorkspace.mockResolvedValue({ root_name: "Other", notes: [] });
      await session.openFolder();
      await settle();
      expect(session.rootName).toBe("Other");
      expect(session.closedTabs).toEqual([]);
      api.openNote.mockClear();
      session.onWindowKey(chord(REOPEN));
      await settle();
      expect(api.openNote).not.toHaveBeenCalled();
      stage.unmount();
    });

    it("keeps a closed loose file on the stack across a folder change", async () => {
      const { session, stage } = await inFolder();
      await session.closeFolder();
      await settle();
      // The tabs are loose now; closing one stacks its absolute key.
      await session.closeTab(session.activeId);
      await settle();
      expect(session.closedTabs).toEqual([`${ROOT}a.typ`]);
      api.openWorkspace.mockResolvedValue({ root_name: "Other", notes: [] });
      await session.openFolder();
      await settle();
      expect(session.closedTabs).toEqual([`${ROOT}a.typ`]);
      stage.unmount();
    });
  });

  describe("Zamknij folder and the leave rules (AC-40)", () => {
    it("is a no-op with no folder open", async () => {
      const session = await start(settings());
      await session.closeFolder();
      await settle();
      expect(api.closeWorkspace).not.toHaveBeenCalled();
      expect(api.releaseWorkspacePaths).not.toHaveBeenCalled();
    });

    it("stops on a conflict in the active note and writes nothing", async () => {
      const { session, stage } = await inFolder();
      session.editor?.insertText("mine ");
      flushSync();
      api.saveNote.mockRejectedValue(new Error(gone));
      await session.saveActive();
      await settle();
      expect(session.active?.conflict).toBe(true);
      const before = api.saveNote.mock.calls.length;
      const releases = api.releaseWorkspacePaths.mock.calls.length;

      await session.closeFolder();
      await settle();
      expect(session.rootName).toBe("Notes");
      expect(api.closeWorkspace).not.toHaveBeenCalled();
      expect(api.releaseWorkspacePaths).toHaveBeenCalledTimes(releases);
      expect(api.saveNote.mock.calls.length).toBe(before);
      expect(session.tabs.map((tab) => tab.key)).toEqual(["a.typ", "b.typ"]);
      stage.unmount();
    });

    it("stops on a conflict in another note and brings that note forward", async () => {
      const { session, stage } = await inFolder();
      const b = session.tabs.find((tab) => tab.key === "b.typ")!;
      await session.focusTab(b.id);
      await settle();
      session.editor?.insertText("mine ");
      flushSync();
      api.saveNote.mockRejectedValue(new Error(gone));
      await session.saveActive();
      await settle();
      expect(session.tabs.find((tab) => tab.id === b.id)?.conflict).toBe(true);
      const a = session.tabs.find((tab) => tab.key === "a.typ")!;
      await session.focusTab(a.id);
      await settle();
      expect(session.activeId).toBe(a.id);

      await session.closeFolder();
      await settle();
      expect(session.rootName).toBe("Notes");
      expect(api.closeWorkspace).not.toHaveBeenCalled();
      expect(session.activeId).toBe(b.id);
      expect(session.tabs.find((tab) => tab.id === b.id)?.conflict).toBe(true);
      stage.unmount();
    });

    it("stops on a failed save, and goes through once the save works", async () => {
      const { session, stage } = await inFolder();
      session.editor?.insertText("keep me ");
      flushSync();
      const typed = session.editor?.getText() ?? "";
      api.saveNote.mockRejectedValue(new Error("disk full"));

      await session.closeFolder();
      await settle();
      expect(session.rootName).toBe("Notes");
      expect(api.closeWorkspace).not.toHaveBeenCalled();
      expect(session.active?.saveFailed).toBe(true);
      expect(session.active?.text).toBe(typed);

      api.saveNote.mockResolvedValue(null);
      await session.closeFolder();
      await settle();
      expect(session.rootName).toBe("");
      expect(api.closeWorkspace).toHaveBeenCalledTimes(1);
      const last = writes().at(-1);
      expect(last).toEqual(["a.typ", typed, false]);
      expect(session.tabs.map((tab) => [tab.key, tab.dirty])).toEqual([
        [`${ROOT}a.typ`, false],
        [`${ROOT}b.typ`, false],
      ]);
      stage.unmount();
    });

    it("writes an edit of a background tab once, when you leave it, and not again", async () => {
      const { session, stage } = await inFolder();
      const b = session.tabs.find((tab) => tab.key === "b.typ")!;
      await session.focusTab(b.id);
      await settle();
      session.editor?.insertText("later ");
      flushSync();
      const typed = session.editor?.getText() ?? "";
      const a = session.tabs.find((tab) => tab.key === "a.typ")!;
      await session.focusTab(a.id);
      await settle();
      // Leaving b saved it. Zamknij folder must not write it a second time.
      expect(writes()).toEqual([["b.typ", typed, false]]);

      await session.closeFolder();
      await settle();
      expect(writes()).toEqual([["b.typ", typed, false]]);
      expect(session.rootName).toBe("");
      expect(session.tabs.map((tab) => tab.dirty)).toEqual([false, false]);
      stage.unmount();
    });

    it("keeps the folder shown when Rust refuses to close it", async () => {
      const { session, stage } = await inFolder();
      api.closeWorkspace.mockRejectedValue(new Error("lock poisoned"));
      await session.closeFolder();
      await settle();
      expect(session.rootName).toBe("Notes");
      expect(session.toasts.at(-1)?.type).toBe("err");
      expect(session.tabs).toHaveLength(2);
      // The folder is still open, so its tabs take their relative keys back.
      expect(session.tabs.map((tab) => tab.key)).toEqual(["a.typ", "b.typ"]);
      stage.unmount();
    });

    it("keeps the absolute keys when Rust refuses both the close and the way back", async () => {
      const { session, stage } = await inFolder();
      api.closeWorkspace.mockRejectedValue(new Error("lock poisoned"));
      api.adoptOpenPaths.mockRejectedValue(new Error("lock poisoned"));
      await session.closeFolder();
      await settle();
      expect(session.rootName).toBe("Notes");
      expect(session.toasts.at(-1)?.type).toBe("err");
      // Still paths the gate allows, so the notes stay reachable.
      expect(session.tabs.map((tab) => tab.key)).toEqual([
        `${ROOT}a.typ`,
        `${ROOT}b.typ`,
      ]);
      stage.unmount();
    });

    it("does not show the loose file notice on the tabs the folder released", async () => {
      const { session, stage } = await inFolder();
      expect(session.looseNotice).toBe(false);
      await session.closeFolder();
      await settle();
      expect(session.active?.key).toBe(`${ROOT}a.typ`);
      expect(session.looseNotice).toBe(false);
      const b = session.tabs.find((tab) => tab.key === `${ROOT}b.typ`)!;
      await session.focusTab(b.id);
      await settle();
      expect(session.looseNotice).toBe(false);
      stage.unmount();
    });

    it("gives the editor the absolute note path right after the folder closes", async () => {
      const { session, stage } = await inFolder();
      // What the editor's image and path completion read the note path from.
      const shared = (
        session as unknown as { editorShared: { notePath: string } }
      ).editorShared;
      expect(shared.notePath).toBe("a.typ");
      await session.closeFolder();
      await settle();
      expect(shared.notePath).toBe(`${ROOT}a.typ`);
      stage.unmount();
    });

    it("writes to the absolute key after the folder is closed", async () => {
      const { session, stage } = await inFolder();
      await session.closeFolder();
      await settle();
      expect(session.active?.key).toBe(`${ROOT}a.typ`);
      session.editor?.insertText("after ");
      flushSync();
      const typed = session.editor?.getText() ?? "";
      api.saveNote.mockClear();
      await session.saveActive();
      await settle();
      expect(writes()).toEqual([[`${ROOT}a.typ`, typed, false]]);
      stage.unmount();
    });

    it.each([true, false])(
      "never writes a CRLF note that did not change through close folder, tab close, and reopen (autosave %s)",
      async (autosave) => {
        const crlf: [string, string] = [
          "= A\r\nline\r\nlast\r\n",
          "= B\r\nother\r\n",
        ];
        const { session, stage } = await inFolder(settings({ autosave }), crlf);
        await session.closeFolder();
        await settle();
        await session.closeTab(session.activeId);
        await settle();
        await session.closeTab(session.activeId);
        await settle();
        expect(session.tabs).toEqual([]);
        expect(api.saveNote).not.toHaveBeenCalled();
        stage.unmount();
      },
    );

    it("keeps the second line break of a CRLF note when the first edit is saved", async () => {
      const crlf: [string, string] = ["= A\r\nline\r\n", "= B\r\n"];
      const { session, stage } = await inFolder(settings(), crlf);
      expect(session.editor?.getText()).toBe("= A\nline\n");
      session.editor?.insertText("x");
      flushSync();
      await session.saveActive();
      await settle();
      const [, text] = writes().at(-1)!;
      // The page hands Rust the editor text; Rust puts the CRLF back.
      expect(text.includes("\r")).toBe(false);
      expect(text).toContain("x");
      stage.unmount();
    });
  });

  describe("the status bar save state (AC-29)", () => {
    const root = (stage: { host: HTMLElement }) =>
      stage.host.querySelector<HTMLElement>(".status");

    it("retries from the failed state with a click", async () => {
      const { session, stage } = await inFolder();
      api.saveNote.mockRejectedValue(new Error("disk full"));
      session.editor?.insertText("x");
      flushSync();
      await session.saveActive();
      await settle();
      expect(root(stage)?.dataset.save).toBe("failed");

      api.saveNote.mockResolvedValue(null);
      root(stage)?.querySelector<HTMLButtonElement>("button.save")?.click();
      await settle();
      expect(root(stage)?.dataset.save).toBe("saved");
      stage.unmount();
    });

    it("never overwrites the disk from the conflict state", async () => {
      const { session, stage } = await inFolder();
      api.saveNote.mockRejectedValue(new Error(gone));
      session.editor?.insertText("x");
      flushSync();
      await session.saveActive();
      await settle();
      expect(root(stage)?.dataset.save).toBe("conflict");
      expect(root(stage)?.querySelector(".save")?.textContent).toContain(
        "Konflikt z dyskiem",
      );
      root(stage)?.querySelector<HTMLButtonElement>("button.save")?.click();
      await settle();
      expect(root(stage)?.dataset.save).toBe("conflict");
      expect(writes().length).toBeGreaterThan(0);
      expect(writes().every(([, , force]) => force === false)).toBe(true);
      stage.unmount();
    });

    // A note that has not changed is never written (AGENTS.md, invariants).
    it("does not write a note that did not change when Zapisano is clicked", async () => {
      const { session, stage } = await inFolder();
      expect(root(stage)?.dataset.save).toBe("saved");
      root(stage)?.querySelector<HTMLButtonElement>("button.save")?.click();
      await settle();
      expect(api.saveNote).not.toHaveBeenCalled();

      // After a real edit is saved, the note is clean again: a second
      // click writes nothing more.
      session.editor?.insertText("x");
      flushSync();
      root(stage)?.querySelector<HTMLButtonElement>("button.save")?.click();
      await settle();
      expect(api.saveNote).toHaveBeenCalledTimes(1);
      expect(root(stage)?.dataset.save).toBe("saved");
      root(stage)?.querySelector<HTMLButtonElement>("button.save")?.click();
      await settle();
      expect(api.saveNote).toHaveBeenCalledTimes(1);
      stage.unmount();
    });

    it("counts the caret on editor text, so a CRLF note shows one line per break", async () => {
      const crlf: [string, string] = ["= A\r\nbb\r\n", "= B\r\n"];
      const { session, stage } = await inFolder(settings(), crlf);
      const caret = () =>
        [...(root(stage)?.querySelectorAll(".si") ?? [])]
          .map((el) => el.textContent?.trim())
          .find((text) => text?.startsWith("Wr "));
      session.editor?.setSelection(3);
      flushSync();
      await wait(400);
      flushSync();
      expect(caret()).toBe("Wr 1, kol 4");
      session.editor?.setSelection(7);
      flushSync();
      await wait(400);
      flushSync();
      expect(caret()).toBe("Wr 3, kol 1");
      stage.unmount();
    });

    it("picks the Polish form at every boundary of the word count", async () => {
      const pl = await start(settings());
      const shown = [1, 2, 4, 5, 21, 22, 24, 25, 101, 102, 112, 114, 122].map(
        (n) => pl.statusCopy.words(n),
      );
      expect(shown).toEqual([
        "1 słowo",
        "2 słowa",
        "4 słowa",
        "5 słów",
        "21 słów",
        "22 słowa",
        "24 słowa",
        "25 słów",
        "101 słów",
        "102 słowa",
        "112 słów",
        "114 słów",
        "122 słowa",
      ]);
    });
  });
});

describe("problems panel and Ctrl+J (spec 0012 M4)", () => {
  const CTRL_J = { key: "j", code: "KeyJ", ctrlKey: true };

  // covers: spec 0012 AC-19
  it("toggles problems on Ctrl+J and blocks WebView2 Downloads across startVisible and overlays", async () => {
    const session = await start();
    // No tab open -> startVisible is true: preventDefault fires without toggling.
    const onStart = chord(CTRL_J);
    session.onWindowKey(onStart);
    expect(onStart.defaultPrevented).toBe(true);
    expect(session.problemsOpen).toBe(false);

    // Open a note so startVisible becomes false.
    api.openNote.mockResolvedValue({
      path: "a.typ",
      text: "= A\n",
      fingerprint: { size: 4, modified: 1 },
      draft: false,
      template: false,
    });
    api.renderNote.mockResolvedValue({
      revision: 1,
      pages: [],
      diagnostics: [],
    });
    await session.openNote("a.typ");
    await settle();
    expect(session.startVisible).toBe(false);

    const open = chord(CTRL_J);
    session.onWindowKey(open);
    expect(open.defaultPrevented).toBe(true);
    expect(session.problemsOpen).toBe(true);

    // Settings open: preventDefault fires without toggling.
    session.openSettings();
    const inSettings = chord(CTRL_J);
    session.onWindowKey(inSettings);
    expect(inSettings.defaultPrevented).toBe(true);
    expect(session.problemsOpen).toBe(true);

    // While recordingKeys is true, the recorder owns Ctrl+J.
    session.recordingKeys = true;
    const recording = chord(CTRL_J);
    session.onWindowKey(recording);
    expect(recording.defaultPrevented).toBe(false);
    session.recordingKeys = false;
    session.closeSettings();

    // Palette open: preventDefault fires without toggling.
    session.openPalette("commands");
    const inPalette = chord(CTRL_J);
    session.onWindowKey(inPalette);
    expect(inPalette.defaultPrevented).toBe(true);
    expect(session.problemsOpen).toBe(true);
    session.closePalette();

    // Back in normal editor: toggles closed.
    const close = chord(CTRL_J);
    session.onWindowKey(close);
    expect(close.defaultPrevented).toBe(true);
    expect(session.problemsOpen).toBe(false);
  });

  // covers: spec 0012 AC-20, AC-23
  it("stores tabDiagnostics on first-compile failure and aggregates counts across tabs", async () => {
    const errA = {
      severity: "error",
      file: "a.typ",
      start: 4,
      end: 8,
      message: "bad a",
      hints: [],
    };
    const warnB = {
      severity: "warning",
      file: "b.typ",
      start: 0,
      end: 2,
      message: "warn b",
      hints: [],
    };
    api.openNote.mockImplementation(async (path: string) => ({
      path,
      text: path === "a.typ" ? "= A\n#bad\n" : "= B\n#warn\n",
      fingerprint: { size: 10, modified: 1 },
      draft: false,
      template: false,
    }));
    api.renderNote.mockImplementation(
      async (path: string, _source: string, revision: number) => ({
        revision,
        pages: [],
        diagnostics: path === "a.typ" ? [errA] : [warnB],
      }),
    );

    const session = await start();
    await session.openNote("a.typ");
    await settle();
    const tabA = session.tabs[0]!.id;
    expect(session.tabDiagnostics[tabA]).toEqual({
      diagnostics: [errA],
      sentSource: "= A\n#bad\n",
    });
    expect(session.diagnosticCounts).toEqual({ errors: 1, warnings: 0 });

    await session.openNote("b.typ");
    await settle();
    const tabB = session.tabs[1]!.id;
    expect(session.tabDiagnostics[tabB]).toEqual({
      diagnostics: [warnB],
      sentSource: "= B\n#warn\n",
    });
    expect(session.diagnosticCounts).toEqual({ errors: 1, warnings: 1 });

    await session.closeTab(tabA);
    await settle();
    expect(session.tabDiagnostics[tabA]).toBeUndefined();
    expect(session.diagnosticCounts).toEqual({ errors: 0, warnings: 1 });
  });

  // covers: spec 0012 AC-24
  it("jumps across tabs, switches from page to split, opens workspace includes, and toasts unreachable includes", async () => {
    api.releaseWorkspacePaths.mockImplementation(
      async (keys: string[]) => keys,
    );
    api.adoptOpenPaths.mockImplementation(async (keys: string[]) => keys);
    api.openWorkspace.mockResolvedValue({ root_name: "Notes", notes: [] });
    api.listTree.mockResolvedValue([
      { name: "a.typ", path: "a.typ", kind: "note", children: [] },
      { name: "inc.typ", path: "inc.typ", kind: "note", children: [] },
    ]);
    api.openNote.mockImplementation(async (path: string) => {
      if (path === "missing.typ") throw new Error("not found");
      return {
        path,
        text: path === "a.typ" ? "= A\n#foo\n" : "= Inc\n#bar\n",
        fingerprint: { size: 10, modified: 1 },
        draft: false,
        template: false,
      };
    });
    api.renderNote.mockImplementation(
      async (_path: string, _source: string, revision: number) => ({
        revision,
        pages: [],
        diagnostics: [],
      }),
    );

    const session = await start();
    await session.openFolder();
    await session.openNote("a.typ");
    await settle();
    const tabA = session.activeId;

    // Switch to page (rendered) view, then jump to a main-file diagnostic -> switches to split.
    session.setView("rendered");
    await session.jumpToTabDiagnostic(tabA, {
      severity: "error",
      file: "a.typ",
      start: 4,
      end: 8,
      message: "unknown",
      hints: [],
    });
    expect(session.viewMode).toBe("split");

    // Workspace-reachable included file opens and switches to split.
    session.setView("rendered");
    await session.jumpToTabDiagnostic(tabA, {
      severity: "error",
      file: "inc.typ",
      start: 6,
      end: 10,
      message: "bad inc",
      hints: [],
    });
    expect(session.viewMode).toBe("split");
    expect(session.active?.key).toBe("inc.typ");

    // Unreachable included file shows an info toast naming the file.
    await session.jumpToTabDiagnostic(tabA, {
      severity: "error",
      file: "missing.typ",
      start: 0,
      end: 1,
      message: "bad pkg",
      hints: [],
    });
    expect(session.toasts.at(-1)?.type).toBe("info");
    expect(session.toasts.at(-1)?.text).toContain("missing.typ");
  });

  // covers: spec 0012 AC-19, AC-20
  it("blocks WebView2 Downloads with preventDefault on Ctrl+J across shortcuts, newNote, pendingDelete, open dialogs/menus, and still toggles when status_bar is off", async () => {
    api.openNote.mockResolvedValue({
      path: "a.typ",
      text: "= A\n",
      fingerprint: { size: 4, modified: 1 },
      draft: false,
      template: false,
    });
    api.renderNote.mockResolvedValue({
      revision: 1,
      pages: [],
      diagnostics: [],
    });
    const session = await start(settings({ status_bar: false }));
    await session.openNote("a.typ");
    await settle();

    // Listed in command palette and shortcut sheet with default Ctrl+J.
    expect(session.commands.some((cmd) => cmd.id === "toggle-problems")).toBe(
      true,
    );
    expect(
      session.shortcutEntries.some((entry) => entry.id === "toggle-problems"),
    ).toBe(true);
    expect(session.shortcutFor("toggle-problems")).toEqual(["Ctrl", "J"]);

    // Works even when status_bar is off.
    const open = chord(CTRL_J);
    session.onWindowKey(open);
    expect(open.defaultPrevented).toBe(true);
    expect(session.problemsOpen).toBe(true);

    // shortcutsOpen blocks toggle but calls preventDefault.
    session.shortcutsOpen = true;
    const onShortcuts = chord(CTRL_J);
    session.onWindowKey(onShortcuts);
    expect(onShortcuts.defaultPrevented).toBe(true);
    expect(session.problemsOpen).toBe(true);
    session.shortcutsOpen = false;

    // newNoteOpen blocks toggle but calls preventDefault.
    session.newNoteOpen = true;
    const onNewNote = chord(CTRL_J);
    session.onWindowKey(onNewNote);
    expect(onNewNote.defaultPrevented).toBe(true);
    expect(session.problemsOpen).toBe(true);
    session.newNoteOpen = false;

    // pendingDelete blocks toggle but calls preventDefault.
    session.pendingDelete = "a.typ";
    const onDelete = chord(CTRL_J);
    session.onWindowKey(onDelete);
    expect(onDelete.defaultPrevented).toBe(true);
    expect(session.problemsOpen).toBe(true);
    session.pendingDelete = "";

    // Open DOM dialog, menu, or popover blocks toggle while still calling preventDefault.
    for (const makeOverlay of [
      () => {
        const d = document.createElement("dialog");
        d.setAttribute("open", "");
        return d;
      },
      () => {
        const menu = document.createElement("div");
        menu.setAttribute("role", "menu");
        return menu;
      },
      () => {
        const pop = document.createElement("div");
        pop.className = "pop";
        return pop;
      },
    ]) {
      const el = makeOverlay();
      document.body.append(el);
      const ev = chord(CTRL_J);
      session.onWindowKey(ev);
      expect(ev.defaultPrevented).toBe(true);
      expect(session.problemsOpen).toBe(true);
      el.remove();
    }

    // Rebinding or clearing toggle-problems updates shortcutFor and stops Ctrl+J toggling.
    api.setKeys.mockResolvedValue(
      settings({ keys: { "toggle-problems": "" } }),
    );
    await session.setKeys({ "toggle-problems": "" });
    expect(session.shortcutFor("toggle-problems")).toEqual([]);
    const cleared = chord(CTRL_J);
    session.onWindowKey(cleared);
    expect(cleared.defaultPrevented).toBe(false);
    expect(session.problemsOpen).toBe(true);
  });

  // covers: spec 0012 AC-6, AC-23
  it("keeps last good SVG pages when a later compile fails while updating tabDiagnostics", async () => {
    const createUrl = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:ok");
    const revokeUrl = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    const OriginalImage = globalThis.Image;
    function ImmediateImage(this: {
      onload: (() => void) | null;
      onerror: (() => void) | null;
      decode: () => Promise<void>;
    }) {
      this.onload = null;
      this.onerror = null;
      this.decode = () => Promise.resolve();
      Object.defineProperty(this, "src", {
        set: () => {
          queueMicrotask(() => this.onload?.());
        },
      });
    }
    globalThis.Image = ImmediateImage as unknown as typeof Image;
    try {
      api.openNote.mockResolvedValue({
        path: "a.typ",
        text: "= Good\n",
        fingerprint: { size: 7, modified: 1 },
        draft: false,
        template: false,
      });
      api.renderNote.mockResolvedValueOnce({
        revision: 1,
        pages: ["<svg>ok</svg>"],
        diagnostics: [],
      });
      const session = await start();
      await session.openNote("a.typ");
      await settle();
      expect(session.pageUrls).toEqual(["blob:ok"]);

      const err = {
        severity: "error",
        file: "a.typ",
        start: 0,
        end: 4,
        message: "syntax error",
        hints: [],
      };
      api.renderNote.mockResolvedValueOnce({
        revision: 2,
        pages: [],
        diagnostics: [err],
      });
      const tabId = session.activeId;
      await (session as unknown as { runRender(): Promise<void> }).runRender();
      await settle();

      // Last good SVG page remains visible; tabDiagnostics records the new error.
      expect(session.pageUrls).toEqual(["blob:ok"]);
      expect(session.tabDiagnostics[tabId]).toEqual({
        diagnostics: [err],
        sentSource: "= Good\n",
      });
    } finally {
      globalThis.Image = OriginalImage;
      createUrl.mockRestore();
      revokeUrl.mockRestore();
    }
  });

  // covers: spec 0012 AC-17, AC-23, AC-24
  it("applies exact pendingJump anchor..head ranges for editSelectionInSource, main/template/draft diagnostics, and CRLF workspace includes", async () => {
    installBrowserGaps();
    const originalClientRects = Range.prototype.getClientRects;
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () =>
        ({
          length: 0,
          item: () => null,
          [Symbol.iterator]: function* () {},
        }) as DOMRectList;
    }
    api.releaseWorkspacePaths.mockImplementation(
      async (keys: string[]) => keys,
    );
    api.adoptOpenPaths.mockImplementation(async (keys: string[]) => keys);
    api.openWorkspace.mockResolvedValue({ root_name: "Notes", notes: [] });
    api.listTree.mockResolvedValue([
      { name: "a.typ", path: "a.typ", kind: "note", children: [] },
      { name: "inc.typ", path: "inc.typ", kind: "note", children: [] },
    ]);
    api.openNote.mockImplementation(async (path: string) => {
      if (path === "inc.typ") {
        return {
          path: "inc.typ",
          text: "= Nagłówek\r\n#bad_inc\r\n",
          fingerprint: { size: 22, modified: 1 },
          draft: false,
          template: false,
        };
      }
      return {
        path,
        text: "= Zażółć\n#foo_bar\n",
        fingerprint: { size: 18, modified: 1 },
        draft: false,
        template: false,
      };
    });
    api.renderNote.mockImplementation(
      async (_path: string, _source: string, revision: number) => ({
        revision,
        pages: [],
        diagnostics: [],
      }),
    );

    const session = await start();
    await session.openFolder();
    await session.openNote("a.typ");
    await settle();
    const stage = render(NoteStage, { session });
    try {
      await settle();
      const tabA = session.activeId;

      // editSelectionInSource: preserves reversed { anchor, head } from rendered -> split.
      session.setView("rendered");
      await settle();
      session.selectionToolbar = {
        anchor: 8,
        head: 2,
        from: 2,
        to: 8,
        rect: { top: 100, bottom: 120, left: 100, right: 160 },
      };
      await session.editSelectionInSource();
      await settle();
      expect(session.viewMode).toBe("split");
      expect(session.selectionToolbar).toBeNull();
      expect(session.editor?.getPlace()).toMatchObject({ anchor: 8, head: 2 });

      // Main-file diagnostic with multi-byte Polish UTF-8 offset selects exact range.
      session.setView("rendered");
      await settle();
      const utf8Start = new TextEncoder().encode("= Zażółć\n").length;
      const utf8End = utf8Start + "#foo_bar".length;
      await session.jumpToTabDiagnostic(tabA, {
        severity: "error",
        file: "a.typ",
        start: utf8Start,
        end: utf8End,
        message: "unknown variable",
        hints: [],
      });
      await settle();
      expect(session.viewMode).toBe("split");
      expect(session.editor?.getPlace()).toMatchObject({
        anchor: "= Zażółć\n".length,
        head: "= Zażółć\n#foo_bar".length,
      });

      // Workspace-reachable CRLF included file opens and normalizes byte offsets to LF editor text.
      session.setView("rendered");
      await settle();
      const incStart = new TextEncoder().encode("= Nagłówek\r\n").length;
      const incEnd = incStart + "#bad_inc".length;
      await session.jumpToTabDiagnostic(tabA, {
        severity: "error",
        file: "inc.typ",
        start: incStart,
        end: incEnd,
        message: "bad include",
        hints: [],
      });
      await settle();
      expect(session.viewMode).toBe("split");
      expect(session.active?.key).toBe("inc.typ");
      expect(session.editor?.getPlace()).toMatchObject({
        anchor: "= Nagłówek\n".length,
        head: "= Nagłówek\n#bad_inc".length,
      });

      // Clicking the same already-open CRLF included file switches tabs without re-calling openNote and maps CRLF byte offsets.
      await session.focusTab(tabA);
      await settle();
      api.openNote.mockClear();
      await session.jumpToTabDiagnostic(tabA, {
        severity: "error",
        file: "inc.typ",
        start: incStart,
        end: incEnd,
        message: "bad include",
        hints: [],
      });
      await settle();
      expect(api.openNote).not.toHaveBeenCalled();
      expect(session.active?.key).toBe("inc.typ");
      expect(session.editor?.getPlace()).toMatchObject({
        anchor: "= Nagłówek\n".length,
        head: "= Nagłówek\n#bad_inc".length,
      });

      // Draft tab with included file shows pb_included_file info toast (never tries workspace include).
      api.openNote.mockResolvedValueOnce({
        path: "C:\\Data\\drafts\\szkic.typ",
        text: "= Szkic\n#err\n",
        fingerprint: { size: 13, modified: 1 },
        draft: true,
        template: false,
      });
      await session.openNote("C:\\Data\\drafts\\szkic.typ");
      await settle();
      const draftId = session.activeId;
      // Main draft file matches via diagnosticApplies (relative filename vs absolute draft key).
      session.setView("rendered");
      await settle();
      await session.jumpToTabDiagnostic(draftId, {
        severity: "error",
        file: "szkic.typ",
        start: 8,
        end: 12,
        message: "draft err",
        hints: [],
      });
      await settle();
      expect(session.viewMode).toBe("split");
      expect(session.editor?.getPlace()).toMatchObject({ anchor: 8, head: 12 });

      // Included file from a draft tab triggers pb_included_file toast.
      await session.jumpToTabDiagnostic(draftId, {
        severity: "error",
        file: "inc.typ",
        start: 0,
        end: 2,
        message: "external",
        hints: [],
      });
      expect(session.toasts.at(-1)?.type).toBe("info");
      expect(session.toasts.at(-1)?.text).toContain("inc.typ");
    } finally {
      stage.unmount();
      Range.prototype.getClientRects = originalClientRects;
    }
  });

  // covers: spec 0012 AC-8, AC-9, AC-11, AC-12
  it("keeps split and page zoom/fit states independent while sharing outside and round toggles", async () => {
    const session = await start();
    expect(session.pageView.split).toEqual({ fit: "width", zoom: 1 });
    expect(session.pageView.page).toEqual({ fit: null, zoom: 1 });

    // In split view, toggle fit width off -> keeps clamped current zoom.
    session.setView("split");
    session.setPageFit("width", 0.12);
    expect(session.pageView.split).toEqual({ fit: null, zoom: 0.25 });

    // Switch to rendered (page) view -> independent state untouched.
    session.setView("rendered");
    expect(session.activePageView).toEqual({ fit: null, zoom: 1 });
    session.setPageFit("page", 1);
    expect(session.pageView.page.fit).toBe("page");
    expect(session.pageView.split.fit).toBeNull();

    // Outside & round toggles are shared across views.
    session.togglePageOutside();
    session.togglePageRound();
    expect(session.pageView.outside).toBe("page");
    expect(session.pageView.round).toBe(false);
    session.setView("split");
    expect(session.pageView.outside).toBe("page");
    expect(session.pageView.round).toBe(false);
  });
});

describe("the symbol dialog (spec 0013, milestone 2)", () => {
  const CTRL_ALT_M = { key: "m", code: "KeyM", ctrlKey: true, altKey: true };
  const ALPHA = {
    name: "alpha",
    glyph: "α",
    category: "greek" as const,
    pl: [],
    en: [],
    latex: "alpha",
  };
  const ARROW = {
    name: "arrow.r",
    glyph: "→",
    category: "arr" as const,
    pl: [],
    en: [],
    latex: "rightarrow",
  };

  /** A stand-in editor: every method is a spy. */
  function fakeEditor() {
    const spies: Record<string | symbol, ReturnType<typeof vi.fn>> = {};
    return new Proxy(spies, {
      get: (target, prop) => (target[prop] ??= vi.fn()),
    }) as unknown as NonNullable<Session["editor"]> &
      Record<string, ReturnType<typeof vi.fn>>;
  }

  async function withNote() {
    api.openNote.mockResolvedValue({
      path: "a.typ",
      text: "= A\n",
      fingerprint: { size: 4, modified: 1 },
      draft: false,
      template: false,
    });
    api.renderNote.mockResolvedValue({
      revision: 1,
      pages: [],
      diagnostics: [],
    });
    const session = await start();
    await session.openNote("a.typ");
    await settle();
    const editor = fakeEditor();
    session.editor = editor;
    return { session, editor };
  }

  // covers: AC-1, AC-14
  it("opens on Ctrl+Alt+M only while a note is in the editor", async () => {
    const session = await start();
    const idle = chord(CTRL_ALT_M);
    session.onWindowKey(idle);
    expect(session.symbolsOpen).toBe(false);
    expect(session.canOpenSymbols).toBe(false);
    expect(session.perform("insert-symbol")).toBe(false);
    expect(session.symbolsOpen).toBe(false);
  });

  // covers: AC-1, AC-14
  it("opens from the shortcut, lists the action, and closes on it again", async () => {
    const { session, editor } = await withNote();
    expect(session.shortcutFor("insert-symbol")).toEqual(["Ctrl", "Alt", "M"]);
    expect(session.commands.some((cmd) => cmd.id === "insert-symbol")).toBe(
      true,
    );
    expect(
      session.shortcutEntries.some((entry) => entry.id === "insert-symbol"),
    ).toBe(true);

    const open = chord(CTRL_ALT_M);
    session.onWindowKey(open);
    expect(open.defaultPrevented).toBe(true);
    expect(session.symbolsOpen).toBe(true);

    const again = chord(CTRL_ALT_M);
    session.onWindowKey(again);
    expect(again.defaultPrevented).toBe(true);
    expect(session.symbolsOpen).toBe(false);
    expect(editor.focus).toHaveBeenCalled();
  });

  // covers: AC-1
  it("runs from the palette, which hands the focus to the dialog", async () => {
    const { session } = await withNote();
    session.palette = "commands";
    expect(session.perform("insert-symbol")).toBe(true);
    expect(session.palette).toBe("closed");
    expect(session.symbolsOpen).toBe(true);
  });

  // covers: AC-7
  it("owns the keyboard while open: no save, no other shortcut, Ctrl+J swallowed", async () => {
    const { session } = await withNote();
    session.perform("insert-symbol");
    expect(session.symbolsOpen).toBe(true);
    const problems = session.problemsOpen;

    const save = chord({ key: "s", code: "KeyS", ctrlKey: true });
    session.onWindowKey(save);
    expect(api.saveNote).not.toHaveBeenCalled();

    const palette = chord({ key: "p", code: "KeyP", ctrlKey: true });
    session.onWindowKey(palette);
    expect(palette.defaultPrevented).toBe(false);
    expect(session.palette).toBe("closed");

    const newNote = chord({ key: "n", code: "KeyN", ctrlKey: true });
    session.onWindowKey(newNote);
    expect(newNote.defaultPrevented).toBe(false);
    expect(session.newNoteOpen).toBe(false);

    const settingsKey = chord(CTRL_COMMA);
    session.onWindowKey(settingsKey);
    expect(session.settingsOpen).toBe(false);

    const ctrlJ = chord({ key: "j", code: "KeyJ", ctrlKey: true });
    session.onWindowKey(ctrlJ);
    expect(ctrlJ.defaultPrevented).toBe(true);
    expect(session.problemsOpen).toBe(problems);

    expect(session.symbolsOpen).toBe(true);
  });

  // covers: AC-6
  it("inserts through the editor and closes", async () => {
    const { session, editor } = await withNote();
    session.insertSymbol(ALPHA);
    expect(editor.insertSymbol).not.toHaveBeenCalled();
    expect(api.recordRecentSymbol).not.toHaveBeenCalled();

    session.perform("insert-symbol");
    session.insertSymbol(ALPHA);
    expect(editor.insertSymbol).toHaveBeenCalledWith(ALPHA);
    expect(session.symbolsOpen).toBe(false);
    expect(editor.focus).toHaveBeenCalled();
  });

  // covers: AC-13
  it("loads the recent symbols once at boot", async () => {
    api.listRecentSymbols.mockResolvedValue(["lt.eq", "alpha"]);
    const session = await start();
    expect(api.listRecentSymbols).toHaveBeenCalledTimes(1);
    expect(session.recentSymbols).toEqual(["lt.eq", "alpha"]);
    expect(api.recordRecentSymbol).not.toHaveBeenCalled();
  });

  // covers: AC-13
  it("starts with no recent symbols when the read fails", async () => {
    api.listRecentSymbols.mockRejectedValue("settings file is broken");
    const session = await start();
    expect(session.recentSymbols).toEqual([]);
    expect(session.toasts).toEqual([]);
  });

  // covers: AC-13, D9
  it("records each insertion in the settings file and shows what Rust saved", async () => {
    api.listRecentSymbols.mockResolvedValue(["lt.eq"]);
    const { session } = await withNote();
    expect(session.recentSymbols).toEqual(["lt.eq"]);

    api.recordRecentSymbol.mockResolvedValueOnce(["alpha", "lt.eq"]);
    session.perform("insert-symbol");
    session.insertSymbol(ALPHA);
    expect(api.recordRecentSymbol).toHaveBeenCalledWith("alpha");
    // The name shows first at once, before Rust answers.
    expect(session.recentSymbols).toEqual(["alpha", "lt.eq"]);
    await settle();
    expect(session.recentSymbols).toEqual(["alpha", "lt.eq"]);

    // Rust's list wins over the one kept in memory.
    api.recordRecentSymbol.mockResolvedValueOnce(["arrow.r", "alpha"]);
    session.perform("insert-symbol");
    session.insertSymbol(ARROW);
    await settle();
    expect(session.recentSymbols).toEqual(["arrow.r", "alpha"]);
    expect(api.recordRecentSymbol).toHaveBeenCalledTimes(2);
    expect(api.setSetting).not.toHaveBeenCalled();
  });

  // covers: AC-13
  it("keeps inserting when the write fails, with the list in memory", async () => {
    const { session, editor } = await withNote();
    api.recordRecentSymbol.mockRejectedValue(
      "invalid value for setting: recent_symbols",
    );
    session.perform("insert-symbol");
    session.insertSymbol(ARROW);
    session.perform("insert-symbol");
    session.insertSymbol(ALPHA);
    await settle();
    expect(editor.insertSymbol).toHaveBeenCalledTimes(2);
    expect(session.symbolsOpen).toBe(false);
    expect(session.recentSymbols).toEqual(["alpha", "arrow.r"]);
    expect(session.toasts).toEqual([]);
  });

  // covers: AC-13
  it("lands only the newest answer when two writes cross", async () => {
    const { session } = await withNote();
    let first!: (names: string[]) => void;
    api.recordRecentSymbol.mockImplementationOnce(
      () => new Promise<string[]>((resolve) => (first = resolve)),
    );
    api.recordRecentSymbol.mockResolvedValueOnce(["alpha", "arrow.r"]);
    session.perform("insert-symbol");
    session.insertSymbol(ARROW);
    session.perform("insert-symbol");
    session.insertSymbol(ALPHA);
    await settle();
    first(["arrow.r"]);
    await settle();
    expect(session.recentSymbols).toEqual(["alpha", "arrow.r"]);
  });

  // covers: AC-14
  it("follows a keys override and stops on a cleared chord", async () => {
    const { session } = await withNote();
    api.setKeys.mockResolvedValue(
      settings({ keys: { "insert-symbol": "Ctrl+Shift+Y" } }),
    );
    await session.setKeys({ "insert-symbol": "Ctrl+Shift+Y" });
    expect(session.shortcutFor("insert-symbol")).toEqual([
      "Ctrl",
      "Shift",
      "Y",
    ]);
    const old = chord(CTRL_ALT_M);
    session.onWindowKey(old);
    expect(session.symbolsOpen).toBe(false);
    const moved = chord({
      key: "Y",
      code: "KeyY",
      ctrlKey: true,
      shiftKey: true,
    });
    session.onWindowKey(moved);
    expect(session.symbolsOpen).toBe(true);
    session.closeSymbols();

    api.setKeys.mockResolvedValue(settings({ keys: { "insert-symbol": "" } }));
    await session.setKeys({ "insert-symbol": "" });
    expect(session.shortcutFor("insert-symbol")).toEqual([]);
    session.onWindowKey(chord(CTRL_ALT_M));
    expect(session.symbolsOpen).toBe(false);
  });

  // covers: AC-1
  it("stays shut over settings, the new note dialog, and a delete confirm", async () => {
    const { session } = await withNote();
    session.settingsOpen = true;
    expect(session.canOpenSymbols).toBe(false);
    session.settingsOpen = false;
    session.newNoteOpen = true;
    expect(session.perform("insert-symbol")).toBe(false);
    session.newNoteOpen = false;
    session.pendingDelete = "a.typ";
    session.openSymbols();
    expect(session.symbolsOpen).toBe(false);
    session.pendingDelete = "";
    session.openSymbols();
    expect(session.symbolsOpen).toBe(true);
  });

  // covers: AC-1
  it("does nothing on the start page even with an editor behind it", async () => {
    const { session } = await withNote();
    session.showStart();
    expect(session.startVisible).toBe(true);
    session.onWindowKey(chord(CTRL_ALT_M));
    expect(session.symbolsOpen).toBe(false);
    expect(session.perform("insert-symbol")).toBe(false);
    session.backToTabs();
    expect(session.perform("insert-symbol")).toBe(true);
    expect(session.symbolsOpen).toBe(true);
  });

  // covers: AC-1, AC-6
  it("closes on the palette command too, and gives the editor its focus back", async () => {
    const { session, editor } = await withNote();
    session.perform("insert-symbol");
    expect(session.perform("insert-symbol")).toBe(false);
    expect(session.symbolsOpen).toBe(false);
    expect(editor.focus).toHaveBeenCalled();
    expect(editor.insertSymbol).not.toHaveBeenCalled();
  });

  // covers: AC-7
  it("leaves Esc, Enter, and the arrows to the dialog while it is open", async () => {
    const { session } = await withNote();
    session.perform("insert-symbol");
    for (const name of ["Escape", "Enter", "ArrowDown", "ArrowLeft"]) {
      const event = chord({ key: name });
      session.onWindowKey(event);
      expect(event.defaultPrevented, name).toBe(false);
    }
    expect(session.symbolsOpen).toBe(true);
  });

  // covers: AC-6
  it("closes without recording when the editor went away under the dialog", async () => {
    const { session } = await withNote();
    session.perform("insert-symbol");
    session.editor = undefined;
    session.insertSymbol(ALPHA);
    expect(session.symbolsOpen).toBe(false);
    expect(api.recordRecentSymbol).not.toHaveBeenCalled();
    expect(session.recentSymbols).toEqual([]);
  });

  // covers: AC-13
  it("keeps a newer insertion when the boot read answers late", async () => {
    let boot!: (names: string[]) => void;
    api.listRecentSymbols.mockImplementation(
      () => new Promise<string[]>((resolve) => (boot = resolve)),
    );
    api.recordRecentSymbol.mockResolvedValueOnce(["alpha", "lt.eq"]);
    const { session } = await withNote();
    session.perform("insert-symbol");
    session.insertSymbol(ALPHA);
    await settle();
    expect(session.recentSymbols).toEqual(["alpha", "lt.eq"]);
    boot(["lt.eq"]);
    await settle();
    expect(session.recentSymbols).toEqual(["alpha", "lt.eq"]);
  });

  // covers: AC-13
  it("keeps the recent list in memory when the write is refused at boot and after", async () => {
    api.listRecentSymbols.mockRejectedValue("settings file is broken");
    api.recordRecentSymbol.mockRejectedValue("settings file is broken");
    const { session } = await withNote();
    expect(session.recentSymbols).toEqual([]);
    session.perform("insert-symbol");
    session.insertSymbol(ALPHA);
    session.perform("insert-symbol");
    session.insertSymbol(ARROW);
    session.perform("insert-symbol");
    session.insertSymbol(ALPHA);
    await settle();
    expect(session.recentSymbols).toEqual(["alpha", "arrow.r"]);
    expect(session.toasts).toEqual([]);
  });

  // covers: AC-14
  it("closes on a rebound chord while open and shows it on the palette entry", async () => {
    const { session } = await withNote();
    api.setKeys.mockResolvedValue(
      settings({ keys: { "insert-symbol": "Ctrl+Shift+Y" } }),
    );
    await session.setKeys({ "insert-symbol": "Ctrl+Shift+Y" });
    const entry = session.commands.find((cmd) => cmd.id === "insert-symbol");
    expect(entry).toBeDefined();
    expect(
      session.shortcutEntries.find((item) => item.id === "insert-symbol"),
    ).toBeDefined();
    session.perform("insert-symbol");
    const moved = chord({
      key: "Y",
      code: "KeyY",
      ctrlKey: true,
      shiftKey: true,
    });
    session.onWindowKey(moved);
    expect(moved.defaultPrevented).toBe(true);
    expect(session.symbolsOpen).toBe(false);
  });

  // covers: AC-14
  it("leaves Ctrl+Shift+S as Save as", async () => {
    const { session } = await withNote();
    expect(session.shortcutFor("save-as")).toEqual(["Ctrl", "Shift", "S"]);
    expect(session.shortcutFor("insert-symbol")).not.toEqual([
      "Ctrl",
      "Shift",
      "S",
    ]);
  });
});

// covers: spec 0014 AC-11
describe("reference cache lifecycle and turn counters", () => {
  it("refreshes workspace refs on open, save, focus and clears them on close while dropping stale replies", async () => {
    let resolveFirst!: (val: {
      files: { path: string; targets: [] }[];
    }) => void;
    api.openWorkspace.mockResolvedValue({
      root_name: "Semestr",
      notes: ["a.typ"],
    });
    api.listTree.mockResolvedValue([
      { name: "a.typ", path: "a.typ", kind: "note", children: [] },
    ]);
    api.adoptOpenPaths.mockResolvedValue([]);
    api.releaseWorkspacePaths.mockResolvedValue([]);
    api.closeWorkspace.mockResolvedValue(undefined);
    api.indexWorkspaceRefs
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce({
        files: [
          {
            path: "a.typ",
            targets: [
              {
                kind: "label",
                label: "fresh",
                title: "",
                file: "a.typ",
                line: 1,
                start_byte: null,
                end_byte: null,
                insert_byte: null,
              },
            ],
          },
        ],
      });

    const session = await start();
    await session.openFolder();
    expect(api.indexWorkspaceRefs).toHaveBeenCalledTimes(1);

    // Focus triggers a second refresh that completes BEFORE the first one.
    await session.onWindowFocus();
    await settle();
    expect(session.cachedWorkspaceRefs).toHaveLength(1);
    expect(session.cachedWorkspaceRefs[0]?.targets[0]?.label).toBe("fresh");

    // Stale first reply arrives late and must be dropped by the turn counter.
    resolveFirst({ files: [{ path: "stale.typ", targets: [] }] });
    await settle();
    expect(session.cachedWorkspaceRefs[0]?.path).toBe("a.typ");

    // Closing the folder clears workspace refs immediately.
    await session.closeFolder();
    expect(session.cachedWorkspaceRefs).toEqual([]);
  });

  it("drops stale note ref replies via turn counter and debounces edits at 300ms", async () => {
    let resolveOld!: (val: { targets: []; linked_files: string[] }) => void;
    api.openNote.mockResolvedValue({
      path: "a.typ",
      text: "= A\n",
      fingerprint: { hash: "1", byte_len: 4 },
    });
    api.renderNote.mockResolvedValue({
      pages: [],
      diagnostics: [],
      revision: 1,
    });
    const session = await start();
    await session.openNote("a.typ");
    await settle();
    api.indexNoteRefs.mockReset();
    api.indexNoteRefs
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockResolvedValueOnce({
        targets: [
          {
            kind: "heading",
            label: "new-h",
            title: "New",
            file: "a.typ",
            line: 1,
            start_byte: 0,
            end_byte: 10,
            insert_byte: null,
          },
        ],
        linked_files: [],
      });
    const firstPromise = session.refreshNoteRefs("= Old\n");
    const second = await session.refreshNoteRefs("= New <new-h>\n");
    expect(second?.targets[0]?.label).toBe("new-h");

    resolveOld({ targets: [], linked_files: ["stale.typ"] });
    await firstPromise;
    expect(session.cachedNoteRefs?.refs.targets[0]?.label).toBe("new-h");
    expect(session.cachedNoteRefs?.refs.linked_files).toEqual([]);
  });

  it("coalesces overlapping same-source refreshNoteRefs calls without nulling results", async () => {
    const session = await start();
    session.tabs = [
      {
        id: 1,
        kind: "note",
        key: "a.typ",
        title: "a.typ",
        text: "= Sam\n",
        eol: "\n",
        origin: "",
        dirty: false,
        savePhase: "saved",
        conflict: false,
        reloadArmed: false,
        saveFailed: false,
        preview: false,
        revision: 0,
        epoch: 1,
        place: { anchor: 0, head: 0, scrollTop: 0, scrollLeft: 0 },
      },
    ];
    session.activeId = 1;

    let resolveShared!: (refs: {
      targets: {
        kind: "heading";
        label: string | null;
        title: string;
        file: string;
        line: number;
        start_byte: number | null;
        end_byte: number | null;
        insert_byte: number | null;
      }[];
      linked_files: string[];
    }) => void;
    api.indexNoteRefs.mockClear();
    api.indexNoteRefs.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveShared = resolve;
        }),
    );

    const first = session.refreshNoteRefs("= Sam\n");
    const second = session.refreshNoteRefs("= Sam\n");
    await Promise.resolve();
    expect(api.indexNoteRefs).toHaveBeenCalledTimes(1);

    const resolvedRefs = {
      targets: [
        {
          kind: "heading" as const,
          label: "sam",
          title: "Sam",
          file: "a.typ",
          line: 1,
          start_byte: 0,
          end_byte: 5,
          insert_byte: null,
        },
      ],
      linked_files: ["inc.typ"],
    };
    resolveShared(resolvedRefs);
    expect(await first).toEqual(resolvedRefs);
    expect(await second).toEqual(resolvedRefs);
  });
});

// covers: spec 0014 AC-12, AC-14, AC-15
describe("trigger-suggest action and autocomplete setting", () => {
  it("guards perform('trigger-suggest') on start/welcome/modals and closes palette before triggering", async () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    const origRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    try {
      const session = await start();
      // Welcome page (no editor): does nothing.
      expect(session.perform("trigger-suggest")).toBe(false);
      expect(rafCallbacks).toHaveLength(0);

      const focus = vi.fn();
      const triggerSuggest = vi.fn();
      const closeSuggest = vi.fn();
      const setPrefs = vi.fn();
      const setKeys = vi.fn();
      const setFonts = vi.fn();
      session.editor = {
        focus,
        triggerSuggest,
        closeSuggest,
        setPrefs,
        setKeys,
        setFonts,
      } as unknown as typeof session.editor;
      session.tabs = [
        {
          id: 1,
          kind: "draft",
          key: "C:\\Data\\drafts\\a.typ",
          title: "a.typ",
          text: "= A",
          eol: "\n",
          origin: "",
          dirty: false,
          savePhase: "saved",
          conflict: false,
          reloadArmed: false,
          saveFailed: false,
          preview: false,
          revision: 0,
          epoch: 1,
          place: { anchor: 0, head: 0, scrollTop: 0, scrollLeft: 0 },
        },
      ];
      session.activeId = 1;

      // Start page visible: blocked.
      session.startShown = true;
      expect(session.perform("trigger-suggest")).toBe(false);
      session.startShown = false;

      // Any modal open: blocked.
      session.settingsOpen = true;
      expect(session.perform("trigger-suggest")).toBe(false);
      session.settingsOpen = false;

      session.symbolsOpen = true;
      expect(session.perform("trigger-suggest")).toBe(false);
      session.symbolsOpen = false;

      session.shortcutsOpen = true;
      expect(session.perform("trigger-suggest")).toBe(false);
      session.shortcutsOpen = false;

      session.newNoteOpen = true;
      expect(session.perform("trigger-suggest")).toBe(false);
      session.newNoteOpen = false;

      session.pendingDelete = "a.typ";
      expect(session.perform("trigger-suggest")).toBe(false);
      session.pendingDelete = "";

      // From Command Palette: closes palette, returns true, and focuses + triggers on rAF.
      session.palette = "commands";
      expect(session.perform("trigger-suggest")).toBe(true);
      expect(session.palette).toBe("closed");
      expect(triggerSuggest).not.toHaveBeenCalled();
      expect(rafCallbacks).toHaveLength(1);
      rafCallbacks[0]!(0);
      expect(focus).toHaveBeenCalledTimes(1);
      expect(triggerSuggest).toHaveBeenCalledTimes(1);

      // Re-checking inside rAF aborts if a modal or start page opened before the frame ran.
      session.palette = "commands";
      expect(session.perform("trigger-suggest")).toBe(true);
      session.settingsOpen = true;
      rafCallbacks[1]!(0);
      expect(triggerSuggest).toHaveBeenCalledTimes(1);
      session.settingsOpen = false;

      // Opening colour menu from the editor closes any active suggestion popup.
      session.runEditorFormat("color");
      expect(closeSuggest).toHaveBeenCalledTimes(1);
      expect(session.colorMenuOpen).toBe(true);
      session.colorMenuOpen = false;

      // Toggling autocomplete pushes live prefs to the editor.
      api.setSetting.mockResolvedValue(settings({ autocomplete: false }));
      await session.setSetting({ key: "autocomplete", value: false });
      expect(session.settingsView.prefs.autocomplete).toBe(false);
      expect(setPrefs).toHaveBeenLastCalledWith(
        expect.objectContaining({ autocomplete: false }),
      );
    } finally {
      window.requestAnimationFrame = origRaf;
    }
  });

  // covers: spec 0014 AC-17
  it("closes completion when opening any modal, switching views, or showing start", async () => {
    const session = await start();
    const closeSuggest = vi.fn();
    const setRendered = vi.fn();
    session.editor = {
      closeSuggest,
      setRendered,
      focus: vi.fn(),
      setPrefs: vi.fn(),
      setKeys: vi.fn(),
      setFonts: vi.fn(),
    } as unknown as typeof session.editor;
    session.rootName = "Semestr";
    session.tabs = [
      {
        id: 1,
        kind: "note",
        key: "a.typ",
        title: "a.typ",
        text: "= A",
        eol: "\n",
        origin: "",
        dirty: false,
        savePhase: "saved",
        conflict: false,
        reloadArmed: false,
        saveFailed: false,
        preview: false,
        revision: 0,
        epoch: 1,
        place: { anchor: 0, head: 0, scrollTop: 0, scrollLeft: 0 },
      },
    ];
    session.activeId = 1;

    session.openSettings();
    expect(closeSuggest).toHaveBeenCalledTimes(1);
    session.closeSettings();

    session.openSymbols();
    expect(closeSuggest).toHaveBeenCalledTimes(2);
    session.closeSymbols();

    session.openPalette("commands");
    expect(closeSuggest).toHaveBeenCalledTimes(3);
    session.closePalette();

    session.openShortcuts();
    expect(closeSuggest).toHaveBeenCalledTimes(4);
    session.closeShortcuts();

    await session.requestNewNote();
    expect(closeSuggest).toHaveBeenCalledTimes(5);
    session.closeNewNote();

    session.askDelete("a.typ");
    expect(closeSuggest).toHaveBeenCalledTimes(6);
    session.closeDelete();

    session.setView("rendered");
    expect(closeSuggest).toHaveBeenCalledTimes(7);

    session.showStart();
    expect(closeSuggest).toHaveBeenCalledTimes(8);
  });

  // covers: spec 0014 AC-11, AC-17
  it("debounces note refs at 300ms on edits, refreshes workspace refs on create/rename/delete/save, and refreshes/clears note refs on tab switch/close", async () => {
    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();

    const makeNote = (path: string, text: string) => ({
      path,
      text,
      fingerprint: { size: text.length, modified: 1 },
      draft: false,
      template: false,
    });
    api.openWorkspace.mockResolvedValue({
      root_name: "Semestr",
      notes: ["a.typ", "b.typ"],
    });
    api.listTree.mockResolvedValue([
      { name: "a.typ", path: "a.typ", kind: "note", children: [] },
      { name: "b.typ", path: "b.typ", kind: "note", children: [] },
    ]);
    api.adoptOpenPaths.mockImplementation(async (keys: string[]) => keys);
    api.releaseWorkspacePaths.mockImplementation(
      async (keys: string[]) => keys,
    );
    api.restoreSession.mockResolvedValue({
      files: [makeNote("a.typ", "= A\n"), makeNote("b.typ", "= B\n")],
      active: "a.typ",
    });
    api.saveNote.mockResolvedValue({ size: 20, modified: 2 });
    api.noteChangedOnDisk.mockResolvedValue(false);
    api.renderNote.mockResolvedValue({
      pages: [],
      diagnostics: [],
      revision: 1,
    });
    api.createBlankNote.mockResolvedValue(makeNote("unsaved.typ", "= \n"));
    api.renameEntry.mockResolvedValue("b2.typ");
    api.deleteEntry.mockResolvedValue(undefined);
    api.openNote.mockImplementation(async (path: string) =>
      makeNote(path, `= ${path}\n`),
    );

    const session = await start(settings({ autosave: false }));
    const stage = render(NoteStage, { session });
    await settle();
    await session.openFolder();
    await settle();

    // 1. 300 ms debounce on live editor edits
    vi.useFakeTimers();
    try {
      api.indexNoteRefs.mockClear();
      session.editor?.insertText("= Nowy\n");
      flushSync();
      await vi.advanceTimersByTimeAsync(250);
      expect(api.indexNoteRefs).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(50);
      expect(api.indexNoteRefs).toHaveBeenCalledTimes(1);
      expect(api.indexNoteRefs).toHaveBeenLastCalledWith(
        "a.typ",
        expect.stringContaining("= Nowy"),
      );
    } finally {
      vi.useRealTimers();
    }

    // 2. Workspace refs refresh on save, create, rename, and delete
    api.indexWorkspaceRefs.mockClear();
    await session.saveActive();
    await settle();
    expect(api.indexWorkspaceRefs).toHaveBeenCalledTimes(1);

    await session.requestNewNote();
    await settle();
    session.highlight = 0;
    await session.confirmNewNote();
    await settle();
    expect(api.indexWorkspaceRefs).toHaveBeenCalledTimes(2);

    session.startRename("b.typ");
    session.sidebarRename?.onInput("b2");
    await session.applyRename();
    await settle();
    expect(api.indexWorkspaceRefs).toHaveBeenCalledTimes(3);

    session.askDelete("b2.typ");
    await session.confirmDelete();
    await settle();
    expect(api.indexWorkspaceRefs).toHaveBeenCalledTimes(4);

    // 3. Tab switch calls closeSuggest + refreshNoteRefs; closing last tab clears cachedNoteRefs
    const closeSpy = vi.spyOn(session.editor!, "closeSuggest");
    api.indexNoteRefs.mockClear();
    const otherTab = session.tabs.find((t) => t.id !== session.activeId)!;
    await session.focusTab(otherTab.id);
    await settle();
    expect(closeSpy).toHaveBeenCalled();
    expect(api.indexNoteRefs).toHaveBeenCalled();

    while (session.tabs.length > 0) {
      await session.closeTab(session.activeId);
      await settle();
    }
    expect(session.cachedNoteRefs).toBeNull();
    stage.unmount();
  });

  it("refreshes noteRefs when openFolderNow adopts an open loose note or saveDraftAs saves into the workspace", async () => {
    const loosePath = "C:\\Temp\\loose.typ";
    const adoptedPath = "loose.typ";
    api.openWorkspace.mockResolvedValue({
      root_name: "Semestr",
      notes: [adoptedPath],
    });
    api.listTree.mockResolvedValue([
      { name: adoptedPath, path: adoptedPath, kind: "note", children: [] },
    ]);
    api.adoptOpenPaths.mockResolvedValue([adoptedPath]);
    api.releaseWorkspacePaths.mockImplementation(
      async (keys: string[]) => keys,
    );
    api.listRecentNotes.mockResolvedValue([]);
    api.renderNote.mockResolvedValue({
      pages: [],
      diagnostics: [],
      revision: 1,
    });
    api.indexWorkspaceRefs.mockResolvedValue({ files: [] });
    api.indexNoteRefs.mockImplementation(async (path: string) => ({
      targets: [],
      linked_files: path === adoptedPath ? ["defs.typ"] : [],
    }));

    const session = await start(settings({ autosave: false }));
    session.tabs = [
      {
        id: 1,
        kind: "note",
        key: loosePath,
        title: "loose.typ",
        text: '#include "defs.typ"\n',
        eol: "\n",
        origin: "",
        dirty: false,
        savePhase: "saved",
        conflict: false,
        reloadArmed: false,
        saveFailed: false,
        preview: false,
        revision: 0,
        epoch: 1,
        place: { anchor: 0, head: 0, scrollTop: 0, scrollLeft: 0 },
      },
    ];
    session.activeId = 1;
    await session.refreshNoteRefs('#include "defs.typ"\n');
    expect(session.cachedNoteRefs?.refs.linked_files).toEqual([]);

    api.indexNoteRefs.mockClear();
    await session.openFolder();
    await settle();
    expect(api.indexNoteRefs).toHaveBeenCalledWith(
      adoptedPath,
      '#include "defs.typ"\n',
    );
    expect(session.cachedNoteRefs?.refs.linked_files).toEqual(["defs.typ"]);

    // Draft saved as workspace note refreshes noteRefs too
    const draftPath = "C:\\Data\\drafts\\draft.typ";
    session.tabs = [
      {
        id: 2,
        kind: "draft",
        key: draftPath,
        title: "draft.typ",
        text: '#import "macros.typ": *\n',
        eol: "\n",
        origin: "",
        dirty: false,
        savePhase: "saved",
        conflict: false,
        reloadArmed: false,
        saveFailed: false,
        preview: false,
        revision: 0,
        epoch: 1,
        place: { anchor: 0, head: 0, scrollTop: 0, scrollLeft: 0 },
      },
    ];
    session.activeId = 2;
    api.saveDraftAs.mockResolvedValue({
      path: "saved.typ",
      text: '#import "macros.typ": *\n',
      fingerprint: { size: 24, modified: 2 },
      draft: false,
      template: false,
    });
    api.indexNoteRefs.mockClear();
    await session.saveActive();
    await settle();
    expect(api.indexNoteRefs).toHaveBeenCalledWith(
      "saved.typ",
      '#import "macros.typ": *\n',
    );
  });
});

describe("live debounced spell checking and spellcheck toggle (spec 0015 M2)", () => {
  // covers: AC-8, AC-9, AC-12
  it("runs on mount, debounces edits at 350ms, drops stale replies, and toggles cleanly", async () => {
    const encoder = new TextEncoder();
    const issueFor = (text: string, word: string) => {
      const idx = text.indexOf(word);
      const start_byte = encoder.encode(text.slice(0, idx)).length;
      return {
        start_byte,
        end_byte: start_byte + encoder.encode(word).length,
        word,
      };
    };

    const noteA = "Tekst typoo\n";
    const noteB = "Inny bladzik\n";
    api.restoreSession.mockResolvedValue({
      files: [
        {
          path: "C:\\Data\\drafts\\a.typ",
          text: noteA,
          fingerprint: { size: noteA.length, modified: 1 },
          draft: true,
          template: false,
        },
        {
          path: "C:\\Data\\drafts\\b.typ",
          text: noteB,
          fingerprint: { size: noteB.length, modified: 1 },
          draft: true,
          template: false,
        },
      ],
      active: "C:\\Data\\drafts\\a.typ",
    });
    api.renderNote.mockResolvedValue({
      pages: [],
      diagnostics: [],
      revision: 1,
    });
    api.checkSpelling.mockImplementation(async (src: string) => {
      const out = [];
      for (const word of ["typoo", "bladzik", "nowyy"]) {
        if (src.includes(word)) out.push(issueFor(src, word));
      }
      return out;
    });

    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();

    const session = await start(settings({ autosave: false }));
    const stage = render(NoteStage, { session });
    try {
      await settle();
      expect(api.checkSpelling).toHaveBeenCalledWith(noteA);
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(1);
      expect(document.querySelector(".cm-spell-err")?.textContent).toBe(
        "typoo",
      );

      // Session-ignored words are stripped on subsequent checks (tab switch).
      session.ignoredWords.add("bladzik");
      api.checkSpelling.mockClear();
      await session.focusTab(session.tabs[1]!.id);
      await settle();
      expect(api.checkSpelling).toHaveBeenCalledWith(noteB);
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(0);

      // Reloading active tab runs spellcheck on the reloaded text.
      session.ignoredWords.clear();
      const reloaded = "Po przeładowaniu nowyy\n";
      api.openNote.mockResolvedValue({
        path: "C:\\Data\\drafts\\b.typ",
        text: reloaded,
        fingerprint: { size: reloaded.length, modified: 2 },
      });
      api.checkSpelling.mockClear();
      await session.reloadFromDisk();
      await settle();
      expect(api.checkSpelling).toHaveBeenCalledWith(reloaded);
      expect(document.querySelector(".cm-spell-err")?.textContent).toBe(
        "nowyy",
      );

      // Debounced 350ms check on edits + monotonic turn guard against out-of-order replies.
      vi.useFakeTimers();
      let resolveSlow!: (value: ReturnType<typeof issueFor>[]) => void;
      api.checkSpelling.mockReset();
      api.checkSpelling.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSlow = resolve;
          }),
      );
      const edited1 = "Pierwszy nowyy";
      session.editor?.setText(edited1);
      session.onEditorChange(edited1);
      vi.advanceTimersByTime(349);
      expect(api.checkSpelling).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(api.checkSpelling).toHaveBeenCalledTimes(1);

      // Turning spellcheck off cancels pending/in-flight checks and clears underlines immediately.
      const disabled = settings({ autosave: false, spellcheck: false });
      api.setSetting.mockResolvedValue(disabled);
      await session.setSetting({ key: "spellcheck", value: false });
      resolveSlow([issueFor(edited1, "nowyy")]);
      await Promise.resolve();
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(0);

      // Turning spellcheck back on checks immediately.
      api.checkSpelling.mockResolvedValue([issueFor(edited1, "nowyy")]);
      const enabled = settings({ autosave: false, spellcheck: true });
      api.setSetting.mockResolvedValue(enabled);
      await session.setSetting({ key: "spellcheck", value: true });
      await Promise.resolve();
      await Promise.resolve();
      expect(api.checkSpelling).toHaveBeenCalledWith(edited1);
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
      stage.unmount();
    }
  });
});

describe("spell corrections menu, Alt+Enter, ignore, and add to dictionary (spec 0015 M3)", () => {
  // covers: AC-7, AC-10, AC-11, AC-15
  it("opens corrections menu with suggestions, applies titlecased single-undo replace, handles ignore/add/errors, and guards SelectionToolbar", async () => {
    const encoder = new TextEncoder();
    const issueFor = (text: string, word: string) => {
      const idx = text.indexOf(word);
      const start_byte = encoder.encode(text.slice(0, idx)).length;
      return {
        start_byte,
        end_byte: start_byte + encoder.encode(word).length,
        word,
      };
    };

    const noteA = "Matematykaa i drugii\n";
    api.restoreSession.mockResolvedValue({
      files: [
        {
          path: "C:\\Data\\drafts\\a.typ",
          text: noteA,
          fingerprint: { size: noteA.length, modified: 1 },
          draft: true,
          template: false,
        },
      ],
      active: "C:\\Data\\drafts\\a.typ",
    });
    api.renderNote.mockResolvedValue({
      pages: [],
      diagnostics: [],
      revision: 1,
    });
    api.checkSpelling.mockImplementation(async (src: string) => {
      const out = [];
      for (const word of ["Matematykaa", "drugii"]) {
        if (src.includes(word)) out.push(issueFor(src, word));
      }
      return out;
    });
    api.suggestSpelling.mockResolvedValue(["matematyka", "matematyki"]);

    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();

    const session = await start(settings({ autosave: false }));
    const stage = render(NoteStage, { session });
    try {
      await settle();
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(2);

      // Open menu on capitalized "Matematykaa" -> preserves titlecase in menu and replacement.
      session.openSpellMenu({
        issue: { from: 0, to: 11, word: "Matematykaa" },
        at: { x: 100, y: 120 },
      });
      await settle();
      expect(api.suggestSpelling).toHaveBeenCalledWith("Matematykaa", "pl");
      const menu = document.querySelector<HTMLElement>(
        '.menu.spell-menu[role="menu"]',
      );
      expect(menu).not.toBeNull();
      const buttons = [
        ...menu!.querySelectorAll<HTMLButtonElement>("button.menu-item"),
      ];
      expect(buttons.map((b) => b.textContent?.trim())).toEqual([
        "Matematyka",
        "Matematyki",
        "Dodaj do słownika",
        "Ignoruj w tej sesji",
      ]);

      // While spellMenu is open, async SelectionToolbar updates are suppressed.
      session.setView("rendered");
      // Re-open menu in page view and simulate selection callback firing from rAF.
      session.openSpellMenu({
        issue: { from: 0, to: 11, word: "Matematykaa" },
        at: { x: 100, y: 120 },
      });
      await settle();
      const shared = (
        session as unknown as {
          editorShared: { onSelection?: (sel: unknown) => void };
        }
      ).editorShared;
      shared.onSelection?.({
        anchor: 0,
        head: 5,
        from: 0,
        to: 5,
        rect: { top: 10, bottom: 20, left: 10, right: 50 },
      });
      expect(session.selectionToolbar).toBeNull();

      // Clicking suggestion replaces word in one undo step with preserved case.
      const firstSug = document.querySelector<HTMLButtonElement>(
        ".menu.spell-menu button.menu-item",
      )!;
      firstSug.click();
      await settle();
      expect(session.spellMenu).toBeNull();
      expect(session.editor?.getText()).toBe("Matematyka i drugii\n");

      // One undo reverts cleanly.
      session.editor?.undo();
      expect(session.editor?.getText()).toBe(noteA);

      // Ignore in session clears underline immediately and stays in ignoredWords.
      session.openSpellMenu({
        issue: { from: 14, to: 20, word: "drugii" },
        at: { x: 140, y: 120 },
      });
      await settle();
      const ignoreBtn = [
        ...document.querySelectorAll<HTMLButtonElement>(
          ".menu.spell-menu button.menu-item",
        ),
      ].find((btn) => btn.textContent?.includes("Ignoruj w tej sesji"))!;
      ignoreBtn.click();
      await settle();
      expect(session.ignoredWords.has("drugii")).toBe(true);
      expect(session.spellMenu).toBeNull();

      // Add to dictionary calls Rust command, removes underline, and surfaces error toast on failure.
      api.addDictionaryWord.mockResolvedValueOnce(["Matematykaa"]);
      session.openSpellMenu({
        issue: { from: 0, to: 11, word: "Matematykaa" },
        at: { x: 100, y: 120 },
      });
      await settle();
      const addBtn = [
        ...document.querySelectorAll<HTMLButtonElement>(
          ".menu.spell-menu button.menu-item",
        ),
      ].find((btn) => btn.textContent?.includes("Dodaj do słownika"))!;
      addBtn.click();
      await settle();
      expect(api.addDictionaryWord).toHaveBeenCalledWith("Matematykaa");

      api.addDictionaryWord.mockRejectedValueOnce(new Error("disk full"));
      await session.addSpellWord("Matematykaa");
      expect(session.toasts.at(-1)?.type).toBe("err");
      expect(session.toasts.at(-1)?.text).toBe(
        "Nie udało się zapisać słowa w słowniku.",
      );

      // Slow suggest_spelling shows loading row after 80ms, then "Brak podpowiedzi" when empty.
      vi.useFakeTimers();
      let resolveEmpty!: (value: string[]) => void;
      api.suggestSpelling.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveEmpty = resolve;
          }),
      );
      session.openSpellMenu({
        issue: { from: 0, to: 11, word: "Matematykaa" },
        at: { x: 100, y: 120 },
      });
      expect(session.spellMenu).toBeNull();
      vi.advanceTimersByTime(80);
      expect(session.spellMenu?.loading).toBe(true);
      resolveEmpty([]);
      await Promise.resolve();
      await Promise.resolve();
      expect(session.spellMenu?.loading).toBe(false);
      expect(session.spellMenu?.suggestions).toEqual([]);

      // Closing menu on scroll (.pg-scroll) and modal open.
      const pgScroll = document.querySelector<HTMLElement>(".pg-scroll")!;
      pgScroll.dispatchEvent(new Event("scroll"));
      expect(session.spellMenu).toBeNull();
    } finally {
      vi.useRealTimers();
      stage.unmount();
    }
  });

  // covers: spec 0015 AC-13
  it("lists, adds, and removes personal dictionary words from Settings and rechecks active editor live", async () => {
    const encoder = new TextEncoder();
    const note = "Słowo wysityp\n";
    const start_byte = encoder.encode("Słowo ").length;
    const issue = {
      start_byte,
      end_byte: start_byte + encoder.encode("wysityp").length,
      word: "wysityp",
    };

    const dict = new Set<string>();
    api.restoreSession.mockResolvedValue({
      files: [
        {
          path: "C:\\Data\\drafts\\d.typ",
          text: note,
          fingerprint: { size: note.length, modified: 1 },
          draft: true,
          template: false,
        },
      ],
      active: "C:\\Data\\drafts\\d.typ",
    });
    api.renderNote.mockResolvedValue({
      pages: [],
      diagnostics: [],
      revision: 1,
    });
    api.checkSpelling.mockImplementation(async () =>
      dict.has("wysityp") ? [] : [issue],
    );
    api.listDictionary.mockImplementation(async () => [...dict]);
    api.addDictionaryWord.mockImplementation(async (word: string) => {
      dict.add(word.toLowerCase());
      return [...dict];
    });
    api.removeDictionaryWord.mockImplementation(async (word: string) => {
      dict.delete(word.toLowerCase());
      return [...dict];
    });

    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();

    const session = await start(settings({ autosave: false }));
    const stage = render(NoteStage, { session });
    try {
      await settle();
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(1);
      expect(await session.listDictionary()).toEqual([]);

      // Adding from Settings clears underline immediately and rechecks.
      expect(await session.addDictionaryWord("wysityp")).toEqual(["wysityp"]);
      await settle();
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(0);

      // Removing from Settings triggers live recheck so underline returns right away.
      expect(await session.removeDictionaryWord("wysityp")).toEqual([]);
      await settle();
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(1);
    } finally {
      stage.unmount();
    }
  });

  // covers: spec 0015 AC-8, AC-9
  it("keeps underlines across source, split, and page views, discards out-of-order checkSpelling replies, resets debounce, skips empty docs, and fails silently on IPC error", async () => {
    const encoder = new TextEncoder();
    const issueFor = (text: string, word: string) => {
      const idx = text.indexOf(word);
      const start_byte = encoder.encode(text.slice(0, idx)).length;
      return {
        start_byte,
        end_byte: start_byte + encoder.encode(word).length,
        word,
      };
    };

    const initial = "Tekst typoo\n";
    api.restoreSession.mockResolvedValue({
      files: [
        {
          path: "C:\\Data\\drafts\\views.typ",
          text: initial,
          fingerprint: { size: initial.length, modified: 1 },
          draft: true,
          template: false,
        },
      ],
      active: "C:\\Data\\drafts\\views.typ",
    });
    api.renderNote.mockResolvedValue({
      pages: [],
      diagnostics: [],
      revision: 1,
    });
    api.checkSpelling.mockResolvedValue([issueFor(initial, "typoo")]);

    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();

    const session = await start(settings({ autosave: false }));
    const stage = render(NoteStage, { session });
    try {
      await settle();
      // Split -> source -> page (rendered) all keep the .cm-spell-err mark intact.
      expect(session.viewMode).toBe("split");
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(1);
      session.setView("source");
      await settle();
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(1);
      session.setView("rendered");
      await settle();
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(1);

      // Rapid consecutive edits reset the 350ms debounce timer.
      vi.useFakeTimers();
      api.checkSpelling.mockReset();
      const firstEdit = "Pierwszy bladzik";
      const secondEdit = "Drugi nowyy";
      let resolveFirst!: (v: ReturnType<typeof issueFor>[]) => void;
      let resolveSecond!: (v: ReturnType<typeof issueFor>[]) => void;
      api.checkSpelling
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveFirst = resolve;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveSecond = resolve;
            }),
        );

      session.editor?.setText(firstEdit);
      session.onEditorChange(firstEdit);
      vi.advanceTimersByTime(200);
      session.onEditorChange(firstEdit);
      vi.advanceTimersByTime(200);
      expect(api.checkSpelling).not.toHaveBeenCalled();
      vi.advanceTimersByTime(150);
      expect(api.checkSpelling).toHaveBeenCalledTimes(1);

      // Second check starts while first is still in flight; second resolves first, stale first resolves last and is ignored.
      session.editor?.setText(secondEdit);
      session.onEditorChange(secondEdit);
      vi.advanceTimersByTime(350);
      expect(api.checkSpelling).toHaveBeenCalledTimes(2);

      resolveSecond([issueFor(secondEdit, "nowyy")]);
      await Promise.resolve();
      await Promise.resolve();
      expect(document.querySelector(".cm-spell-err")?.textContent).toBe(
        "nowyy",
      );

      resolveFirst([issueFor(firstEdit, "bladzik")]);
      await Promise.resolve();
      await Promise.resolve();
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(1);
      expect(document.querySelector(".cm-spell-err")?.textContent).toBe(
        "nowyy",
      );

      // Empty document clears issues without calling checkSpelling IPC.
      api.checkSpelling.mockClear();
      session.editor?.setText("");
      await session.runSpellcheck();
      expect(api.checkSpelling).not.toHaveBeenCalled();
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(0);

      // Background checkSpelling failure never shows an error toast.
      const toastsBefore = session.toasts.length;
      api.checkSpelling.mockRejectedValueOnce(new Error("engine busy"));
      session.editor?.setText("Tekst typoo");
      await session.runSpellcheck();
      expect(session.toasts).toHaveLength(toastsBefore);
    } finally {
      vi.useRealTimers();
      stage.unmount();
    }
  });

  // covers: spec 0015 AC-9, AC-12, AC-15
  it("cancels pending checks and closes spellMenu on tab close, reload, toggle-off, modal, palette, view switch, edit, scroll, and stale suggestSpelling replies", async () => {
    const encoder = new TextEncoder();
    const issueFor = (text: string, word: string) => {
      const idx = text.indexOf(word);
      const start_byte = encoder.encode(text.slice(0, idx)).length;
      return {
        start_byte,
        end_byte: start_byte + encoder.encode(word).length,
        word,
      };
    };

    const noteA = "Pierwsza typoo\n";
    const noteB = "Druga bladzik\n";
    api.restoreSession.mockResolvedValue({
      files: [
        {
          path: "C:\\Data\\drafts\\a.typ",
          text: noteA,
          fingerprint: { size: noteA.length, modified: 1 },
          draft: true,
          template: false,
        },
        {
          path: "C:\\Data\\drafts\\b.typ",
          text: noteB,
          fingerprint: { size: noteB.length, modified: 1 },
          draft: true,
          template: false,
        },
      ],
      active: "C:\\Data\\drafts\\a.typ",
    });
    api.renderNote.mockResolvedValue({
      pages: [],
      diagnostics: [],
      revision: 1,
    });
    api.checkSpelling.mockImplementation(async (src: string) => {
      const out = [];
      for (const word of ["typoo", "bladzik", "nowyy"]) {
        if (src.includes(word)) out.push(issueFor(src, word));
      }
      return out;
    });
    api.saveNote.mockResolvedValue({
      path: "C:\\Data\\drafts\\a.typ",
      fingerprint: { size: noteA.length, modified: 2 },
    });

    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();

    const session = await start(settings({ autosave: false }));
    const stage = render(NoteStage, { session });
    try {
      await settle();

      // Out-of-order suggestSpelling replies: slow request 1 is discarded after fast request 2.
      let resolveSug1!: (v: string[]) => void;
      let resolveSug2!: (v: string[]) => void;
      api.suggestSpelling
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveSug1 = resolve;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveSug2 = resolve;
            }),
        );

      session.openSpellMenu({
        issue: { from: 9, to: 14, word: "typoo" },
        at: { x: 80, y: 80 },
      });
      session.openSpellMenu({
        issue: { from: 0, to: 8, word: "Pierwsza" },
        at: { x: 120, y: 100 },
      });
      resolveSug2(["pierwszy"]);
      await settle();
      expect(session.spellMenu?.word).toBe("Pierwsza");
      expect(session.spellMenu?.suggestions).toEqual(["pierwszy"]);
      resolveSug1(["typo"]);
      await settle();
      expect(session.spellMenu?.word).toBe("Pierwsza");
      expect(session.spellMenu?.suggestions).toEqual(["pierwszy"]);

      // Modal open, palette open, view switch, editor edit, and .cm-scroller scroll all close spellMenu.
      session.openSettings();
      expect(session.spellMenu).toBeNull();
      session.closeSettings();

      api.suggestSpelling.mockResolvedValue(["typo"]);
      const openOne = async () => {
        session.openSpellMenu({
          issue: { from: 9, to: 14, word: "typoo" },
          at: { x: 80, y: 80 },
        });
        await settle();
        expect(session.spellMenu).not.toBeNull();
      };

      await openOne();
      session.openPalette("commands");
      expect(session.spellMenu).toBeNull();
      session.closePalette();

      await openOne();
      session.setView("source");
      expect(session.spellMenu).toBeNull();

      await openOne();
      const cmScroller = document.querySelector<HTMLElement>(".cm-scroller")!;
      cmScroller.dispatchEvent(new Event("scroll"));
      expect(session.spellMenu).toBeNull();

      await openOne();
      session.onEditorChange("Pierwsza typoo!\n");
      expect(session.spellMenu).toBeNull();

      // Reloading active tab closes open spellMenu and rechecks reloaded text.
      await openOne();
      const reloadedA = "Po przeładowaniu nowyy\n";
      api.openNote.mockResolvedValueOnce({
        path: "C:\\Data\\drafts\\a.typ",
        text: reloadedA,
        fingerprint: { size: reloadedA.length, modified: 3 },
      });
      await session.reloadFromDisk();
      await settle();
      expect(session.spellMenu).toBeNull();
      expect(document.querySelector(".cm-spell-err")?.textContent).toBe(
        "nowyy",
      );

      // Toggling spellcheck off cancels pending 80ms loading timer / in-flight suggestSpelling.
      vi.useFakeTimers();
      let resolvePendingSug!: (v: string[]) => void;
      api.suggestSpelling.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePendingSug = resolve;
          }),
      );
      session.openSpellMenu({
        issue: { from: 17, to: 22, word: "nowyy" },
        at: { x: 80, y: 80 },
      });
      api.setSetting.mockResolvedValueOnce(
        settings({ autosave: false, spellcheck: false }),
      );
      await session.setSetting({ key: "spellcheck", value: false });
      vi.advanceTimersByTime(100);
      resolvePendingSug(["nowy"]);
      await Promise.resolve();
      await Promise.resolve();
      expect(session.spellMenu).toBeNull();

      api.setSetting.mockResolvedValueOnce(
        settings({ autosave: false, spellcheck: true }),
      );
      await session.setSetting({ key: "spellcheck", value: true });
      vi.useRealTimers();
      await settle();

      // Closing active tab closes open spellMenu, cancels pending checks, and rechecks the neighbor tab.
      await openOne();
      api.checkSpelling.mockClear();
      await session.closeTab(session.tabs[0]!.id);
      await settle();
      expect(session.spellMenu).toBeNull();
      expect(session.active?.key).toBe("C:\\Data\\drafts\\b.typ");
      expect(api.checkSpelling).toHaveBeenCalledWith(noteB);
      expect(document.querySelector(".cm-spell-err")?.textContent).toBe(
        "bladzik",
      );
    } finally {
      vi.useRealTimers();
      stage.unmount();
    }
  });

  // covers: spec 0015 AC-7, AC-11, AC-15, AC-16
  it("handles fast reply vs error fallback, Esc vs outside-click focus restore, addSpellWord failure keeping underline, session ignore across repeated words, spell-fix guards, and PL/EN copy switch", async () => {
    const encoder = new TextEncoder();
    const allIssuesFor = (text: string, words: string[]) => {
      const out: { start_byte: number; end_byte: number; word: string }[] = [];
      for (const word of words) {
        let pos = 0;
        while ((pos = text.indexOf(word, pos)) !== -1) {
          const start_byte = encoder.encode(text.slice(0, pos)).length;
          out.push({
            start_byte,
            end_byte: start_byte + encoder.encode(word).length,
            word,
          });
          pos += word.length;
        }
      }
      return out.sort((a, b) => a.start_byte - b.start_byte);
    };

    const noteA = "O'Conor i o\u2019conor oraz typoo\n";
    const noteB = "Drugi O'Conor\n";
    api.restoreSession.mockResolvedValue({
      files: [
        {
          path: "C:\\Data\\drafts\\repA.typ",
          text: noteA,
          fingerprint: { size: noteA.length, modified: 1 },
          draft: true,
          template: false,
        },
        {
          path: "C:\\Data\\drafts\\repB.typ",
          text: noteB,
          fingerprint: { size: noteB.length, modified: 1 },
          draft: true,
          template: false,
        },
      ],
      active: "C:\\Data\\drafts\\repA.typ",
    });
    api.renderNote.mockResolvedValue({
      pages: [],
      diagnostics: [],
      revision: 1,
    });
    api.checkSpelling.mockImplementation(async (src: string) =>
      allIssuesFor(src, ["O'Conor", "o\u2019conor", "typoo"]),
    );

    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();

    const session = await start(settings({ autosave: false }));
    const stage = render(NoteStage, { session });
    try {
      await settle();
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(3);

      // Fast suggestSpelling reply (< 80ms) opens directly with suggestions and never enters loading state.
      vi.useFakeTimers();
      api.suggestSpelling.mockResolvedValueOnce(["typo"]);
      session.openSpellMenu({
        issue: { from: 23, to: 28, word: "typoo" },
        at: { x: 100, y: 100 },
      });
      await Promise.resolve();
      await Promise.resolve();
      expect(session.spellMenu?.loading).toBe(false);
      expect(session.spellMenu?.suggestions).toEqual(["typo"]);
      // Advancing past 80ms must not overwrite suggestions with loading.
      vi.advanceTimersByTime(100);
      expect(session.spellMenu?.loading).toBe(false);
      expect(session.spellMenu?.suggestions).toEqual(["typo"]);
      vi.useRealTimers();
      await settle();

      // Esc restores focus to editor; outside click does not call editor.focus().
      const focusSpy = vi.spyOn(session.editor!, "focus");
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await settle();
      expect(session.spellMenu).toBeNull();
      expect(focusSpy).toHaveBeenCalledTimes(1);

      focusSpy.mockClear();
      api.suggestSpelling.mockRejectedValueOnce(new Error("ipc failed"));
      session.openSpellMenu({
        issue: { from: 23, to: 28, word: "typoo" },
        at: { x: 100, y: 100 },
      });
      await settle();
      // Failed suggestSpelling falls back cleanly to empty suggestions (not stuck loading).
      expect(session.spellMenu?.loading).toBe(false);
      expect(session.spellMenu?.suggestions).toEqual([]);
      document.body.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true }),
      );
      await settle();
      expect(session.spellMenu).toBeNull();
      expect(focusSpy).not.toHaveBeenCalled();

      // addSpellWord failure surfaces error toast and KEEPS the underline in the editor.
      api.addDictionaryWord.mockRejectedValueOnce(new Error("disk full"));
      await session.addSpellWord("typoo");
      await settle();
      expect(session.toasts.at(-1)?.type).toBe("err");
      expect(session.toasts.at(-1)?.text).toBe(
        "Nie udało się zapisać słowa w słowniku.",
      );
      expect(
        [...document.querySelectorAll(".cm-spell-err")].map(
          (el) => el.textContent,
        ),
      ).toContain("typoo");

      // Session ignore hides every repeated occurrence (mixed casing + curly apostrophe) in this tab and across tabs.
      session.ignoreSpellWord("O'Conor");
      await settle();
      expect(
        [...document.querySelectorAll(".cm-spell-err")].map(
          (el) => el.textContent,
        ),
      ).toEqual(["typoo"]);
      await session.focusTab(session.tabs[1]!.id);
      await settle();
      expect(document.querySelectorAll(".cm-spell-err")).toHaveLength(0);
      await session.focusTab(session.tabs[0]!.id);
      await settle();

      // perform("spell-fix") guards: refuses when settings modal open, on start page, or when spellcheck off.
      session.openSettings();
      expect(session.perform("spell-fix")).toBe(false);
      session.closeSettings();

      session.showStart();
      expect(session.perform("spell-fix")).toBe(false);
      session.backToTabs();

      api.setSetting.mockResolvedValueOnce(
        settings({ autosave: false, spellcheck: false }),
      );
      await session.setSetting({ key: "spellcheck", value: false });
      expect(session.perform("spell-fix")).toBe(false);

      api.setSetting.mockResolvedValueOnce(
        settings({ autosave: false, spellcheck: true }),
      );
      await session.setSetting({ key: "spellcheck", value: true });
      await settle();

      const openFixSpy = vi.spyOn(session.editor!, "openSpellFixAtCaret");
      const rafCallbacks: FrameRequestCallback[] = [];
      const rafSpy = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation((cb) => {
          rafCallbacks.push(cb);
          return rafCallbacks.length;
        });
      try {
        expect(session.perform("spell-fix")).toBe(true);
        for (const cb of rafCallbacks) cb(0);
        expect(openFixSpy).toHaveBeenCalledTimes(1);
      } finally {
        rafSpy.mockRestore();
      }

      // Live locale switch PL -> EN updates spellMenuCopy immediately.
      expect(session.spellMenuCopy.addToDictionary).toBe("Dodaj do słownika");
      api.setLocale.mockResolvedValueOnce(
        settings({ autosave: false, locale: "en" }),
      );
      await session.changeLocale("en");
      await settle();
      expect(session.spellMenuCopy).toEqual({
        label: "Spelling corrections",
        loading: "Finding suggestions…",
        noSuggestions: "No suggestions",
        addToDictionary: "Add to dictionary",
        ignoreInSession: "Ignore in session",
      });
    } finally {
      vi.useRealTimers();
      stage.unmount();
    }
  });
});

// covers: spec 0016 AC-1, AC-3, AC-17
describe("link dialog in session (spec 0016 M1)", () => {
  it("opens from perform('format:link'), runEditorFormat('link'), and editor onFormat; applies edit and blocks modal stacking", async () => {
    api.openNote.mockResolvedValue({
      path: "a.typ",
      text: "Zobacz typst.\n",
      fingerprint: { size: 14, modified: 1 },
      draft: false,
      template: false,
    });
    api.renderNote.mockResolvedValue({
      revision: 1,
      pages: [],
      diagnostics: [],
    });
    const session = await start();
    // Without an editor, opening does nothing.
    expect(session.perform("format:link")).toBe(false);
    expect(session.linkDialogOpen).toBe(false);

    await session.openNote("a.typ");
    await settle();
    const stage = render(NoteStage, { session });
    try {
      await settle();
      expect(session.editor).toBeDefined();

      // Start page blocks opening even when an editor exists behind it.
      session.showStart();
      expect(session.perform("format:link")).toBe(false);
      expect(session.linkDialogOpen).toBe(false);
      session.backToTabs();

      // Select "typst" and open via Command Palette (`format:link`).
      session.editor!.setSelection(7, 12);
      session.palette = "commands";
      expect(session.perform("format:link")).toBe(true);
      expect(session.palette).toBe("closed");
      expect(session.linkDialogOpen).toBe(true);
      expect(session.linkContext).toEqual({
        mode: "insert",
        replaceFrom: 7,
        replaceTo: 12,
        initialUrl: "",
        initialText: "typst",
      });

      // While open, other modals cannot stack and Ctrl+J is swallowed.
      expect(session.canOpenSymbols).toBe(false);
      expect(session.perform("insert-symbol")).toBe(false);
      session.openSettings();
      expect(session.settingsOpen).toBe(false);
      const ctrlJ = chord({
        key: "j",
        code: "KeyJ",
        ctrlKey: true,
      });
      session.onWindowKey(ctrlJ);
      expect(ctrlJ.defaultPrevented).toBe(true);
      expect(session.problemsOpen).toBe(false);

      // Apply link replaces selection in one undo step and closes dialog.
      session.applyLink("https://typst.app", "typst");
      expect(session.linkDialogOpen).toBe(false);
      expect(session.linkContext).toBeNull();
      expect(session.editor!.getText()).toBe(
        'Zobacz #link("https://typst.app")[typst].\n',
      );

      // Reopen inside the inserted link via editor format action (`Ctrl+K` path).
      session.editor!.setSelection(14);
      session.runEditorFormat("link");
      expect(session.linkDialogOpen).toBe(true);
      expect(session.linkContext?.mode).toBe("edit");
      expect(session.linkContext?.initialUrl).toBe("https://typst.app");
      expect(session.linkContext?.initialText).toBe("typst");

      session.closeLinkDialog();
      expect(session.linkDialogOpen).toBe(false);
      expect(session.linkContext).toBeNull();

      // Ctrl+K works across source, split, and rendered (page) views.
      for (const viewMode of ["source", "split", "rendered"] as const) {
        session.setView(viewMode);
        await settle();
        const content = document.querySelector<HTMLElement>(".cm-content")!;
        content.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "k",
            code: "KeyK",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        expect(session.linkDialogOpen, viewMode).toBe(true);
        session.closeLinkDialog();
      }

      // SelectionToolbar Link button opens LinkDialog and dismisses SelectionToolbar.
      session.setView("rendered");
      await settle();
      session.editor!.setSelection(0, 6);
      session.selectionToolbar = {
        anchor: 0,
        head: 6,
        from: 0,
        to: 6,
        rect: { top: 200, bottom: 220, left: 100, right: 160 },
      };
      await settle();
      const floatLink = document.querySelector<HTMLButtonElement>(
        '.float-tb button[aria-label="Odnośnik"]',
      )!;
      expect(floatLink).not.toBeNull();
      floatLink.click();
      await settle();
      expect(session.linkDialogOpen).toBe(true);
      expect(session.selectionToolbar).toBeNull();
      session.closeLinkDialog();

      // Modal exclusion: settings, symbols, new note, confirm delete, image, and table block LinkDialog.
      session.openSettings();
      expect(session.perform("format:link")).toBe(false);
      session.closeSettings();

      session.symbolsOpen = true;
      expect(session.perform("format:link")).toBe(false);
      session.symbolsOpen = false;

      session.newNoteOpen = true;
      expect(session.perform("format:link")).toBe(false);
      session.newNoteOpen = false;

      session.pendingDelete = "a.typ";
      expect(session.perform("format:link")).toBe(false);
      session.pendingDelete = "";

      session.openTableDialog();
      expect(session.perform("format:link")).toBe(false);
      expect(session.perform("insert-image")).toBe(false);
      session.closeTableDialog();
    } finally {
      stage.unmount();
    }
  });
});

// covers: spec 0016 AC-5, AC-8, AC-17
describe("image dialog in session (spec 0016 M2)", () => {
  it("opens from perform('insert-image'), inserts markup, enforces canAttachImage on templates, and blocks modal stacking", async () => {
    api.openNote.mockResolvedValue({
      path: "a.typ",
      text: "Wstęp",
      fingerprint: { size: 6, modified: 1 },
      draft: false,
      template: false,
    });
    api.renderNote.mockResolvedValue({
      revision: 1,
      pages: [],
      diagnostics: [],
    });
    api.listNoteImages.mockResolvedValue([
      {
        relative_path: "a.assets/plot.png",
        file_name: "plot.png",
        byte_len: 1024,
        in_note_assets: true,
      },
    ]);

    const session = await start();
    expect(session.perform("insert-image")).toBe(false);
    expect(session.imageDialogOpen).toBe(false);

    await session.openNote("a.typ");
    await settle();
    const stage = render(NoteStage, { session });
    try {
      await settle();
      expect(session.canAttachImage).toBe(true);

      session.palette = "commands";
      expect(session.perform("insert-image")).toBe(true);
      expect(session.palette).toBe("closed");
      expect(session.imageDialogOpen).toBe(true);

      // Modal exclusion and Ctrl+J swallowing while open.
      expect(session.canOpenInsertDialog).toBe(false);
      expect(session.canOpenSymbols).toBe(false);
      session.openSettings();
      expect(session.settingsOpen).toBe(false);
      const ctrlJ = chord({ key: "j", code: "KeyJ", ctrlKey: true });
      session.onWindowKey(ctrlJ);
      expect(ctrlJ.defaultPrevented).toBe(true);
      expect(session.problemsOpen).toBe(false);

      // Forwarding Rust image list call uses active note key (no disk root).
      const listed = await session.listNoteImages();
      expect(api.listNoteImages).toHaveBeenCalledWith("a.typ");
      expect(listed).toHaveLength(1);

      // Inserting markup writes on its own line and closes dialog.
      session.editor!.setSelection(5);
      session.insertImage('#image("a.assets/plot.png", width: 70%)');
      expect(session.imageDialogOpen).toBe(false);
      expect(session.editor!.getText()).toBe(
        'Wstęp\n#image("a.assets/plot.png", width: 70%)',
      );

      // Rebinding insert-image and pressing it toggles ImageDialog open and closed.
      api.setKeys.mockResolvedValue(
        settings({ keys: { "insert-image": "Ctrl+Alt+I" } }),
      );
      await session.setKeys({ "insert-image": "Ctrl+Alt+I" });
      const openEv = chord({
        key: "i",
        code: "KeyI",
        ctrlKey: true,
        altKey: true,
      });
      session.onWindowKey(openEv);
      expect(openEv.defaultPrevented).toBe(true);
      expect(session.imageDialogOpen).toBe(true);
      const closeEv = chord({
        key: "i",
        code: "KeyI",
        ctrlKey: true,
        altKey: true,
      });
      session.onWindowKey(closeEv);
      expect(closeEv.defaultPrevented).toBe(true);
      expect(session.imageDialogOpen).toBe(false);

      // Template tab sets canAttachImage = false while still allowing ImageDialog to open with image_needs_note.
      const tmplTab = session.tabs[0]!;
      tmplTab.kind = "template";
      await settle();
      expect(session.canAttachImage).toBe(false);
      expect(session.perform("insert-image")).toBe(true);
      expect(session.imageDialogOpen).toBe(true);
      session.closeImageDialog();
    } finally {
      stage.unmount();
    }
  });
});

// covers: spec 0016 AC-10, AC-12, AC-17
describe("table dialog in session (spec 0016 M3)", () => {
  it("opens from perform('format:table') and runEditorFormat('table'), blocks modal stacking, and inserts in one undo step", async () => {
    api.openNote.mockResolvedValue({
      path: "t.typ",
      text: "Nagłówek",
      fingerprint: { size: 9, modified: 1 },
      draft: false,
      template: false,
    });
    api.renderNote.mockResolvedValue({
      revision: 1,
      pages: [],
      diagnostics: [],
    });

    const session = await start();
    expect(session.perform("format:table")).toBe(false);
    expect(session.tableDialogOpen).toBe(false);

    await session.openNote("t.typ");
    await settle();
    const stage = render(NoteStage, { session });
    try {
      await settle();
      session.palette = "commands";
      expect(session.perform("format:table")).toBe(true);
      expect(session.palette).toBe("closed");
      expect(session.tableDialogOpen).toBe(true);

      // Modal exclusion and Ctrl+J swallowing while open.
      expect(session.canOpenInsertDialog).toBe(false);
      expect(session.canOpenSymbols).toBe(false);
      session.openSettings();
      expect(session.settingsOpen).toBe(false);
      const ctrlJ = chord({ key: "j", code: "KeyJ", ctrlKey: true });
      session.onWindowKey(ctrlJ);
      expect(ctrlJ.defaultPrevented).toBe(true);
      expect(session.problemsOpen).toBe(false);

      const markup = "#table(\n  columns: 2,\n  [], [],\n)";
      session.editor!.setSelection(8);
      session.insertTable(markup, markup.indexOf("[]") + 1);
      expect(session.tableDialogOpen).toBe(false);
      expect(session.editor!.getText()).toBe(`Nagłówek\n\n${markup}`);

      // Single undo step reverts the table insert completely.
      session.editor!.undo();
      expect(session.editor!.getText()).toBe("Nagłówek");

      // Reopen via runEditorFormat("table") (shortcut path).
      session.runEditorFormat("table");
      expect(session.tableDialogOpen).toBe(true);
      session.closeTableDialog();
      expect(session.tableDialogOpen).toBe(false);
    } finally {
      stage.unmount();
    }
  });
});

// covers: spec 0016 AC-16, AC-20
describe("table widget flush and locale refresh in session (spec 0016 M4)", () => {
  it("flushes active table widget edits before PDF export, view switch, and save, and refreshes table locale on changeLocale", async () => {
    const initial = [
      "Wstęp",
      "#table(",
      "  columns: 2,",
      "  [a], [b],",
      ")",
    ].join("\n");
    api.openNote.mockResolvedValue({
      path: "tbl.typ",
      text: initial,
      fingerprint: { size: initial.length, modified: 1 },
      draft: false,
      template: false,
    });
    api.renderNote.mockResolvedValue({
      revision: 1,
      pages: [],
      diagnostics: [],
    });
    api.setLocale.mockResolvedValue(settings({ locale: "en" }));
    api.saveNote.mockResolvedValue({ size: 50, modified: 2 });
    const exportPdf = vi.fn().mockResolvedValue("tbl.pdf");
    (api as Record<string, unknown>).exportPdf = exportPdf;

    const session = await start(settings({ view: "rendered" }));
    await session.openNote("tbl.typ");
    await settle();
    const stage = render(NoteStage, { session });
    try {
      await settle();
      session.setView("rendered");
      await settle();
      session.editor!.setSelection(0);

      const cell = document.querySelector<HTMLInputElement>(
        '.cm-tbl-wrap input.cm-tbl-cell[data-row="0"][data-col="0"]',
      )!;
      expect(cell).not.toBeNull();

      // Unflushed dirty edit (< 250 ms) is flushed synchronously before PDF export.
      cell.focus();
      cell.value = "pdf-val";
      cell.dispatchEvent(new Event("input", { bubbles: true }));
      await session.exportPdf();
      expect(exportPdf).toHaveBeenCalledWith(
        "tbl.typ",
        expect.stringContaining("[pdf-val], [b],"),
      );

      // Locale switch updates live TableGridWidget labels via refreshTableLocale (PL -> EN -> PL).
      await session.changeLocale("en");
      await settle();
      const addRowEn = document.querySelector<HTMLButtonElement>(
        '.cm-tbl-bar button[aria-label="Add row"]',
      );
      expect(addRowEn).not.toBeNull();
      expect(
        document
          .querySelector<HTMLInputElement>(
            '.cm-tbl-wrap input.cm-tbl-cell[data-row="0"][data-col="0"]',
          )
          ?.getAttribute("aria-label"),
      ).toBe("Row 1, column 1");

      api.setLocale.mockResolvedValueOnce(settings({ locale: "pl" }));
      await session.changeLocale("pl");
      await settle();
      expect(
        document.querySelector<HTMLButtonElement>(
          '.cm-tbl-bar button[aria-label="Dodaj wiersz"]',
        ),
      ).not.toBeNull();

      // Unflushed dirty edit is flushed synchronously on saveActiveNow (Ctrl+S path).
      const cellSave = document.querySelector<HTMLInputElement>(
        '.cm-tbl-wrap input.cm-tbl-cell[data-row="0"][data-col="0"]',
      )!;
      cellSave.focus();
      cellSave.value = "save-val";
      cellSave.dispatchEvent(new Event("input", { bubbles: true }));
      await session.saveActive();
      expect(api.saveNote).toHaveBeenCalledWith(
        "tbl.typ",
        expect.stringContaining("[save-val], [b],"),
        false,
      );

      // Unflushed dirty edit is flushed synchronously on focusTabNow (tab switch).
      api.openNote.mockResolvedValueOnce({
        path: "other.typ",
        text: "= Inna",
        fingerprint: { size: 6, modified: 1 },
        draft: false,
        template: false,
      });
      await session.openNote("other.typ");
      await settle();
      const tblTab = session.tabs.find((t) => t.key === "tbl.typ")!;
      const otherTab = session.tabs.find((t) => t.key === "other.typ")!;
      await session.focusTab(tblTab.id);
      await settle();
      session.editor!.setSelection(0);
      const cellTab = document.querySelector<HTMLInputElement>(
        '.cm-tbl-wrap input.cm-tbl-cell[data-row="0"][data-col="1"]',
      )!;
      cellTab.focus();
      cellTab.value = "tab-val";
      cellTab.dispatchEvent(new Event("input", { bubbles: true }));
      await session.focusTab(otherTab.id);
      await settle();
      expect(session.tabs.find((t) => t.key === "tbl.typ")?.text).toContain(
        "[save-val], [tab-val],",
      );

      // Switch back and verify unflushed dirty edit flushes synchronously on setView.
      await session.focusTab(tblTab.id);
      await settle();
      session.editor!.setSelection(0);
      const cell2 = document.querySelector<HTMLInputElement>(
        '.cm-tbl-wrap input.cm-tbl-cell[data-row="0"][data-col="1"]',
      )!;
      cell2.focus();
      cell2.value = "view-val";
      cell2.dispatchEvent(new Event("input", { bubbles: true }));
      session.setView("source");
      await settle();
      expect(session.editor!.getText()).toContain("[save-val], [view-val],");
    } finally {
      stage.unmount();
    }
  });

  it("enables the toolbar Image button reactively after attachEditor mounts and survives unmount blur cleanly", async () => {
    api.openNote.mockResolvedValueOnce({
      path: "img.typ",
      text: "= Obrazek\n",
      fingerprint: { size: 10, modified: 1 },
      draft: false,
      template: false,
    });
    api.renderNote.mockResolvedValue({
      revision: 1,
      pages: [],
      diagnostics: [],
    });
    const session = await start(
      settings({ view: "rendered", toolbar: "full" }),
    );
    await session.openNote("img.typ");
    await settle();
    expect(session.editor).toBeUndefined();

    const stage = render(NoteStage, { session });
    try {
      await settle();
      expect(session.editor).toBeDefined();
      const imgBtn = document.querySelector<HTMLButtonElement>(
        'button[aria-label="Obraz"]',
      );
      expect(imgBtn).not.toBeNull();
      expect(imgBtn!.disabled).toBe(false);
      imgBtn!.click();
      await settle();
      expect(session.imageDialogOpen).toBe(true);
      session.closeImageDialog();
      await settle();

      // Focusing .cm-content with an active selectionToolbar and unmounting must not throw state_unsafe_mutation.
      const cmContent = document.querySelector<HTMLElement>(".cm-content")!;
      cmContent.focus();
      session.selectionToolbar = {
        anchor: 0,
        head: 5,
        from: 0,
        to: 5,
        rect: { top: 10, bottom: 30, left: 10, right: 80 },
      };
      await settle();
    } finally {
      expect(() => stage.unmount()).not.toThrow();
    }
  });
});

describe("sidebar search screen (spec 0017)", () => {
  // covers: spec 0017 AC-2, AC-4, AC-5, AC-8, AC-9, AC-10
  it("groups search hits, jumps to the matching line span, switches rendered to split, and steps across collapsed groups", async () => {
    api.openWorkspace.mockResolvedValueOnce({
      root_name: "Semestr 3",
    });
    api.listTree.mockResolvedValueOnce([
      { kind: "note", name: "wyklad.typ", path: "analiza/wyklad.typ" },
      { kind: "note", name: "lista.typ", path: "lista.typ" },
    ]);
    api.searchNotes.mockResolvedValue([
      {
        path: "analiza/wyklad.typ",
        line: 2,
        snippet: "= Całka Riemanna",
      },
      {
        path: "lista.typ",
        line: 3,
        snippet: "Oblicz całkę oznaczoną",
      },
    ]);
    api.openNote.mockImplementation(async (path: string) => ({
      path,
      text:
        path === "analiza/wyklad.typ"
          ? "Wstęp\n= Całka Riemanna\nKoniec\n"
          : "Zadanie 1\nTreść\nOblicz całkę oznaczoną\n",
      fingerprint: { size: 30, modified: 1 },
    }));
    api.renderNote.mockResolvedValue({
      revision: 1,
      pages: [],
      diagnostics: [],
    });

    const session = await start(settings({ view: "rendered" }));
    // No folder open -> focusSearch shows info toast.
    session.focusSearch();
    expect(session.toasts.at(-1)?.type).toBe("info");

    await session.openFolder();
    session.onSearchInput("całk");
    await new Promise((resolve) => setTimeout(resolve, 260));
    await settle();

    const search = session.sidebarSearch;
    expect(search).not.toBeNull();
    expect(search!.total).toBe(2);
    expect(search!.groups).toHaveLength(2);
    expect(search!.groups[0]).toMatchObject({
      path: "analiza/wyklad.typ",
      name: "wyklad.typ",
      dir: "analiza",
    });
    expect(search!.status).toBe("2 wyniki w 2 notatkach");

    // Collapse all groups, then step forward -> auto-expands target group, opens note, switches rendered -> split.
    session.toggleAllSearchGroups();
    expect(session.sidebarSearch!.allCollapsed).toBe(true);

    await session.stepSearchHit(1, false);
    await settle();
    expect(session.searchActiveIndex).toBe(0);
    expect(session.searchCollapsed).not.toContain("analiza/wyklad.typ");
    expect(session.active?.key).toBe("analiza/wyklad.typ");
    expect(session.viewMode).toBe("split");

    // Mount NoteStage and verify stepping to hit 1 selects "całk" on line 3 of lista.typ.
    const stage = render(NoteStage, { session });
    try {
      await settle();
      await session.stepSearchHit(1, false);
      await settle();
      expect(session.searchActiveIndex).toBe(1);
      expect(session.active?.key).toBe("lista.typ");
      const st = session.editor!.getState();
      expect(st.sliceDoc(st.selection.main.from, st.selection.main.to)).toBe(
        "całk",
      );

      // Stepping past the last hit wraps cleanly to index 0.
      await session.stepSearchHit(1, false);
      await settle();
      expect(session.searchActiveIndex).toBe(0);
      expect(session.active?.key).toBe("analiza/wyklad.typ");

      // Clearing search resets query, hits, activeIndex, and collapsed set.
      session.clearSearch();
      expect(session.searchQuery).toBe("");
      expect(session.sidebarSearch).toBeNull();
      expect(session.searchActiveIndex).toBe(-1);
    } finally {
      stage.unmount();
    }
  });

  // covers: spec 0017 B1 stale-results guard and rapid stepping without awaiting
  it("refuses stepping during pending debounce and advances across rapid unawaited steps", async () => {
    api.openWorkspace.mockResolvedValueOnce({
      root_name: "Semestr 3",
      notes: ["a.typ", "b.typ"],
    });
    api.openNote.mockImplementation(async (path: string) => ({
      path,
      text: path === "a.typ" ? "alpha one\n" : "alpha two\n",
      fingerprint: { size: 10, modified: 1 },
    }));
    api.searchNotes.mockResolvedValue([
      { path: "a.typ", line: 1, snippet: "alpha one" },
      { path: "b.typ", line: 1, snippet: "alpha two" },
    ]);

    const session = await start(settings());
    await session.openFolder();

    session.onSearchInput("alpha");
    // Before debounce resolves, sidebarSearch is pending and stepping is ignored.
    expect(session.sidebarSearch?.pending).toBe(true);
    expect(session.sidebarSearch?.total).toBe(0);
    await session.stepSearchHit(1, false);
    expect(session.searchActiveIndex).toBe(-1);
    expect(session.active).toBeUndefined();

    await vi.waitFor(() => {
      expect(session.sidebarSearch?.pending).toBe(false);
      expect(session.sidebarSearch?.total).toBe(2);
    });

    // Two rapid unawaited steps advance 0 -> 1 rather than opening hit 0 twice.
    const s1 = session.stepSearchHit(1, true);
    const s2 = session.stepSearchHit(1, true);
    await Promise.all([s1, s2]);
    expect(session.searchActiveIndex).toBe(1);
    expect(session.active?.key).toBe("b.typ");

    // Changing the query marks previous results stale immediately so Enter cannot step into them.
    session.onSearchInput("beta");
    expect(session.sidebarSearch?.pending).toBe(true);
    expect(session.sidebarSearch?.total).toBe(0);
    await session.stepSearchHit(1, true);
    expect(session.searchActiveIndex).toBe(-1);
  });
});

describe("recent folders (spec 0018)", () => {
  // covers: spec 0018 AC-6, AC-7, AC-8, AC-9
  it("lists recent folders in folderMenu, opens by index, skips active folder, and drops missing folder with a warning toast", async () => {
    const folders = [
      {
        index: 0,
        name: "Semestr 3",
        path: "C:/Notes/Semestr 3",
        active: true,
      },
      {
        index: 1,
        name: "Semestr 2",
        path: "C:/Notes/Semestr 2",
        active: false,
      },
    ];
    api.listRecentFolders.mockResolvedValue(folders);
    const session = await start(settings());
    await settle();

    // Top of folderMenu has Recent folders header + folder rows + separator.
    const menu = session.folderMenu;
    expect(menu[0]).toEqual({ header: "Ostatnie foldery" });
    expect(menu[1]).toMatchObject({
      label: "Semestr 3",
      icon: "folder",
      check: true,
    });
    expect(menu[2]).toMatchObject({
      label: "Semestr 2",
      icon: "folder",
      check: false,
    });
    expect(menu[3]).toEqual({ separator: true });

    // Clicking the active folder is a clean no-op.
    await session.openRecentFolder(0, "Semestr 3");
    expect(api.openRecentFolder).not.toHaveBeenCalled();

    // Clicking index 1 calls openRecentFolder(1) (never sends a path) and switches workspace.
    api.openRecentFolder.mockResolvedValueOnce({
      root_name: "Semestr 2",
      notes: ["wyklad.typ"],
    });
    api.listTree.mockResolvedValueOnce([
      { kind: "note", name: "wyklad.typ", path: "wyklad.typ" },
    ]);
    api.listRecentFolders.mockResolvedValueOnce([
      {
        index: 0,
        name: "Semestr 2",
        path: "C:/Notes/Semestr 2",
        active: true,
      },
      {
        index: 1,
        name: "Semestr 3",
        path: "C:/Notes/Semestr 3",
        active: false,
      },
    ]);
    await session.openRecentFolder(1, "Semestr 2");
    await settle();
    expect(api.openRecentFolder).toHaveBeenCalledWith(1);
    expect(session.rootName).toBe("Semestr 2");

    // Missing folder drops cleanly from the list and shows a warning toast.
    api.openRecentFolder.mockRejectedValueOnce(
      new Error("recent-folder-missing"),
    );
    api.listRecentFolders.mockResolvedValueOnce([
      {
        index: 0,
        name: "Semestr 2",
        path: "C:/Notes/Semestr 2",
        active: true,
      },
    ]);
    await session.openRecentFolder(1, "Semestr 3");
    await settle();
    expect(session.recentFolders).toHaveLength(1);
    expect(session.rootName).toBe("Semestr 2");
    expect(session.toasts.at(-1)?.type).toBe("warn");
    expect(session.toasts.at(-1)?.text).toContain("Semestr 3");
  });

  // covers: spec 0018 B2 stale index protection on rapid double-click
  it("ignores a queued duplicate click after the folder list reorders", async () => {
    api.listRecentFolders
      .mockResolvedValueOnce([
        { index: 0, name: "A", path: "C:/A", active: false },
        { index: 1, name: "B", path: "C:/B", active: false },
        { index: 2, name: "C", path: "C:/C", active: false },
      ])
      .mockResolvedValue([
        { index: 0, name: "C", path: "C:/C", active: true },
        { index: 1, name: "A", path: "C:/A", active: false },
        { index: 2, name: "B", path: "C:/B", active: false },
      ]);
    api.openRecentFolder.mockResolvedValueOnce({
      root_name: "C",
      notes: [],
    });

    const session = await start(settings());
    const p1 = session.openRecentFolder(2, "C");
    const p2 = session.openRecentFolder(2, "C");
    await Promise.all([p1, p2]);

    expect(api.openRecentFolder).toHaveBeenCalledTimes(1);
    expect(api.openRecentFolder).toHaveBeenCalledWith(2);
    expect(session.rootName).toBe("C");
  });
});

describe("duplicate and show in explorer (spec 0019)", () => {
  // covers: spec 0019 AC-6, AC-7, AC-8
  it("shows Duplicate only on notes and Show in Explorer on notes, folders, and root menu, and calls the Rust commands", async () => {
    api.openWorkspace.mockResolvedValueOnce({
      root_name: "Semestr 3",
      notes: ["Analiza/wyklad.typ"],
    });
    api.listTree.mockResolvedValue([
      {
        kind: "folder",
        name: "Analiza",
        path: "Analiza",
        children: [
          {
            kind: "note",
            name: "wyklad.typ",
            path: "Analiza/wyklad.typ",
          },
        ],
      },
    ]);

    const session = await start(settings());
    await session.openFolder();
    session.toggleFolder("Analiza");
    await settle();

    const folderRow = session.sidebarItems.find((i) => i.id === "Analiza");
    const noteRow = session.sidebarItems.find(
      (i) => i.id === "Analiza/wyklad.typ",
    );
    const folderLabels = (folderRow?.menu ?? []).map((e) =>
      "label" in e ? e.label : "sep",
    );
    const noteLabels = (noteRow?.menu ?? []).map((e) =>
      "label" in e ? e.label : "sep",
    );
    expect(folderLabels).toEqual([
      "Zmień nazwę",
      "Zmień ikonę i kolor…",
      "Pokaż w Eksploratorze",
      "sep",
      "Usuń",
    ]);
    expect(noteLabels).toEqual([
      "Zmień nazwę",
      "Duplikuj",
      "Zmień ikonę i kolor…",
      "Tagi…",
      "Pokaż w Eksploratorze",
      "sep",
      "Usuń",
    ]);

    // Root folderMenu includes Show in Explorer directly above Close folder.
    const rootLabels = session.folderMenu.map((e) =>
      "label" in e ? e.label : "header" in e ? e.header : "sep",
    );
    const revealIdx = rootLabels.indexOf("Pokaż w Eksploratorze");
    const closeIdx = rootLabels.indexOf("Zamknij folder");
    expect(revealIdx).toBeGreaterThan(-1);
    expect(closeIdx).toBe(revealIdx + 1);

    // Duplicate flushes a dirty active open tab before calling Rust duplicateNote.
    api.openNote.mockResolvedValueOnce({
      path: "Analiza/wyklad.typ",
      text: "= Stary\n",
      fingerprint: { size: 8, modified: 1 },
    });
    api.saveNote.mockResolvedValueOnce({ size: 14, modified: 2 });
    await session.openNote("Analiza/wyklad.typ");
    const stage = render(NoteStage, { session });
    try {
      await settle();
      session.editor?.insertText("Nowy ");
      const editedText = session.editor?.getText() ?? "";
      api.duplicateNote.mockResolvedValueOnce({
        path: "Analiza/wyklad-kopia.typ",
        text: editedText,
        fingerprint: { size: editedText.length, modified: 2 },
      });
      await session.duplicateNote("Analiza/wyklad.typ");
      expect(api.saveNote).toHaveBeenCalledWith(
        "Analiza/wyklad.typ",
        editedText,
        false,
      );
      expect(api.duplicateNote).toHaveBeenCalledWith("Analiza/wyklad.typ");
      expect(session.toasts.at(-1)?.type).toBe("ok");
      expect(session.toasts.at(-1)?.text).toBe("Utworzono wyklad-kopia.typ");
    } finally {
      stage.unmount();
    }

    // Show in Explorer calls revealInExplorer with relative path or "" for root.
    api.revealInExplorer.mockResolvedValue(undefined);
    await session.revealInExplorer("Analiza");
    expect(api.revealInExplorer).toHaveBeenCalledWith("Analiza");
    await session.revealInExplorer("");
    expect(api.revealInExplorer).toHaveBeenCalledWith("");

    // Reveal error surfaces as error toast.
    api.revealInExplorer.mockRejectedValueOnce(new Error("boom"));
    await session.revealInExplorer("Analiza/wyklad.typ");
    expect(session.toasts.at(-1)?.type).toBe("err");
  });

  // covers: spec 0020 AC-1, AC-3, AC-5
  it("toggles float UI style from command palette and keeps freshly unpinned panels visible", async () => {
    const base = settings();
    const session = await start(base);
    expect(session.commands.some((cmd) => cmd.id === "toggle-ui-style")).toBe(
      true,
    );

    // Toggle fixed -> float via command palette action.
    api.setSetting.mockResolvedValueOnce({ ...base, ui_style: "float" });
    session.perform("toggle-ui-style");
    await settle();
    expect(api.setSetting).toHaveBeenCalledWith({
      key: "ui_style",
      value: "float",
    });
    expect(session.uiStyle).toBe("float");
    expect(document.documentElement.dataset.ui).toBe("float");

    // Unpinning top panel sets top_autohide = true and keeps floatShowTop = true until pointer leave.
    api.setSetting.mockResolvedValueOnce({
      ...base,
      ui_style: "float",
      top_autohide: true,
    });
    await session.togglePanelPin("top");
    expect(api.setSetting).toHaveBeenCalledWith({
      key: "top_autohide",
      value: true,
    });
    expect(session.topAutohide).toBe(true);
    expect(session.floatShowTop).toBe(true);
    expect(document.documentElement.hasAttribute("data-top-auto")).toBe(true);
    expect(session.pinInfo("top").pinned).toBe(false);

    // Pinning vtb sets vtb_autohide = false and clears floatShowVtb.
    session.setFloatShow("vtb", true);
    api.setSetting.mockResolvedValueOnce({
      ...base,
      ui_style: "float",
      top_autohide: true,
      vtb_autohide: false,
    });
    await session.togglePanelPin("vtb");
    expect(api.setSetting).toHaveBeenCalledWith({
      key: "vtb_autohide",
      value: false,
    });
    expect(session.vtbAutohide).toBe(false);
    expect(session.floatShowVtb).toBe(false);
    expect(document.documentElement.hasAttribute("data-vtb-auto")).toBe(false);
    expect(session.pinInfo("vtb").pinned).toBe(true);

    // Switching back to fixed removes data-ui and resets transient reveal flags.
    api.setSetting.mockResolvedValueOnce({
      ...base,
      ui_style: "fixed",
      top_autohide: true,
      vtb_autohide: false,
    });
    await session.toggleUiStyle();
    expect(session.uiStyle).toBe("fixed");
    expect(document.documentElement.dataset.ui).toBeUndefined();
    expect(session.floatShowTop).toBe(false);
  });
});

describe("palette modes, note icons, and tags (spec 0021)", () => {
  const ROOT = "C:\\Notes\\";
  const file = (name: string, text: string) => ({
    path: `${ROOT}${name}`,
    text,
    fingerprint: { size: text.length, modified: 1 },
    draft: false,
    template: false,
  });
  const noteNode = (path: string) => ({
    name: path.split("/").pop() ?? path,
    path,
    kind: "note" as const,
    children: [],
  });
  const folderNode = (
    path: string,
    children: ReturnType<typeof noteNode>[],
  ) => ({
    name: path.split("/").pop() ?? path,
    path,
    kind: "folder" as const,
    children,
  });
  const snapshot = (
    over: Partial<MetadataSnapshot> = {},
  ): MetadataSnapshot => ({
    ...EMPTY_METADATA,
    ...over,
  });
  /** A promise the test resolves by hand, to order replies. */
  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  /** Folder C:\Notes open with a.typ (CRLF note) and b.typ in tabs, stage mounted. */
  async function inFolder(
    tree: TreeNode[] = [noteNode("a.typ"), noteNode("b.typ")],
  ) {
    const range = Range.prototype as Partial<Range>;
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();
    api.restoreSession.mockResolvedValue({
      files: [
        file("a.typ", "= Wstęp\r\ntekst\r\n== Analiza\r\nkoniec\r\n"),
        file("b.typ", "= B\n"),
      ],
      active: `${ROOT}a.typ`,
    });
    api.saveNote.mockResolvedValue(null);
    api.noteChangedOnDisk.mockResolvedValue(false);
    api.renderNote.mockRejectedValue(new Error("no render in tests"));
    api.releaseWorkspacePaths.mockImplementation(async (keys: string[]) =>
      keys.map((key) => (key.includes(":") ? key : `${ROOT}${key}`)),
    );
    api.adoptOpenPaths.mockImplementation(async (keys: string[]) =>
      keys.map((key) => (key.startsWith(ROOT) ? key.slice(ROOT.length) : key)),
    );
    api.openWorkspace.mockResolvedValue({ root_name: "Notes", notes: [] });
    api.listTree.mockResolvedValue(tree);
    api.closeWorkspace.mockResolvedValue(undefined);
    const session = await start(settings({ autosave: false }));
    const stage = render(NoteStage, { session });
    await settle();
    await session.openFolder();
    await settle();
    return { session, stage };
  }

  describe("opening and switching palette modes (AC-6)", () => {
    // covers: AC-6
    it("switches mode in place when another mode is asked for and closes on the same mode", async () => {
      const session = await start();
      session.openPaletteMode("", null);
      expect([session.paletteOpen, session.paletteMode]).toEqual([true, ""]);

      session.openPaletteMode(">", null);
      expect([session.paletteOpen, session.paletteMode]).toEqual([true, ">"]);

      session.openPaletteMode(">", null);
      expect(session.paletteOpen).toBe(false);
    });

    // covers: AC-6, AC-12, AC-15
    it("keeps a tag filter only in # mode and treats another tag as a different mode", async () => {
      const session = await start();
      session.openPaletteMode("#", "Analiza");
      expect(session.paletteTagFilter).toBe("Analiza");

      session.openPaletteMode("#", "Egzamin");
      expect([session.paletteOpen, session.paletteTagFilter]).toEqual([
        true,
        "Egzamin",
      ]);

      session.openPaletteMode(":", "Egzamin");
      expect([session.paletteMode, session.paletteTagFilter]).toEqual([
        ":",
        null,
      ]);
    });

    // covers: AC-6, AC-8
    it("maps go-to-note, the command palette, and go-to-line actions onto their modes", async () => {
      const session = await start();
      expect(session.perform("go-to-note")).toBe(true);
      expect(session.paletteMode).toBe("");
      expect(session.perform("show-palette")).toBe(true);
      expect(session.paletteMode).toBe(">");
      expect(session.perform("go-to-line")).toBe(true);
      expect(session.paletteMode).toBe(":");
      // Pressing the same shortcut again closes it.
      expect(session.perform("go-to-line")).toBe(false);
      expect(session.paletteOpen).toBe(false);
      // The older openPalette entry point still lands on the same modes.
      session.openPalette("commands");
      expect(session.paletteMode).toBe(">");
    });

    // covers: AC-6, AC-13
    it("closes an open icon picker when the palette opens", async () => {
      const session = await start();
      session.openDecoPicker("a.typ", "a.typ", false);
      expect(session.decoTarget?.path).toBe("a.typ");
      session.openPaletteMode("", null);
      expect(session.decoTarget).toBeNull();
    });
  });

  describe("the metadata snapshot (AC-1, AC-13, AC-14)", () => {
    // covers: AC-1
    it("loads metadata at start and keeps only the newest of overlapping refreshes", async () => {
      const session = await start();
      expect(api.getMetadata).toHaveBeenCalled();

      const first = deferred<MetadataSnapshot>();
      const second = deferred<MetadataSnapshot>();
      api.getMetadata
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      const a = session.refreshMetadata();
      const b = session.refreshMetadata();
      second.resolve(snapshot({ tag_defs: { Nowy: "blue" } }));
      await b;
      first.resolve(snapshot({ tag_defs: { Stary: "red" } }));
      await a;
      expect(Object.keys(session.metadata.tag_defs)).toEqual(["Nowy"]);
    });

    // covers: AC-1, AC-13
    it("lets a write reply win over a refresh that was already in flight", async () => {
      const session = await start();
      const slow = deferred<MetadataSnapshot>();
      api.getMetadata.mockReturnValueOnce(slow.promise);
      api.setItemDeco.mockResolvedValue(
        snapshot({ deco: { "a.typ": { icon: "star", color: "pink" } } }),
      );
      const refresh = session.refreshMetadata();
      await session.setItemDeco("a.typ", "star", "pink");
      slow.resolve(EMPTY_METADATA);
      await refresh;
      expect(session.metadata.deco["a.typ"]).toEqual({
        icon: "star",
        color: "pink",
      });
      expect(api.setItemDeco).toHaveBeenCalledWith("a.typ", "star", "pink");
    });

    // covers: AC-1, verify finding D3: the toast names the version number only
    it("names only the schema version when a newer metadata file refuses a write", async () => {
      const session = await start();
      api.setItemDeco.mockRejectedValueOnce(
        new Error("metadata-read-only: unsupported metadata schema version 2"),
      );
      await session.setItemDeco("a.typ", "star", null);
      const errors = session.toasts.filter((toast) => toast.type === "err");
      expect(errors.map((toast) => toast.text)).toEqual([
        m.meta_err_readonly({ version: "2" }),
      ]);
    });

    // covers: AC-1
    it("keeps the last snapshot when a refresh fails", async () => {
      const session = await start();
      api.getMetadata.mockResolvedValueOnce(
        snapshot({ tag_defs: { A: "blue" } }),
      );
      await session.refreshMetadata();
      api.getMetadata.mockRejectedValueOnce(new Error("metadata-corrupt"));
      await session.refreshMetadata();
      expect(session.metadata.tag_defs).toEqual({ A: "blue" });
      expect(session.toasts).toEqual([]);
    });

    // covers: AC-1
    it("shows the quarantine toast once, not on every quarantined reply", async () => {
      const session = await start();
      api.upsertTagDef.mockResolvedValue(
        snapshot({ quarantined: true, tag_defs: { A: "blue" } }),
      );
      await session.upsertTagDef("A", "blue");
      await session.upsertTagDef("A", "blue");
      const infos = session.toasts.filter((toast) => toast.type === "info");
      expect(infos).toHaveLength(1);
      expect(infos[0]?.text.length).toBeGreaterThan(0);
    });

    // covers: AC-5, AC-14
    it("shows an error toast and keeps the snapshot when a write is refused", async () => {
      const session = await start();
      api.getMetadata.mockResolvedValueOnce(
        snapshot({ tag_defs: { A: "blue" } }),
      );
      await session.refreshMetadata();
      api.setNoteTags.mockRejectedValueOnce(new Error("too many tags"));
      await session.setNoteTags("a.typ", ["A"]);
      expect(session.metadata.tag_defs).toEqual({ A: "blue" });
      expect(session.toasts.at(-1)?.type).toBe("err");

      api.createAndAssignTag.mockRejectedValueOnce(new Error("bad tag name"));
      expect(await session.createAndAssignTag("a.typ", "", "blue")).toBe(false);
      api.createAndAssignTag.mockResolvedValueOnce(
        snapshot({ tag_defs: { B: "green" }, tags: { "a.typ": ["B"] } }),
      );
      expect(await session.createAndAssignTag("a.typ", "B", "green")).toBe(
        true,
      );
      expect(session.metadata.tags["a.typ"]).toEqual(["B"]);
    });

    // covers: AC-14
    it("removes one tag case insensitively and sends the rest in order", async () => {
      const session = await start();
      api.getMetadata.mockResolvedValueOnce(
        snapshot({ tags: { "a.typ": ["Analiza", "Egzamin", "Fizyka"] } }),
      );
      await session.refreshMetadata();
      api.setNoteTags.mockResolvedValue(EMPTY_METADATA);
      await session.removeNoteTag("A.TYP", "egzamin");
      expect(api.setNoteTags).toHaveBeenCalledWith("A.TYP", [
        "Analiza",
        "Fizyka",
      ]);
    });

    // covers: AC-12, AC-14, AC-16
    it("clears the Start page and palette tag filters that point at a deleted tag", async () => {
      const session = await start();
      api.deleteTagDef.mockResolvedValue(EMPTY_METADATA);
      session.setStartTagFilter("Analiza");
      session.openPaletteMode("#", "Analiza");
      await session.deleteTagDef("ANALIZA");
      expect(session.startTagFilter).toBeNull();
      expect(session.paletteTagFilter).toBeNull();

      session.setStartTagFilter("Fizyka");
      await session.deleteTagDef("Analiza");
      expect(session.startTagFilter).toBe("Fizyka");
    });
  });

  describe("tab icons, the icon picker, and the tags dialog (AC-13, AC-14)", () => {
    // covers: AC-13
    it("shows the stored icon and colour on a tab, matched case insensitively", async () => {
      const { session, stage } = await inFolder();
      api.getMetadata.mockResolvedValueOnce(
        snapshot({ deco: { "A.TYP": { icon: "sigma", color: "teal" } } }),
      );
      await session.refreshMetadata();
      const tab = session.tabs.find((t) => t.key === "a.typ")!;
      expect(session.tabIcon(tab)).toBe("sigma");
      expect(session.tabIconColor(tab)).toBe("teal");
      const other = session.tabs.find((t) => t.key === "b.typ")!;
      expect([session.tabIcon(other), session.tabIconColor(other)]).toEqual([
        "note",
        "",
      ]);
      stage.unmount();
    });

    // covers: AC-13, AC-14
    it("opens the icon picker and tags dialog for a note tab with its path and label", async () => {
      const { session, stage } = await inFolder();
      const tab = session.tabs.find((t) => t.key === "a.typ")!;
      session.openDecoForTab(tab.id);
      expect(session.decoTarget).toMatchObject({ path: "a.typ", isDir: false });

      session.openPaletteMode("", null);
      expect(session.perform("manage-tags")).toBe(true);
      expect(session.tagDialogTarget?.path).toBe("a.typ");
      expect(session.paletteOpen).toBe(false);
      expect(session.decoTarget).toBeNull();

      session.closeTagDialog();
      expect(session.tagDialogTarget).toBeNull();
      stage.unmount();
    });

    // covers: AC-14
    it("does not open the tags dialog on the Start page or with no tab", async () => {
      const session = await start();
      expect(session.perform("manage-tags")).toBe(false);
      expect(session.tagDialogTarget).toBeNull();
      session.openDecoForTab(999);
      expect(session.decoTarget).toBeNull();
    });
  });

  describe("the Start page tag filter (AC-16)", () => {
    const tree = [
      folderNode("Analiza", [
        noteNode("Analiza/w1.typ"),
        noteNode("Analiza/w2.typ"),
      ]),
      noteNode("a.typ"),
      noteNode("b.typ"),
    ];
    const tagged = snapshot({
      tag_defs: { Egzamin: "red", Fizyka: "teal", Puste: "gray" },
      tags: {
        "Analiza/w2.typ": ["Egzamin"],
        // Rust always sends the defined spelling of a tag (project_snapshot).
        "a.typ": ["Egzamin", "Fizyka"],
        "C:/Other/x.typ": ["Fizyka"],
      },
      deco: { "Analiza/w2.typ": { icon: "flask", color: "green" } },
    });

    // covers: AC-16
    it("lists only tags used by workspace notes and filters every tagged workspace note", async () => {
      api.listRecentNotes.mockResolvedValue(["b.typ"]);
      const { session, stage } = await inFolder(tree);
      api.getMetadata.mockResolvedValueOnce(tagged);
      await session.refreshMetadata();

      expect(session.startTags).toEqual([
        { name: "Egzamin", color: "red", count: 2 },
        { name: "Fizyka", color: "teal", count: 1 },
      ]);
      expect(session.startRecents.map((r) => r.path)).toEqual(["b.typ"]);

      session.setStartTagFilter("EGZAMIN");
      const filtered = session.startRecents;
      expect(filtered.map((r) => r.path)).toEqual(["Analiza/w2.typ", "a.typ"]);
      expect(filtered[0]).toMatchObject({ icon: "flask", iconColor: "green" });

      session.setStartTagFilter(null);
      expect(session.startRecents.map((r) => r.path)).toEqual(["b.typ"]);
      stage.unmount();
    });

    // covers: AC-12, AC-16
    it("shows a tag on the Start page from # mode and resets the filter when the folder closes", async () => {
      const { session, stage } = await inFolder(tree);
      api.getMetadata.mockResolvedValueOnce(tagged);
      await session.refreshMetadata();
      expect(session.startVisible).toBe(false);

      session.showTagOnStart("Fizyka");
      expect(session.startTagFilter).toBe("Fizyka");
      expect(session.startVisible).toBe(true);

      await session.closeFolder();
      await settle();
      expect(session.startTagFilter).toBeNull();
      expect(session.startTags).toEqual([]);
      // With no folder open, showing a tag on Start does nothing.
      session.showTagOnStart("Fizyka");
      expect(session.startTagFilter).toBeNull();
      stage.unmount();
    });
  });

  describe("the universal palette config (AC-7, AC-10, AC-11, AC-12)", () => {
    // covers: AC-10, AC-11
    it("reads headings and the line count from the active tab buffer", async () => {
      const { session, stage } = await inFolder();
      const config = session.universalPalette;
      expect(config.hasActiveNote).toBe(true);
      expect(config.hasWorkspace).toBe(true);
      expect(config.headings.map((h) => [h.level, h.text, h.line])).toEqual([
        [1, "Wstęp", 1],
        [2, "Analiza", 3],
      ]);
      expect(config.totalLines).toBe(5);
      stage.unmount();
    });

    // covers: AC-7, AC-10
    it("has no active note, headings, or workspace on the welcome page", async () => {
      const session = await start();
      const config = session.universalPalette;
      expect(config.hasActiveNote).toBe(false);
      expect(config.hasWorkspace).toBe(false);
      expect(config.hasSearchScope).toBe(false);
      expect(config.headings).toEqual([]);
      expect(config.totalLines).toBe(1);
    });

    // covers: AC-7, verify finding D1
    it("marks only open and recent notes as recent, never an unopened draft", async () => {
      api.listGlobalRecents.mockResolvedValue([
        "C:/Notatki/wyklad.typ",
        "C:/Analiza/notatka.typ",
        "D:/Fizyka/notatka.typ",
      ]);
      api.listDrafts.mockResolvedValue([
        { name: "untitled.typ", path: "C:/Drafts/untitled.typ" },
      ]);
      const session = await start();
      const notes = session.universalPalette.notes;
      // Two recent notes of one name stay apart by their folder.
      expect(
        notes
          .filter((note) => note.recent)
          .map((note) => [note.label, note.dir]),
      ).toEqual([
        ["wyklad.typ", "Notatki"],
        ["notatka.typ", "Analiza"],
        ["notatka.typ", "Fizyka"],
      ]);
      expect(notes.map((note) => note.path)).toContain(
        "C:/Drafts/untitled.typ",
      );
    });

    // covers: AC-12
    it("counts tags in scope and in the workspace, and lists notes carrying a tag", async () => {
      const { session, stage } = await inFolder();
      api.getMetadata.mockResolvedValueOnce(
        snapshot({
          tag_defs: { Analiza: "blue", Puste: "gray" },
          tags: { "a.typ": ["Analiza"], "C:/Drafts/x.typ": ["Analiza"] },
        }),
      );
      await session.refreshMetadata();
      const config = session.universalPalette;
      expect(config.tags).toEqual([
        { name: "Analiza", color: "blue", count: 1, workspaceCount: 1 },
        { name: "Puste", color: "gray", count: 0, workspaceCount: 0 },
      ]);
      expect(config.notesForTag("analiza").map((n) => n.path)).toEqual([
        "a.typ",
      ]);
      expect(config.notesForTag("Puste")).toEqual([]);
      stage.unmount();
    });

    // covers: AC-6
    it("switches mode through onModeChange and drops the tag outside # mode", async () => {
      const session = await start();
      session.openPaletteMode("", null);
      session.universalPalette.onModeChange("#", "Analiza");
      expect([session.paletteMode, session.paletteTagFilter]).toEqual([
        "#",
        "Analiza",
      ]);
      session.universalPalette.onModeChange("", "Analiza");
      expect([session.paletteMode, session.paletteTagFilter]).toEqual([
        "",
        null,
      ]);
    });
  });

  describe("jumping, searching, and quick create (AC-7, AC-9, AC-11)", () => {
    // covers: AC-11
    it("jumps the caret to line:col in a CRLF note without landing between \\r and \\n", async () => {
      const { session, stage } = await inFolder();
      const setSelection = vi.spyOn(session.editor!, "setSelection");
      await session.jumpToLine(3, 4);
      // The tab holds "= Wstęp\ntekst\n== Analiza\n..." (LF). Line 3 starts at 14.
      expect(setSelection).toHaveBeenLastCalledWith(17, 17);
      await session.jumpToLine(2, 99);
      expect(setSelection).toHaveBeenLastCalledWith(13, 13);
      stage.unmount();
    });

    // covers: AC-9
    it("jumps to a search hit in another open tab and focuses that tab", async () => {
      const { session, stage } = await inFolder();
      await session.jumpToPaletteSearchHit("B.TYP", 1, 3);
      await settle();
      expect(session.active?.key).toBe("b.typ");
      // The tab switch can hand the jump to a freshly mounted editor, so read
      // the caret from whichever editor is live now.
      const caret = session.editor!.getState().selection.main;
      expect([caret.anchor, caret.head]).toEqual([2, 2]);
      stage.unmount();
    });

    // covers: AC-9, review finding: a nested note with the open note's name is another note
    it("opens the nested note of a hit instead of focusing a root note with the same name", async () => {
      const { session, stage } = await inFolder([
        noteNode("a.typ"),
        noteNode("b.typ"),
        folderNode("Analiza", [noteNode("Analiza/a.typ")]),
      ]);
      api.openNote.mockResolvedValue({
        ...file("Analiza/a.typ", "= Inna\nlinia\n"),
        path: "Analiza/a.typ",
      });
      const rootText = session.active?.text;
      await session.jumpToPaletteSearchHit("Analiza/a.typ", 2, 1);
      await settle();
      expect(api.openNote).toHaveBeenCalled();
      expect(session.active?.key.toLowerCase()).toBe("analiza/a.typ");
      expect(session.tabs.find((tab) => tab.key === "a.typ")?.text).toBe(
        rootText,
      );
      stage.unmount();
    });

    // covers: AC-9, review finding: a failed open never moves the caret in another note
    it("leaves the active note's caret alone when the hit's note fails to open", async () => {
      const { session, stage } = await inFolder();
      const before = session.active?.key;
      const setSelection = vi.spyOn(session.editor!, "setSelection");
      api.openNote.mockRejectedValueOnce(new Error("gone"));
      await session.jumpToPaletteSearchHit("missing.typ", 2, 3);
      await settle();
      expect(session.active?.key).toBe(before);
      expect(setSelection).not.toHaveBeenCalled();
      stage.unmount();
    });

    // covers: AC-9
    it("asks Rust with the trimmed query and the 6 / 60 caps, then merges dirty buffers", async () => {
      const { session, stage } = await inFolder();
      api.searchNotesPalette.mockResolvedValue([
        { path: "a.typ", line: 9, col: 1, snippet: "stara całka" },
        { path: "c.typ", line: 1, col: 1, snippet: "całka c" },
      ]);
      session.editor!.insertText("całka ");
      flushSync();
      const hits = await session.searchPaletteFiles("  całka ");
      expect(api.searchNotesPalette).toHaveBeenCalledWith("całka", 6, 60);
      expect(hits.map((h) => [h.path, h.line])).toEqual([
        ["a.typ", 1],
        ["c.typ", 1],
      ]);
      stage.unmount();
    });

    // covers: AC-9
    it("does not call Rust for a blank query, with no folder, or after a failed search", async () => {
      const session = await start();
      expect(await session.searchPaletteFiles("   ")).toEqual([]);
      expect(await session.searchPaletteFiles("całka")).toEqual([]);
      expect(api.searchNotesPalette).not.toHaveBeenCalled();

      const { session: open, stage } = await inFolder();
      api.searchNotesPalette.mockRejectedValueOnce(new Error("io"));
      const hits = await open.searchPaletteFiles("tekst");
      expect(hits.map((h) => [h.path, h.line])).toEqual([]);
      stage.unmount();
    });

    // covers: AC-7
    it("creates a titled note in the selected folder and opens it", async () => {
      const tree = [
        folderNode("Analiza", [noteNode("Analiza/w1.typ")]),
        noteNode("a.typ"),
      ];
      const { session, stage } = await inFolder(tree);
      session.chooseFolder("Analiza");
      api.createTitledNote.mockResolvedValue({
        path: "Analiza/calka.typ",
        text: "= Całka\n",
      });
      await session.createTitledNoteFromPalette("Całka");
      await settle();
      expect(api.createTitledNote).toHaveBeenCalledWith("Analiza", "Całka");
      expect(session.active?.key).toBe("Analiza/calka.typ");
      expect(session.active?.text).toBe("= Całka\n");
      stage.unmount();
    });

    // covers: AC-7
    it("refuses quick create with no folder and reports a failed create", async () => {
      const session = await start();
      await session.createTitledNoteFromPalette("Całka");
      expect(api.createTitledNote).not.toHaveBeenCalled();

      const { session: open, stage } = await inFolder();
      api.createTitledNote.mockRejectedValueOnce(new Error("names exhausted"));
      await open.createTitledNoteFromPalette("x");
      await settle();
      expect(open.toasts.at(-1)?.type).toBe("err");
      stage.unmount();
    });
  });
});
