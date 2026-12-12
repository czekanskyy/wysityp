import type { EditorState } from "@codemirror/state";
import { tick, untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  DraftEntry,
  FileRefs,
  MetadataSnapshot,
  NoteImageBytes,
  NoteImageEntry,
  NoteRefs,
  PackageInfo,
  PaletteSearchHit,
  RecentFolder,
  RenderDiagnostic,
  SearchHit,
  SessionRestore,
  SettingChange,
  Settings,
  SettingsFileText,
  TreeNode,
  TypstCompletion,
  WorkspaceInfo,
} from "../../bindings";
import {
  DRAFTS_UNSAVED,
  hasUnsavedDraft,
  retargetDraftTabs,
} from "../draftsFolder";
import { actionCopy } from "../actionLabels";
import {
  bindingsFor,
  folderNotes,
  formatOf,
  goToItems,
  paletteCommands,
  shortcutOf,
  shortcutRows,
  windowActionId,
} from "../actions";
import { api } from "../api";
import { formatLinkMarkup, isValidLinkUrl, type LinkContext } from "../links";
import {
  applyDocumentAccent,
  applyDocumentAutohide,
  applyDocumentTheme,
  applyDocumentUiSize,
  applyDocumentUiStyle,
  asAccent,
  asPageColor,
  asTheme,
  asToolbar,
  asUiSize,
  asUiStyle,
  resolvedDark,
  shownPageColor,
  type AppAccent,
  type AppTheme,
  type PreviewLook,
  type SettingsView,
  type StartupAppearance,
  type ToolbarMode,
  type UiSize,
  type UiStyle,
} from "../appearance";
import type { FloatPanelKind } from "../floatLayout";
import {
  createEditor,
  type EditorCaret,
  type EditorHandle,
  type EditorOptions,
  type EditorSelectionRect,
  type EditorShared,
  type SpellMenuRequest,
} from "../editor";
import { createAppEditorServices } from "../editorServices";
import {
  readEditorState,
  replaceEditorText,
  writeEditorState,
} from "../editorTabs";
import { prefsFromSettings } from "../editorPrefs";
import { pdfPaper, settingFromView, viewFromSetting } from "../editorSettings";
import { DEFAULT_RENDER_FONT, DEFAULT_SOURCE_FONT } from "../fonts";
import { applyLocale, currentLocale, type AppLocale } from "../locale";
import {
  allWorkspaceNotePaths,
  decoColorOf,
  decoUiIconOf,
  EMPTY_METADATA,
  lookupTags,
  normalizeMetaKey,
  scopedTagCounts,
  sortedDefinedTags,
  tagColorOf,
  usedScopedTags,
} from "../metadata";
import {
  countLines,
  extractHeadings,
  mergePaletteSearchHits,
  offsetFromLineCol,
  type BufferSearchSource,
  type PaletteHeading,
  type PaletteMode,
} from "../palette";
import { parentDirTrail } from "../search";
import type {
  PaletteNoteEntry,
  PaletteTagEntry,
  UniversalPaletteConfig,
} from "../ui/CommandPalette.svelte";
import type { IconId } from "../ui/icons";
import { settingsCopy } from "../settingsLabels";
import {
  autosaveWaitMs,
  createAutosaveTimer,
  diskCheckStillOpen,
  isExternalChange,
  savedTextIsCurrent,
  shouldApplySaveResult,
  shouldRunSave,
  type NoteView,
  type OpenNote,
  type SaveOrigin,
  type SavePhase,
  type SaveTicket,
} from "../noteSafety";
import { START_RECENT_LIMIT, welcomeRecents } from "../recents";
import { keysLine, type KeysPart } from "../startPage";
import { saveShown, wordForm, type SaveShown } from "../statusbar";
import {
  filterSpellIssues,
  mapByteRangesToUtf16,
  normalizeSpellWord,
  preserveReplacementCase,
} from "../spell";
import {
  clampManualZoom,
  clampProblemsHeight,
  clampSplitRatio,
  defaultPageView,
  nextZoomStep,
  PROBLEMS_DEFAULT,
  SPLIT_DEFAULT,
  type PageViewState,
  type ViewZoomState,
} from "../pageView";
import { diagnosticApplies } from "../spans";
import { loadTypstCompletions } from "../suggest";
import { loadSymbols, pushRecentSymbol, type SymbolEntry } from "../symbols";
import {
  childrenOf,
  clampSidebarWidth,
  countNotes,
  freeFolderName,
  nextTheme,
  parentOf,
  renameStem,
  renameTarget,
  SIDEBAR_START,
} from "../sidebarModel";
import {
  findLineMatchOffset,
  groupSearchHits,
  nextHitIndex,
  searchSummaryKind,
  type SearchFileGroup,
  type SearchHitItem,
} from "../search";
import {
  byteOffsetToUtf16,
  debounce,
  preloadImage,
  RenderGuard,
  svgBlobUrl,
  svgPagesEqual,
} from "../render";
import {
  ancestorFolders,
  blankTitleSelection,
  createTab,
  draftIsDisposable,
  editorText,
  fileName,
  findTabByKey,
  isAbsoluteKey,
  isBlankDraft,
  keyWasRemoved,
  moveItem,
  neighborIndex,
  notePlace,
  pathsMatch,
  previewReplaceable,
  pushClosed,
  retargetKey,
  sessionToken,
  storedEditorMatches,
  tabIsSettled,
  tabTitle,
  type TabKind,
  type TabModel,
} from "../tabs";
import { formatNoteDate, formatTodayText, greetingPart } from "../greeting";
import {
  colorEdit,
  runFormat,
  type FormatAction,
  type FormatOptions,
  type SwatchColor,
} from "../toolbarActions";
import {
  pushToast,
  removeToast,
  type Toast,
  type ToastAction,
  type ToastType,
} from "../toasts";
import { m } from "../../paraglide/messages.js";
import type {
  CommandItem,
  MenuEntry,
  NotePageColor,
  SegmentOptions,
  SidebarItem,
  SidebarRename,
  SidebarRoot,
  SidebarSearch,
} from "../ui";

export type NewChoice = {
  kind: "blank" | "shipped" | "user";
  label: string;
  stem: string;
  secondary: string;
};

/** A recent note of the open folder, as a start page card (AC-35). */
export type StartRecent = {
  path: string;
  name: string;
  where: string;
  icon: IconId;
  iconColor: string;
};

/** A template as a start page card. */
export type StartTemplate = {
  choice: NewChoice;
  title: string;
  meta: string;
  description: string;
};

export type TabDiagnostics = {
  diagnostics: RenderDiagnostic[];
  sentSource: string;
};

/** Open spell corrections menu state (spec 0015, AC-10, AC-11, AC-15). */
export type SpellMenuState = {
  id: number;
  from: number;
  to: number;
  word: string;
  at: { x: number; y: number };
  suggestions: string[];
  loading: boolean;
};

type PageCache = {
  svgs: string[];
  urls: string[];
  diagnostics: RenderDiagnostic[];
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Format actions the page finishes itself: the colour menu, the clear
 * toast, and the edits that need copy in the app language or today's date.
 */
const PAGE_FORMATS: ReadonlySet<FormatAction> = new Set<FormatAction>([
  "color",
  "clear",
  "term",
  "footnote",
  "align-center",
  "align-right",
  "date",
  "link",
  "table",
]);

/** Rust's `AlreadyExists` answer: a file or folder already has that name. */
function isNameTaken(error: unknown): boolean {
  return messageOf(error).startsWith("a file or folder already has that name");
}

/**
 * One window: the open folder, the tabs, and the single editor.
 * EditorState values stay in a plain map. A Svelte proxy would break them.
 */
/**
 * The folder a note outside the opened folder lives in, by name only: two
 * recent `notatka.typ` rows stay apart without showing a whole disk path.
 */
function looseFolderName(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length > 1 ? (parts[parts.length - 2] ?? "") : "";
}

export class Session {
  locale = $state<AppLocale>(currentLocale());
  theme = $state(asTheme("system"));
  /** The stored `page_color`. The page shows `pageColor`, after `page_follow`. */
  storedPageColor = $state(asPageColor("white"));
  pageFollow = $state(false);
  accent = $state<AppAccent>("blue");
  uiSize = $state<UiSize>("m");
  uiStyle = $state<UiStyle>("fixed");
  topAutohide = $state(false);
  sbAutohide = $state(false);
  statusAutohide = $state(false);
  vtbAutohide = $state(true);
  /** Transient reveal flags for unpinned panels in float style (spec 0020). */
  floatShowTop = $state(false);
  floatShowSb = $state(false);
  floatShowDock = $state(false);
  floatShowVtb = $state(false);
  restoreTabs = $state(true);
  /** Whether Windows is in dark mode right now. `system` follows it live. */
  systemDark = $state(false);
  sourceFont = $state(DEFAULT_SOURCE_FONT);
  renderFont = $state(DEFAULT_RENDER_FONT);
  settings = $state.raw<Settings | null>(null);
  settingsOpen = $state(false);
  settingsTrigger = $state<HTMLElement | null>(null);
  settingsError = $state("");
  /** True while the shortcut editor records a combination. The window keys wait. */
  recordingKeys = $state(false);
  /** The shortcuts in force: defaults plus the valid `keys` overrides. */
  readonly bindings = $derived(bindingsFor(this.settings?.keys));
  paletteOpen = $state(false);
  paletteMode = $state<PaletteMode>("");
  paletteTagFilter = $state<string | null>(null);
  get palette(): "closed" | "commands" | "notes" {
    if (!this.paletteOpen) return "closed";
    return this.paletteMode === ">" ? "commands" : "notes";
  }
  set palette(value: "closed" | "commands" | "notes") {
    if (value === "closed") {
      this.paletteOpen = false;
    } else if (value === "commands") {
      this.paletteMode = ">";
      this.paletteTagFilter = null;
      this.paletteOpen = true;
    } else {
      this.paletteMode = "";
      this.paletteTagFilter = null;
      this.paletteOpen = true;
    }
  }
  /** Local metadata snapshot (icons, colours, tags) projected by Rust (spec 0021). */
  metadata = $state.raw<MetadataSnapshot>(EMPTY_METADATA);
  private metadataEpoch = 0;
  private metadataQuarantineNotified = false;
  /** Currently open icon/colour picker target, or null. */
  decoTarget = $state<{
    path: string;
    name: string;
    isDir: boolean;
    anchor: HTMLElement | null;
  } | null>(null);
  /** Currently open tag manager dialog target, or null. */
  tagDialogTarget = $state<{ path: string; name: string } | null>(null);
  /** Active tag filter on the Start page, or null for Recent notes. */
  startTagFilter = $state<string | null>(null);
  shortcutsOpen = $state(false);
  rootName = $state("");
  tree = $state.raw<TreeNode[]>([]);
  openFolders = $state<string[]>([]);
  selectedFolder = $state("");
  /** The tree row being renamed in place (AC-13), or "". */
  renamingPath = $state("");
  renamingKind = $state<"folder" | "note">("note");
  renameValue = $state("");
  renameError = $state("");
  /** The top level drafts, from `list_drafts` (AC-8). */
  drafts = $state.raw<DraftEntry[]>([]);
  looseExpanded = $state(true);
  draftsExpanded = $state(true);
  pendingDelete = $state("");
  shippedStems = $state<string[]>([]);
  yourTemplates = $state<string[]>([]);
  templateFolderReady = $state(true);
  pageUrls = $state<string[]>([]);
  diagnostics = $state<RenderDiagnostic[]>([]);
  /** Messages for the shell (spec 0011, AC-31). At most four, newest last. */
  toasts = $state.raw<Toast[]>([]);
  searchQuery = $state("");
  searchHits = $state<SearchHit[]>([]);
  searchHitsQuery = $state("");
  searchTouched = $state(false);
  searchPending = $state(false);
  searchActiveIndex = $state(-1);
  searchCollapsed = $state<string[]>([]);
  recentNotes = $state<string[]>([]);
  recentPending = $state(false);
  recentError = $state("");
  /** Recently opened workspace folders, newest first (spec 0018). */
  recentFolders = $state.raw<RecentFolder[]>([]);
  /** Recent notes of the open folder, newest first (spec 0011, AC-35). */
  folderRecents = $state.raw<string[]>([]);
  /**
   * The start page covers the open tabs (AC-34). It is a view, never a tab:
   * the tabs and the active tab stay as they were. Any tab that takes focus
   * clears it.
   */
  startShown = $state(false);
  templatePending = $state(false);
  exporting = $state(false);
  viewMode = $state<NoteView>("split");
  notesExpanded = $state(true);
  sidebarCollapsed = $state(false);
  /** The sidebar width for this session only. It is never written to disk. */
  sidebarWidth = $state(SIDEBAR_START);
  /** The source/preview split ratio for this session only (spec 0012). */
  splitRatio = $state(SPLIT_DEFAULT);
  /** Page view zoom, fit, backdrop, and corner settings for this session only (spec 0012). */
  pageView = $state<PageViewState>(defaultPageView());
  /** Whether the bottom Problems panel is expanded (spec 0012, AC-19). */
  problemsOpen = $state(false);
  /** Height of the Problems panel in CSS px for this session only (spec 0012, AC-22). */
  problemsHeight = $state(PROBLEMS_DEFAULT);
  /** Per-tab diagnostics and the exact source sent to Typst (spec 0012, AC-23). */
  tabDiagnostics = $state.raw<Record<number, TabDiagnostics>>({});
  newNoteOpen = $state(false);
  /** The symbol dialog is open (spec 0013, AC-1). */
  symbolsOpen = $state(false);
  /** The link insert/edit dialog is open (spec 0016, AC-1). */
  linkDialogOpen = $state(false);
  linkContext = $state.raw<LinkContext | null>(null);
  /** The image insert dialog is open (spec 0016, AC-5). */
  imageDialogOpen = $state(false);
  /** The table insert dialog is open (spec 0016, AC-10). */
  tableDialogOpen = $state(false);
  /**
   * Recent symbol names, newest first (spec 0013, AC-13). Read from the
   * settings file at boot and replaced by each `record_recent_symbol` answer.
   */
  recentSymbols = $state.raw<string[]>([]);
  /** Counts recent symbol reads and writes, so only the newest answer lands. */
  private recentSymbolsTurn = 0;
  private typstCompletions: TypstCompletion[] = [];
  private symbolEntries: SymbolEntry[] = [];
  /** Cached references for the active tab's live buffer (spec 0014, AC-11). */
  private noteRefs: {
    tabId: number;
    path: string;
    source: string;
    refs: NoteRefs;
  } | null = null;
  private noteRefsPending: {
    tabId: number;
    path: string;
    source: string;
    turn: number;
    promise: Promise<NoteRefs | null>;
  } | null = null;
  /** Cached read-only `<label>` references for the open workspace folder. */
  private workspaceRefs: FileRefs[] = [];
  private noteRefsTurn = 0;
  private workspaceRefsTurn = 0;
  /** Session-only lowercased words ignored by the spell checker (spec 0015). */
  ignoredWords = new SvelteSet<string>();
  /** Open spell corrections menu state, or null when closed (spec 0015). */
  spellMenu = $state.raw<SpellMenuState | null>(null);
  private spellTurn = 0;
  private spellTimer: ReturnType<typeof setTimeout> | null = null;
  private spellMenuTurn = 0;
  private spellMenuLoadingTimer: ReturnType<typeof setTimeout> | null = null;
  highlight = $state(0);
  tabs = $state<TabModel[]>([]);
  activeId = $state(0);
  /** Closed note paths for Ctrl+Shift+W, newest last, at most 10 (AC-18). */
  closedTabs = $state.raw<string[]>([]);
  /** Loose tab keys whose notice was answered with Rozumiem (AC-21). */
  looseNoticeSeen = $state.raw<string[]>([]);
  /** Tabs whose last render had a Typst error (AC-15). */
  errorTabs = $state.raw<number[]>([]);
  /** The colour popover of the toolbar is open (AC-27). */
  colorMenuOpen = $state(false);
  /** The live editor's caret, for the paragraph menu label (AC-22). */
  caret = $state.raw<EditorCaret>({ line: 1, column: 1, lineText: "" });
  /** Non-empty selection in page view, driving the floating toolbar (spec 0012, AC-15). */
  selectionToolbar = $state.raw<EditorSelectionRect | null>(null);

  private pendingStartupError = "";
  private started = false;
  private nextId = 0;
  private nextToastId = 0;
  private saveSerial = 0;
  /** True while the native Save As dialog is open, so blur cannot write the draft. */
  private draftDialog = false;
  private saveChain: Promise<void> = Promise.resolve();
  private gate: Promise<void> = Promise.resolve();
  private renameBusy = false;
  private newNoteFolder: string | null = null;
  private pendingJump: { anchor: number; head: number } | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | undefined;
  // EditorState breaks if a Svelte proxy wraps it. The page cache and the
  // leave set are not read by the template; the visible fields are $state.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  private readonly editorStates = new Map<number, EditorState>();
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  private readonly pages = new Map<number, PageCache>();
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  private readonly leaveApproved = new Set<number>();
  private readonly guard = new RenderGuard();
  private readonly autosave = createAutosaveTimer(() =>
    autosaveWaitMs(this.settings?.autosave_delay ?? 1),
  );
  private readonly editorShared: EditorShared = {
    notePath: "",
    pageColor: "white",
    services: createAppEditorServices(),
    suggest: {
      getCompletions: () => this.typstCompletions,
      getSymbols: () => this.symbolEntries,
      getRecentSymbols: () => this.recentSymbols,
      getLocale: () => this.locale,
      getNoteRefs: () => {
        const active = this.active;
        if (!active || !this.noteRefs) return null;
        return this.noteRefs.tabId === active.id &&
          this.noteRefs.path === this.noteRefPathOf(active)
          ? { source: this.noteRefs.source, refs: this.noteRefs.refs }
          : null;
      },
      getWorkspaceRefs: () => this.workspaceRefs,
      ensureLoaded: () => this.ensureSuggestLoaded(),
      refreshNoteRefs: (source) => this.refreshNoteRefs(source),
      onSymbolAccepted: (name) => {
        this.recordRecentSymbol(name);
      },
    },
    onNotice: (message) => {
      this.notify("err", message);
    },
    onFormat: (action) => {
      if (!PAGE_FORMATS.has(action)) return false;
      this.runEditorFormat(action);
      return true;
    },
    onCaret: (caret) => {
      const now = this.caret;
      if (
        now.line === caret.line &&
        now.column === caret.column &&
        now.lineText === caret.lineText
      ) {
        return;
      }
      this.caret = caret;
    },
    onSelection: (selection) => {
      if (this.viewMode !== "rendered" || this.spellMenu !== null) {
        if (this.selectionToolbar !== null) this.selectionToolbar = null;
        return;
      }
      if (this.selectionToolbar === selection) return;
      this.selectionToolbar = selection;
    },
    onSpellMenu: (request) => {
      this.openSpellMenu(request);
    },
    onSpellScroll: () => {
      this.closeSpellMenu(false);
    },
  };
  private readonly scheduleRender: () => void;
  private readonly scheduleSearch: () => void;
  private readonly scheduleNoteRefs: () => void;
  editor = $state.raw<EditorHandle | undefined>(undefined);
  /**
   * The tab whose document the live editor holds, or 0. A plain field, not
   * $state: an effect teardown reads $state as it was before the flush, so
   * only this field can tell the teardown the editor already moved on.
   */
  private editorTabId = 0;
  readonly attachEditor = (node: HTMLDivElement): (() => void) => {
    // Rebuild the editor when the active tab changes, and for no other reason.
    // Setup and teardown both read and write the tab list (they snapshot the
    // text), so tracking it here would re-run this attachment forever
    // (Svelte: effect_update_depth_exceeded). Fonts, page colour, and view
    // are applied to the live editor by their own setters.
    void this.activeId;
    return untrack(() => this.editorAttachment(node));
  };

  constructor(startup: StartupAppearance) {
    this.theme = startup.theme;
    this.storedPageColor = startup.pageColor;
    this.pageFollow = startup.pageFollow;
    this.accent = startup.accent;
    this.uiSize = startup.uiSize;
    this.uiStyle =
      startup.uiStyle ?? asUiStyle(startup.settings?.ui_style ?? "fixed");
    this.topAutohide =
      startup.autohide?.top ?? startup.settings?.top_autohide ?? false;
    this.sbAutohide =
      startup.autohide?.sb ?? startup.settings?.sb_autohide ?? false;
    this.statusAutohide =
      startup.autohide?.status ?? startup.settings?.status_autohide ?? false;
    this.vtbAutohide =
      startup.autohide?.vtb ?? startup.settings?.vtb_autohide ?? true;
    this.restoreTabs = startup.restoreTabs;
    this.settings = startup.settings;
    this.viewMode = viewFromSetting(startup.settings?.view);
    this.systemDark = systemPrefersDark();
    this.sourceFont = startup.sourceFont || DEFAULT_SOURCE_FONT;
    this.renderFont = startup.renderFont || DEFAULT_RENDER_FONT;
    this.pendingStartupError = startup.error;
    this.scheduleRender = debounce(() => void this.runRender(), 350);
    this.scheduleSearch = debounce(() => this.runSearch(), 200);
    this.scheduleNoteRefs = debounce(() => void this.refreshNoteRefs(), 300);
    this.watchStartup();
  }

  /** The page colour on screen: `page_follow` and the resolved theme, else `page_color`. */
  get pageColor(): NotePageColor {
    return shownPageColor(
      this.storedPageColor,
      this.pageFollow,
      resolvedDark(this.theme, this.systemDark),
    );
  }

  get settingsCopy() {
    void this.locale;
    return settingsCopy();
  }

  get settingsView(): SettingsView {
    return {
      locale: this.locale,
      theme: this.theme,
      accent: this.accent,
      uiSize: this.uiSize,
      uiStyle: this.uiStyle,
      topAutohide: this.topAutohide,
      sbAutohide: this.sbAutohide,
      statusAutohide: this.statusAutohide,
      vtbAutohide: this.vtbAutohide,
      pageColor: this.storedPageColor,
      pageFollow: this.pageFollow,
      shownPage: this.pageColor,
      restoreTabs: this.restoreTabs,
      sourceFont: this.sourceFont,
      renderFont: this.renderFont,
      systemDark: this.systemDark,
      prefs: prefsFromSettings(this.settings),
      startView: viewFromSetting(this.settings?.view),
      autosave: this.settings?.autosave ?? true,
      autosaveDelay: this.settings?.autosave_delay ?? 1,
      packagesOnline: this.settings?.packages_online ?? true,
      pdf: {
        paper: pdfPaper(this.settings?.pdf_paper),
        marginCm: this.settings?.pdf_margin ?? 2.5,
        numbers: this.settings?.pdf_numbers ?? true,
        open: this.settings?.pdf_open ?? false,
      },
      draftsDir: this.settings?.drafts_dir_in_use ?? "",
      typstVersion: this.settings?.typst_version ?? "",
      previewTabs: this.previewTabsOn,
      toolbar: this.toolbarMode,
      statusBar: this.statusBarOn,
    };
  }

  /** `preview_tabs`, true when the setting is missing. */
  get previewTabsOn(): boolean {
    return this.settings?.preview_tabs ?? true;
  }

  get toolbarMode(): ToolbarMode {
    return asToolbar(this.settings?.toolbar);
  }

  get previewLook(): PreviewLook {
    const prefs = prefsFromSettings(this.settings);
    return {
      sourceFont: this.sourceFont,
      renderFont: this.renderFont,
      sourceSize: prefs.sourceSize,
      ligatures: prefs.ligatures,
      lineNumbers: prefs.lineNumbers,
      renderSize: prefs.renderSize,
      lineHeight: prefs.lineHeight,
      align: prefs.align,
    };
  }

  get active(): TabModel | undefined {
    return this.tabs.find((tab) => tab.id === this.activeId);
  }

  get labels() {
    void this.locale;
    return {
      appName: m.app_name(),
      openFolder: m.open_folder(),
      openFolderShort: m.open_folder_short(),
      openNote: m.open_note(),
      createSample: m.create_sample(),
      saveNote: m.save_note(),
      language: m.language(),
      noFolder: m.no_folder(),
      editor: m.editor_label(),
      preview: m.preview_label(),
      diagnostics: m.diagnostics_label(),
      noDiagnostics: m.no_diagnostics(),
      saved: m.saved(),
      saveFailed: m.save_failed(),
      exportPdf: m.export_pdf(),
      exportingPdf: m.exporting_pdf(),
      exportedPdf: m.exported_pdf(),
      exportFailed: m.export_failed(),
      openFailed: m.open_failed(),
      renderFailed: m.render_failed(),
      workspaceReady: m.workspace_ready(),
      clickNote: m.click_note(),
      lastGoodKept: m.last_good_kept(),
      newNote: m.new_note(),
      blankNote: m.blank_note(),
      newFolder: m.new_folder(),
      nameLabel: m.name_label(),
      createHere: m.create_here(),
      renameOrMove: m.rename_or_move(),
      newPath: m.new_path(),
      applyPath: m.apply_path(),
      delete: m.delete(),
      confirmDelete: m.confirm_delete(),
      cancel: m.cancel(),
      expandFolder: m.expand_folder(),
      collapseFolder: m.collapse_folder(),
      moveHint: m.move_hint(),
      actionFailed: m.action_failed(),
      clearPlace: m.clear_place(),
      searchLabel: m.search_label(),
      searchPlaceholder: m.search_placeholder(),
      searchEmpty: m.search_empty(),
      searchFailed: m.search_failed(),
      searchSearching: m.search_searching(),
      viewSwitch: m.view_switch(),
      viewSource: m.view_source(),
      viewRendered: m.view_rendered(),
      viewSplit: m.view_split(),
      conflictBody: m.conflict_body(),
      reloadDisk: m.reload_disk(),
      reloadWarning: m.reload_warning(),
      reloadConfirm: m.reload_confirm(),
      overwriteDisk: m.overwrite_disk(),
      saveFailedBody: m.save_failed_body(),
      retrySave: m.retry_save(),
      leaveWithoutSaving: m.leave_without_saving(),
      recentNotes: m.recent_notes(),
      recentEmpty: m.recent_empty(),
      recentLoading: m.recent_loading(),
      recentFailed: m.recent_failed(),
      welcomeRecent: m.welcome_recent(),
      untitled: m.untitled(),
      newNoteHint: m.new_note_hint(),
      tabClose: m.tab_close(),
      sidebarCollapse: m.sidebar_collapse(),
      sidebarExpand: m.sidebar_expand(),
      templateLecture: m.template_lecture(),
      templateProblemSet: m.template_problem_set(),
      templateLab: m.template_lab(),
      templateDefinitions: m.template_definitions(),
      templateProof: m.template_proof(),
      templateExample: m.template_example(),
      templateReview: m.template_review(),
      templateReading: m.template_reading(),
      templateProject: m.template_project(),
      templateFormulas: m.template_formulas(),
      templateGroupShipped: m.template_group_shipped(),
      templateGroupYours: m.template_group_yours(),
      templateFolderUnavailable: m.template_folder_unavailable(),
      templateNamesExhausted: m.template_names_exhausted(),
      noteNamesExhausted: m.note_names_exhausted(),
      draftNamesExhausted: m.draft_names_exhausted(),
      imageRefused: m.image_refused(),
      pdfNeedsNote: m.pdf_needs_note(),
      templateStartNote: m.template_start_note(),
      templateMakeCopy: m.template_make_copy(),
      templateEditFile: m.template_edit_file(),
      templateCreated: m.template_created(),
      templateFailed: m.template_failed(),
      notesHeading: m.notes_heading(),
      rowMenu: m.row_menu(),
      settingsLabel: m.settings_label(),
      toastClose: m.toast_close(),
      dialogClose: m.dlg_close(),
    };
  }

  get actionCopy() {
    void this.locale;
    return actionCopy();
  }

  get commands(): CommandItem[] {
    const copy = this.actionCopy;
    const items = paletteCommands(copy.labels, copy.groups, this.bindings);
    // Zamknij folder is offered only while a folder is open.
    return this.rootName
      ? items
      : items.filter((item) => item.id !== "close-folder");
  }

  get goCommands(): CommandItem[] {
    const copy = this.actionCopy;
    return goToItems(
      this.tabs.map((tab) => ({
        id: tab.id,
        title: tab.title,
        key: tab.key,
      })),
      this.recentNotes,
      folderNotes(this.tree),
      copy.goGroups,
    );
  }

  get shortcutEntries() {
    const copy = this.actionCopy;
    return shortcutRows(this.bindings).map((row) => ({
      id: row.id,
      label: copy.labels[row.labelKey],
      group: copy.groups[row.group],
      shortcut: row.shortcut,
      mark: row.mark,
    }));
  }

  /** The shortcut an action has now, as `Kbd` pieces. Empty when none. */
  shortcutFor(id: string): string[] {
    return shortcutOf(id, this.bindings);
  }

  get viewOptions(): SegmentOptions {
    return [
      { value: "source", label: this.labels.viewSource },
      { value: "split", label: this.labels.viewSplit },
      { value: "rendered", label: this.labels.viewRendered },
    ];
  }

  get pageViewCopy() {
    void this.locale;
    return {
      splitResizeLabel: m.split_resize_label(),
      splitResizeTitle: m.split_resize_title(),
      toolbarLabel: m.pv_toolbar_label(),
      fitWidth: m.pv_fit_width(),
      fitPage: m.pv_fit_page(),
      zoomIn: m.pv_zoom_in(),
      zoomOut: m.pv_zoom_out(),
      zoomMenu: m.pv_zoom_menu(),
      outside: m.pv_outside(),
      round: m.pv_round(),
      pageOf: (current: number, total: number) =>
        m.pv_page_of({ current, total }),
    };
  }

  get selectionToolbarCopy() {
    void this.locale;
    return {
      label: m.float_tb_label(),
      editSource: m.float_tb_edit_source(),
      bold: m.bold(),
      italic: m.italic(),
      underline: m.underline(),
      highlight: m.fmt_highlight(),
      code: m.inline_code(),
      inlineMath: m.inline_math(),
      link: m.insert_link(),
    };
  }

  get spellMenuCopy() {
    void this.locale;
    return {
      label: m.spell_menu_label(),
      loading: m.spell_loading(),
      noSuggestions: m.spell_no_suggestions(),
      addToDictionary: m.spell_add_dict(),
      ignoreInSession: m.spell_ignore_session(),
    };
  }

  /** The brand mark: the first letter of the app name, whatever folder is open (AC-5). */
  get brandMark(): string {
    return Array.from(this.labels.appName)[0] ?? "";
  }

  /** What the status bar shows for save: a conflict or failed save wins (AC-29). */
  get statusSave(): SaveShown {
    return saveShown(this.active);
  }

  /** The status bar's strings, in the current language (AC-29). */
  get statusCopy() {
    void this.locale;
    const locale = this.locale;
    return {
      saved: m.st_saved(),
      unsaved: m.st_unsaved(),
      saving: m.st_saving(),
      conflict: m.st_conflict(),
      failed: m.st_failed(),
      saveNow: m.st_save_now(),
      copyPath: m.st_copy_path(),
      clean: m.st_clean(),
      pbExpand: m.pb_expand(),
      pbCollapse: m.pb_collapse(),
      caret: (line: number, column: number) => m.st_caret({ line, column }),
      words: (count: number) => {
        const form = wordForm(count, locale);
        if (form === "one") return m.st_words_one({ count });
        if (form === "few") return m.st_words_few({ count });
        return m.st_words_many({ count });
      },
      typst: (version: string) => m.st_typst({ version }),
      errors: (count: number) => {
        const form = wordForm(count, locale);
        if (form === "one") return m.st_errors_one({ count });
        if (form === "few") return m.st_errors_few({ count });
        return m.st_errors_many({ count });
      },
      warnings: (count: number) => {
        const form = wordForm(count, locale);
        if (form === "one") return m.st_warnings_one({ count });
        if (form === "few") return m.st_warnings_few({ count });
        return m.st_warnings_many({ count });
      },
    };
  }

  /** The path the status bar shows for the open note, or "" for a template. */
  get statusPath(): string {
    const tab = this.active;
    if (!tab) return "";
    return tab.kind === "template" ? this.tabLabel(tab) : tab.key;
  }

  get problemsCopy() {
    void this.locale;
    return {
      title: m.pb_title(),
      close: m.pb_close(),
      resizeLabel: m.pb_resize_label(),
      resizeTitle: m.pb_resize_title(),
      scope: (count: number) => m.pb_scope({ count }),
      emptyOpen: m.pb_empty_open(),
      emptyNone: m.pb_empty_none(),
      caret: (line: number, column: number) => m.st_caret({ line, column }),
    };
  }

  get errorBoxCopy() {
    void this.locale;
    return {
      location: (line: number, column: number) =>
        m.diag_location({ line, column }),
      reassurance: m.diag_reassurance(),
      go: m.diag_go(),
    };
  }

  /** Aggregate errors and warnings across all open tabs (spec 0012, AC-20). */
  get diagnosticCounts(): { errors: number; warnings: number } {
    let errors = 0;
    let warnings = 0;
    for (const tab of this.tabs) {
      const entry = this.tabDiagnostics[tab.id];
      const items =
        entry !== undefined
          ? entry.diagnostics
          : tab.id === this.activeId
            ? this.diagnostics
            : [];
      for (const item of items) {
        if (item.severity === "error") errors += 1;
        else warnings += 1;
      }
    }
    return { errors, warnings };
  }

  /** `status_bar`, true when the setting is missing (AC-30). */
  get statusBarOn(): boolean {
    return this.settings?.status_bar ?? true;
  }

  get savePhase(): SavePhase {
    return this.active?.savePhase ?? "saved";
  }

  get hasError(): boolean {
    return this.diagnostics.some((item) => item.severity === "error");
  }

  get welcomeItems(): string[] {
    return welcomeRecents(this.recentNotes);
  }

  /**
   * The start page (folder open) or the welcome page (no folder) fills `main`
   * instead of the note stage: no tab is active, or the student asked for it
   * over the open tabs (AC-34, AC-36).
   */
  get startVisible(): boolean {
    return !this.active || this.startShown;
  }

  /** Tags used by workspace notes, for the Start page filter strip (spec 0021). */
  get startTags() {
    if (!this.rootName) return [];
    const workspacePaths = allWorkspaceNotePaths(this.tree);
    return usedScopedTags(this.metadata, workspacePaths, this.locale);
  }

  /** Set or clear the Start page tag filter. */
  setStartTagFilter(tag: string | null): void {
    this.startTagFilter = tag;
  }

  /** Jump to Start page filtered by `tag` (used by `#` palette mode). */
  showTagOnStart(tag: string): void {
    if (!this.rootName) return;
    this.startTagFilter = tag;
    this.startShown = true;
  }

  /** Recent notes of this folder, or all workspace notes matching `startTagFilter`. */
  get startRecents(): StartRecent[] {
    const filter = this.startTagFilter;
    const paths = filter
      ? allWorkspaceNotePaths(this.tree).filter((path) =>
          lookupTags(this.metadata, path).some(
            (t) => t.toLowerCase() === filter.toLowerCase(),
          ),
        )
      : this.folderRecents.slice(0, START_RECENT_LIMIT);
    return paths.map((path) => ({
      path,
      name: fileName(path),
      where: notePlace(path, this.rootName),
      icon: decoUiIconOf(this.metadata, path, "note"),
      iconColor: decoColorOf(this.metadata, path),
    }));
  }

  /** The shipped templates, then the student's own, as start page cards. */
  get startTemplates(): StartTemplate[] {
    const labels = this.labels;
    return this.choices
      .filter((choice) => choice.kind !== "blank")
      .map((choice) => ({
        choice,
        title: choice.label,
        meta:
          choice.kind === "shipped"
            ? labels.templateGroupShipped
            : labels.templateGroupYours,
        description:
          choice.kind === "shipped" ? this.shippedBody(choice.stem) : "",
      }));
  }

  /** The words of the start page. The greeting follows the hour of the day. */
  get startCopy() {
    void this.locale;
    // A plain read of the clock for this render, never kept as state.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const now = new Date();
    return {
      eyebrow: `${formatNoteDate(now, this.locale)} · ${this.rootName}`,
      greeting:
        greetingPart(now) === "day"
          ? m.home_greeting_day()
          : m.home_greeting_evening(),
      newNote: m.new_note(),
      openOther: m.home_open_other(),
      openFile: m.menu_open_file(),
      templates: m.home_templates(),
      recent: m.home_recent(),
      recentEmpty: m.home_recent_empty(),
      more: m.home_card_more(),
      back: m.home_back(),
      backTitle: m.home_back_title(),
      loading: m.recent_loading(),
      tagsLabel: m.home_tags_label(),
      tagAll: m.home_tag_all(),
      tagFiltered: (tag: string) => m.home_tag_filtered({ tag }),
      tagEmpty: (tag: string) => m.home_tag_empty({ tag }),
    };
  }

  /** The words of the welcome page. */
  get welcomeCopy() {
    void this.locale;
    return {
      appName: m.app_name(),
      line: m.welcome_line(),
      newNote: m.new_note(),
      openNote: m.welcome_open_note(),
      openFolder: m.sb_open_folder(),
      recent: m.welcome_recent(),
      empty: m.recent_empty(),
      loading: m.recent_loading(),
      back: m.home_back(),
      backTitle: m.home_back_title(),
    };
  }

  /** The footer line of the welcome page, with its shortcuts as key parts. */
  get welcomeKeys(): KeysPart[] {
    void this.locale;
    const template = m.welcome_keys({
      palette: "<0>",
      sheet: "<1>",
      settings: "<2>",
    });
    return keysLine(template, [
      this.shortcutFor("show-palette"),
      this.shortcutFor("show-shortcuts"),
      this.shortcutFor("settings"),
    ]);
  }

  private shippedBody(stem: string): string {
    switch (stem) {
      case "lecture":
        return m.template_lecture_body();
      case "problem-set":
        return m.template_problem_set_body();
      case "lab":
        return m.template_lab_body();
      case "definitions":
        return m.template_definitions_body();
      case "proof":
        return m.template_proof_body();
      case "example":
        return m.template_example_body();
      case "review":
        return m.template_review_body();
      case "reading":
        return m.template_reading_body();
      case "project":
        return m.template_project_body();
      case "formulas":
        return m.template_formulas_body();
      default:
        return "";
    }
  }

  /** The start page button and `show-start`: show the page, or go back (AC-34). */
  toggleStart(): void {
    if (!this.active) return;
    if (this.startShown) this.backToTabs();
    else this.showStart();
  }

  /** Cover the tabs with the start page. The tabs and the active tab stay. */
  showStart(): void {
    if (!this.active) return;
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    this.colorMenuOpen = false;
    this.startShown = true;
  }

  /** Wróć do kart and Esc: the last active tab shows again, caret and all. */
  backToTabs(): void {
    this.startShown = false;
  }

  /** A start page card menu: Otwórz, Pokaż w drzewie, Kopiuj ścieżkę, Usuń. */
  startCardMenu(path: string): MenuEntry[] {
    void this.locale;
    return [
      {
        label: m.menu_open(),
        icon: "note",
        onclick: () => void this.openNote(path),
      },
      {
        label: m.menu_reveal(),
        icon: "reveal",
        onclick: () => this.revealNote(path),
      },
      {
        label: m.menu_copy_path(),
        icon: "copy",
        onclick: () => void this.copyNotePath(path),
      },
      { separator: true },
      {
        label: this.labels.delete,
        icon: "delete",
        danger: true,
        onclick: () => this.askDelete(path),
      },
    ];
  }

  /** A template card of the start page makes a note from that template. */
  startFromTemplate(choice: NewChoice): Promise<void> {
    if (choice.kind === "blank") return Promise.resolve();
    return this.run(() => this.createFromTemplate(choice.kind, choice.stem));
  }

  /** The start page rereads the templates and the folder's recent notes. */
  refreshStart(): Promise<void> {
    return this.run(async () => {
      await this.refreshTemplates();
      await this.refreshFolderRecents();
    });
  }

  get choices(): NewChoice[] {
    const labels = this.labels;
    const shipped = this.shippedStems.map((stem) => ({
      kind: "shipped" as const,
      label: this.shippedTitle(stem),
      stem,
      secondary: labels.templateMakeCopy,
    }));
    const yours = this.yourTemplates.map((name) => ({
      kind: "user" as const,
      label: name,
      stem: name,
      secondary: labels.templateEditFile,
    }));
    return [
      { kind: "blank", label: labels.blankNote, stem: "", secondary: "" },
      ...shipped,
      ...yours,
    ];
  }

  /** The title of the delete confirm dialog: the name of the row being deleted. */
  get deleteTitle(): string {
    void this.locale;
    const name = this.pendingDelete.split(/[\\/]/).filter(Boolean).pop() ?? "";
    return m.confirm_delete_title({ name });
  }

  /** Show a toast and return its id. A repeat of a visible toast restarts it. */
  notify(type: ToastType, text: string, action?: ToastAction): number {
    this.nextToastId += 1;
    const id = this.nextToastId;
    this.toasts = pushToast(this.toasts, { id, type, text, action });
    return id;
  }

  dismissToast(id: number): void {
    this.toasts = removeToast(this.toasts, id);
  }

  /** The rows of every root section, flat, in tree order (spec 0011, AC-7; spec 0021, AC-13). */
  get sidebarItems(): SidebarItem[] {
    const rows: SidebarItem[] = [];
    const walk = (nodes: TreeNode[], level: number) => {
      for (const node of nodes) {
        const isFolder = node.kind === "folder";
        const expanded = isFolder && this.openFolders.includes(node.path);
        const kind = isFolder ? "folder" : "note";
        rows.push({
          id: node.path,
          metaPath: node.path,
          sectionId: "folder",
          label: node.name,
          title: node.path,
          level,
          kind,
          icon: decoUiIconOf(this.metadata, node.path, kind, expanded),
          iconColor: decoColorOf(this.metadata, node.path),
          expanded: isFolder ? expanded : undefined,
          selected: isFolder && this.selectedFolder === node.path,
          current: !isFolder && this.tabIsCurrent(node.path),
          unsaved: !isFolder && this.tabIsDirty(node.path),
          conflict: !isFolder && this.tabHasConflict(node.path),
          count: isFolder ? countNotes(node.children) : undefined,
          renamable: true,
          ...this.entryMenu(node.path, node.name, kind),
        });
        if (isFolder && expanded) walk(node.children, level + 1);
      }
    };
    if (this.rootName) walk(this.tree, 1);
    // Loose files and drafts have no rename/delete in the tree (AC-8),
    // but expose compact icon/colour & tags menus (spec 0021, AC-13).
    for (const tab of this.looseTabs) {
      const rowId = `loose:${tab.id}`;
      const name = fileName(tab.key);
      rows.push({
        id: rowId,
        metaPath: tab.key,
        sectionId: "loose",
        label: name,
        title: tab.key,
        level: 1,
        kind: "note",
        icon: decoUiIconOf(this.metadata, tab.key, "note"),
        iconColor: decoColorOf(this.metadata, tab.key),
        current: tab.id === this.activeId,
        unsaved: tab.dirty || tab.conflict || tab.savePhase !== "saved",
        conflict: tab.conflict,
        ...this.compactNoteMenu(rowId, tab.key, name),
      });
    }
    for (const draft of this.drafts) {
      const rowId = `draft:${draft.path}`;
      rows.push({
        id: rowId,
        metaPath: draft.path,
        sectionId: "drafts",
        label: draft.name,
        title: draft.path,
        level: 1,
        kind: "note",
        icon: decoUiIconOf(this.metadata, draft.path, "note"),
        iconColor: decoColorOf(this.metadata, draft.path),
        current: this.tabIsCurrent(draft.path),
        unsaved: this.tabIsDirty(draft.path),
        conflict: this.tabHasConflict(draft.path),
        ...this.compactNoteMenu(rowId, draft.path, draft.name),
      });
    }
    return rows;
  }

  /** Note tabs of files outside the opened folder (Luźne pliki, AC-8). */
  private get looseTabs(): TabModel[] {
    return this.tabs.filter(
      (tab) => tab.kind === "note" && isAbsoluteKey(tab.key),
    );
  }

  /** The root sections of the sidebar body: folder, Luźne pliki, Szkice. */
  get sidebarRoots(): SidebarRoot[] {
    void this.locale;
    const roots: SidebarRoot[] = [];
    if (this.rootName) roots.push(this.folderRoot);
    const loose = this.looseTabs;
    if (loose.length > 0) {
      roots.push({
        id: "loose",
        name: m.sb_loose(),
        title: m.sb_loose_title(),
        count: loose.length,
        expanded: this.looseExpanded,
        onToggle: () => {
          this.looseExpanded = !this.looseExpanded;
        },
      });
    }
    if (this.drafts.length > 0) {
      roots.push({
        id: "drafts",
        name: m.sb_drafts(),
        title: this.settings?.drafts_dir_in_use || m.sb_drafts(),
        count: this.drafts.length,
        expanded: this.draftsExpanded,
        onToggle: () => {
          this.draftsExpanded = !this.draftsExpanded;
        },
      });
    }
    return roots;
  }

  private get folderRoot(): SidebarRoot {
    const labels = this.labels;
    return {
      id: "folder",
      name: this.rootName,
      title: this.rootName,
      count: countNotes(this.tree),
      expanded: this.notesExpanded,
      onToggle: () => {
        this.notesExpanded = !this.notesExpanded;
      },
      actions: [
        {
          label: labels.newNote,
          icon: "plus",
          onclick: () => void this.requestNewNote(""),
        },
        {
          label: labels.newFolder,
          icon: "folderPlus",
          onclick: () => void this.newFolder(""),
        },
        {
          label: m.sb_collapse_all(),
          icon: "chevronUp",
          onclick: () => this.collapseAll(),
        },
      ],
      menu: { label: m.sb_folder_more(), entries: this.folderMenu },
      empty: m.sb_folder_empty(),
    };
  }

  /** The inline rename the sidebar draws in a tree row (AC-13), or null. */
  get sidebarRename(): SidebarRename | null {
    if (!this.renamingPath) return null;
    void this.locale;
    return {
      id: this.renamingPath,
      value: this.renameValue,
      error: this.renameError,
      label: m.menu_rename(),
      onInput: (value) => {
        this.renameValue = value;
        this.renameError = "";
      },
      onCommit: () => void this.applyRename(),
      onCancel: () => this.cancelRename(),
    };
  }

  /** The folder menu (spec 0011 AC-6 & AC-40, spec 0018 AC-7). */
  get folderMenu(): MenuEntry[] {
    void this.locale;
    const labels = this.labels;
    const recentEntries: MenuEntry[] =
      this.recentFolders.length > 0
        ? [
            { header: m.recent_folders_head() },
            ...this.recentFolders.map((folder) => ({
              label: folder.name,
              icon: "folder" as const,
              check: folder.active,
              onclick: () =>
                void this.openRecentFolder(folder.index, folder.name),
            })),
            { separator: true as const },
          ]
        : [];
    return [
      ...recentEntries,
      {
        label: labels.newNote,
        icon: "plus",
        onclick: () => void this.requestNewNote(""),
      },
      {
        label: labels.newFolder,
        icon: "folderPlus",
        onclick: () => void this.newFolder(""),
      },
      {
        label: m.menu_collapse_all(),
        icon: "chevronUp",
        onclick: () => this.collapseAll(),
      },
      { separator: true },
      {
        label: m.sb_open_folder(),
        icon: "openFolder",
        onclick: () => void this.openFolder(),
      },
      {
        label: m.menu_open_file(),
        icon: "note",
        onclick: () => void this.openLoose(),
      },
      {
        label: labels.createSample,
        icon: "note",
        onclick: () => void this.createSample(),
      },
      { separator: true },
      {
        label: m.menu_reveal_explorer(),
        icon: "openFolder",
        onclick: () => void this.revealInExplorer(""),
      },
      {
        label: m.menu_close_folder(),
        icon: "close",
        onclick: () => void this.closeFolder(),
      },
    ];
  }

  private readonly searchGroups = $derived<SearchFileGroup[]>(
    this.searchHitsQuery === this.searchQuery
      ? groupSearchHits(this.searchHits, this.searchHitsQuery)
      : [],
  );

  private formatSearchSummary(total: number, files: number): string {
    const params = { count: total, files };
    switch (searchSummaryKind(total, files)) {
      case "cap_one":
        return m.search_summary_cap_one(params);
      case "cap_many":
        return m.search_summary_cap_many(params);
      case "one_one":
        return m.search_summary_one_one(params);
      case "few_one":
        return m.search_summary_few_one(params);
      case "many_one":
        return m.search_summary_many_one(params);
      case "few_many":
        return m.search_summary_few_many(params);
      case "many_many":
        return m.search_summary_many_many(params);
    }
  }

  /** Note text hits grouped by file in place of the tree while the box holds text (spec 0017). */
  get sidebarSearch(): SidebarSearch | null {
    if (!this.rootName || this.searchQuery.trim() === "") return null;
    const stale = this.searchHitsQuery !== this.searchQuery;
    const pending = this.searchPending || stale;
    if (!pending && !this.searchTouched) return null;
    void this.locale;
    const groups = pending ? [] : this.searchGroups;
    const total = pending ? 0 : this.searchHits.length;
    const allCollapsed =
      groups.length > 0 &&
      groups.every((group) => this.searchCollapsed.includes(group.path));
    const status = pending
      ? this.labels.searchSearching
      : total === 0
        ? this.labels.searchEmpty
        : this.formatSearchSummary(total, groups.length);
    return {
      pending,
      groups,
      total,
      activeIndex: this.searchActiveIndex,
      collapsed: this.searchCollapsed,
      allCollapsed,
      status,
      prevLabel: m.search_prev(),
      nextLabel: m.search_next(),
      toggleAllLabel: allCollapsed
        ? m.search_expand_all()
        : m.search_collapse_all(),
      onPrev: () => void this.stepSearchHit(-1, false),
      onNext: () => void this.stepSearchHit(1, false),
      onToggleGroup: (path) => this.toggleSearchGroup(path),
      onToggleAll: () => this.toggleAllSearchGroups(),
    };
  }

  /** Sidebar strings that only the sidebar reads (spec 0011, spec 0017 Copy tables). */
  get sidebarCopy() {
    void this.locale;
    return {
      noFolder: m.sb_no_folder(),
      openFolder: m.sb_open_folder(),
      unsaved: m.sb_unsaved(),
      conflict: m.sb_conflict(),
      emptyFolder: m.sb_empty_folder(),
      resize: m.sb_resize(),
      resizeLabel: m.sb_resize_label(),
      start: m.sb_start(),
      searchClear: m.search_clear(),
    };
  }

  /** The tooltip of the foot theme button: the current and the next theme. */
  get themeTip(): string {
    void this.locale;
    const name = (theme: AppTheme) =>
      theme === "light"
        ? m.sb_theme_light()
        : theme === "dark"
          ? m.sb_theme_dark()
          : m.sb_theme_system();
    return m.sb_theme({
      current: name(this.theme),
      next: name(nextTheme(this.theme)),
    });
  }

  get themeIcon(): "monitor" | "light" | "dark" {
    return this.theme === "light"
      ? "light"
      : this.theme === "dark"
        ? "dark"
        : "monitor";
  }

  /** The edge button name, with the toggle sidebar shortcut in it. */
  get edgeLabel(): string {
    void this.locale;
    return m.sb_edge({ key: this.shortcutFor("toggle-sidebar").join("+") });
  }

  editorAttachment(node: HTMLDivElement): () => void {
    const tabId = this.activeId;
    const initial = this.active?.text ?? "";
    const editor = createEditor(
      node,
      initial,
      (text) => this.onEditorChange(text),
      this.editorOptions(),
    );
    this.editor = editor;
    this.editorTabId = tabId;
    const saved = tabId ? this.editorStates.get(tabId) : undefined;
    const restored = Boolean(
      saved && storedEditorMatches(saved.doc.toString(), initial),
    );
    if (saved && restored) {
      writeEditorState(editor, saved);
    } else if (tabId && saved) {
      this.editorStates.delete(tabId);
    }
    this.selectionToolbar = null;
    this.closeSpellMenu(false);
    if (this.pendingJump !== null) {
      const jump = this.pendingJump;
      this.pendingJump = null;
      editor.requestMeasure();
      editor.setSelection(jump.anchor, jump.head);
    } else if (!restored) {
      const title = blankTitleSelection(initial);
      if (title) editor.setSelection(title.anchor, title.head);
    }
    this.applyEditorChrome();
    this.rememberEditor(tabId);
    this.focusEditor();
    void this.runRender();
    void this.refreshNoteRefs(initial);
    void this.runSpellcheck();
    return () => {
      this.selectionToolbar = null;
      this.closeSpellMenu(false);
      // Svelte runs this teardown with the old activeId and tab list. When a
      // switch or close already loaded another tab (or none) into the editor,
      // a snapshot here would write this document into the stale list and
      // bring a closed tab back. Those paths snapshot before they switch.
      if (this.editorTabId === tabId && this.activeId === tabId) {
        this.snapshotActive();
      }
      if (this.editor === editor) {
        this.cancelSpellcheck();
        editor.destroy();
        this.editor = undefined;
        this.editorTabId = 0;
      }
    };
  }

  onEditorChange(text: string): void {
    const tab = this.active;
    if (!tab || !this.editor) return;
    // Typing in a preview tab keeps it (AC-19).
    this.patch(tab.id, {
      text,
      revision: tab.revision + 1,
      dirty: true,
      savePhase: "unsaved",
      preview: false,
    });
    this.editorStates.set(tab.id, readEditorState(this.editor));
    this.closeSpellMenu(false);
    if (!tab.conflict) this.scheduleAutosave();
    this.scheduleRender();
    this.scheduleNoteRefs();
    this.scheduleSpellcheck();
  }

  private get spellcheckEnabled(): boolean {
    return this.settings?.spellcheck ?? true;
  }

  private cancelSpellcheck(): void {
    if (this.spellTimer !== null) {
      clearTimeout(this.spellTimer);
      this.spellTimer = null;
    }
    this.spellTurn += 1;
  }

  private scheduleSpellcheck(): void {
    if (!this.spellcheckEnabled) {
      this.cancelSpellcheck();
      return;
    }
    if (this.spellTimer !== null) {
      clearTimeout(this.spellTimer);
    }
    this.spellTimer = setTimeout(() => {
      this.spellTimer = null;
      void this.runSpellcheck();
    }, 350);
  }

  /** Run an offline Rust spell check on the active editor buffer (spec 0015, AC-9). */
  async runSpellcheck(): Promise<void> {
    if (this.spellTimer !== null) {
      clearTimeout(this.spellTimer);
      this.spellTimer = null;
    }
    const editor = this.editor;
    const tab = this.active;
    if (!this.spellcheckEnabled || !editor || !tab) {
      this.spellTurn += 1;
      editor?.clearSpellIssues();
      return;
    }
    const turn = ++this.spellTurn;
    const tabId = tab.id;
    const sentSource = editor.getText();
    if (!sentSource) {
      editor.setSpellIssues([], sentSource);
      return;
    }
    try {
      const raw = await api.checkSpelling(sentSource);
      if (
        !Array.isArray(raw) ||
        turn !== this.spellTurn ||
        !this.spellcheckEnabled ||
        this.activeId !== tabId ||
        this.editor !== editor
      ) {
        return;
      }
      const ranges = filterSpellIssues(
        mapByteRangesToUtf16(sentSource, raw),
        this.ignoredWords,
      );
      editor.setSpellIssues(ranges, sentSource);
    } catch {
      // Background spellcheck never interrupts editing or surfaces noise toasts.
    }
  }

  private cancelSpellMenuLoading(): void {
    if (this.spellMenuLoadingTimer !== null) {
      clearTimeout(this.spellMenuLoadingTimer);
      this.spellMenuLoadingTimer = null;
    }
  }

  /**
   * Open the spell corrections menu for a misspelled word (spec 0015, AC-10, AC-11, AC-15).
   * Uses an 80 ms delay before showing a loading row so fast replies open directly with suggestions.
   */
  openSpellMenu(request: SpellMenuRequest): void {
    if (!this.spellcheckEnabled || !this.editor || !this.active) return;
    this.cancelSpellMenuLoading();
    this.selectionToolbar = null;
    this.spellMenu = null;
    const turn = ++this.spellMenuTurn;
    const tabId = this.activeId;
    const { issue, at } = request;
    const locale = this.locale;

    this.spellMenuLoadingTimer = setTimeout(() => {
      this.spellMenuLoadingTimer = null;
      if (
        turn !== this.spellMenuTurn ||
        !this.spellcheckEnabled ||
        this.activeId !== tabId
      ) {
        return;
      }
      this.spellMenu = {
        id: turn,
        from: issue.from,
        to: issue.to,
        word: issue.word,
        at,
        suggestions: [],
        loading: true,
      };
    }, 80);

    void api
      .suggestSpelling(issue.word, locale)
      .then((raw) => {
        if (
          turn !== this.spellMenuTurn ||
          !this.spellcheckEnabled ||
          this.activeId !== tabId
        ) {
          return;
        }
        this.cancelSpellMenuLoading();
        const suggestions = Array.isArray(raw) ? raw : [];
        this.spellMenu = {
          id: turn,
          from: issue.from,
          to: issue.to,
          word: issue.word,
          at,
          suggestions,
          loading: false,
        };
      })
      .catch(() => {
        if (
          turn !== this.spellMenuTurn ||
          !this.spellcheckEnabled ||
          this.activeId !== tabId
        ) {
          return;
        }
        this.cancelSpellMenuLoading();
        this.spellMenu = {
          id: turn,
          from: issue.from,
          to: issue.to,
          word: issue.word,
          at,
          suggestions: [],
          loading: false,
        };
      });
  }

  /** Close the spell corrections menu; restores editor focus only when requested. */
  closeSpellMenu(restore = false): void {
    this.cancelSpellMenuLoading();
    const wasOpen = this.spellMenu !== null;
    this.spellMenuTurn += 1;
    if (!wasOpen) return;
    this.spellMenu = null;
    if (restore) this.editor?.focus();
  }

  /** Replace the misspelled word in one undo step and return focus to the editor. */
  applySpellSuggestion(suggestion: string): void {
    const menu = this.spellMenu;
    if (!menu || !this.editor) return;
    const replacement = preserveReplacementCase(menu.word, suggestion);
    this.closeSpellMenu(false);
    this.editor.replaceSpellWord(menu.from, menu.to, replacement, menu.word);
  }

  /** Ignore a word for the current session only, hiding all occurrences immediately. */
  ignoreSpellWord(word?: string): void {
    const target = word ?? this.spellMenu?.word;
    if (!target) return;
    this.ignoredWords.add(normalizeSpellWord(target));
    this.closeSpellMenu(true);
    this.editor?.removeSpellWord(target);
  }

  /** Add a word to the persistent personal dictionary and refresh active underlines. */
  async addSpellWord(word?: string): Promise<void> {
    const target = word ?? this.spellMenu?.word;
    if (!target) return;
    this.closeSpellMenu(true);
    try {
      await api.addDictionaryWord(target);
      this.editor?.removeSpellWord(target);
      void this.runSpellcheck();
    } catch {
      this.notify("err", m.spell_add_failed());
    }
  }

  /** Saved words in the personal dictionary (`dictionary.txt`), sorted by Rust. */
  listDictionary(): Promise<string[]> {
    return api.listDictionary();
  }

  /** Add a word to the personal dictionary from Settings and recheck live notes. */
  async addDictionaryWord(word: string): Promise<string[]> {
    const words = await api.addDictionaryWord(word);
    this.editor?.removeSpellWord(word);
    void this.runSpellcheck();
    return words;
  }

  /** Remove a word from the personal dictionary from Settings and recheck live notes. */
  async removeDictionaryWord(word: string): Promise<string[]> {
    const words = await api.removeDictionaryWord(word);
    void this.runSpellcheck();
    return words;
  }

  tabLabel(tab: TabModel): string {
    return tabTitle(tab.kind, tab.key, this.labels.untitled);
  }

  requestNewNote(folder?: string): Promise<void> {
    return this.run(async () => {
      if (
        this.newNoteOpen ||
        this.symbolsOpen ||
        this.linkDialogOpen ||
        this.imageDialogOpen ||
        this.tableDialogOpen ||
        this.settingsOpen ||
        this.pendingDelete !== ""
      ) {
        return;
      }
      this.editor?.closeSuggest();
      this.closeSpellMenu(false);
      if (!this.rootName) {
        await this.createDraft();
        return;
      }
      this.newNoteFolder = folder ?? null;
      await this.refreshTemplates();
      this.highlight = 0;
      this.newNoteOpen = true;
    });
  }

  closeNewNote(): void {
    this.newNoteOpen = false;
    this.newNoteFolder = null;
  }

  /**
   * Insert dialogs open only over a note in the editor (spec 0016, AC-1,
   * AC-17): never on the start or welcome page, and never stacked over another
   * modal dialog or the settings modal.
   */
  get canOpenInsertDialog(): boolean {
    return (
      this.editor !== undefined &&
      !this.startVisible &&
      !this.newNoteOpen &&
      !this.symbolsOpen &&
      !this.linkDialogOpen &&
      !this.imageDialogOpen &&
      !this.tableDialogOpen &&
      !this.settingsOpen &&
      !this.shortcutsOpen &&
      this.pendingDelete === ""
    );
  }

  /** True when the active tab has a real disk note path (not a template tab). */
  get canAttachImage(): boolean {
    const active = this.active;
    return (
      active !== undefined &&
      active.kind !== "template" &&
      active.key.trim() !== ""
    );
  }

  /**
   * The symbol dialog opens only over a note in the editor (spec 0013,
   * AC-1): never on the start or welcome page, and never over another
   * dialog or the settings modal.
   */
  get canOpenSymbols(): boolean {
    return (
      this.editor !== undefined &&
      !this.startVisible &&
      !this.newNoteOpen &&
      !this.linkDialogOpen &&
      !this.imageDialogOpen &&
      !this.tableDialogOpen &&
      !this.settingsOpen &&
      this.pendingDelete === ""
    );
  }

  openLinkDialog(): void {
    if (this.linkDialogOpen || !this.canOpenInsertDialog) return;
    const editor = this.editor;
    if (!editor) return;
    editor.closeSuggest();
    this.closeSpellMenu(false);
    this.selectionToolbar = null;
    this.colorMenuOpen = false;
    this.linkContext = editor.getLinkContext();
    this.linkDialogOpen = true;
  }

  closeLinkDialog(): void {
    if (!this.linkDialogOpen) return;
    this.linkDialogOpen = false;
    this.linkContext = null;
    this.focusEditor();
  }

  applyLink(url: string, text: string): void {
    if (!this.linkDialogOpen) return;
    const editor = this.editor;
    const ctx = this.linkContext;
    if (editor && ctx && isValidLinkUrl(url)) {
      const markup = formatLinkMarkup(url, text);
      editor.applyLinkEdit(ctx.replaceFrom, ctx.replaceTo, markup);
    }
    this.closeLinkDialog();
  }

  openImageDialog(): void {
    if (this.imageDialogOpen || !this.canOpenInsertDialog) return;
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    this.selectionToolbar = null;
    this.colorMenuOpen = false;
    this.imageDialogOpen = true;
  }

  closeImageDialog(): void {
    if (!this.imageDialogOpen) return;
    this.imageDialogOpen = false;
    this.focusEditor();
  }

  insertImage(markup: string): void {
    if (!this.imageDialogOpen) return;
    const editor = this.editor;
    if (editor && markup.trim() !== "") {
      editor.insertImageMarkup(markup);
    }
    this.closeImageDialog();
  }

  openTableDialog(): void {
    if (this.tableDialogOpen || !this.canOpenInsertDialog) return;
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    this.selectionToolbar = null;
    this.colorMenuOpen = false;
    this.tableDialogOpen = true;
  }

  closeTableDialog(): void {
    if (!this.tableDialogOpen) return;
    this.tableDialogOpen = false;
    this.focusEditor();
  }

  insertTable(markup: string, caretOffset?: number): void {
    if (!this.tableDialogOpen) return;
    const editor = this.editor;
    if (editor && markup.trim() !== "") {
      editor.insertTableMarkup(markup, caretOffset);
    }
    this.closeTableDialog();
  }

  listNoteImages(): Promise<NoteImageEntry[]> {
    if (!this.canAttachImage || !this.active) {
      return Promise.resolve([]);
    }
    return api.listNoteImages(this.active.key);
  }

  pickNoteImage(): Promise<NoteImageEntry | null> {
    if (!this.canAttachImage || !this.active) {
      return Promise.resolve(null);
    }
    return api.pickNoteImage(this.active.key);
  }

  readNoteImage(imagePath: string): Promise<NoteImageBytes> {
    if (!this.canAttachImage || !this.active) {
      return Promise.reject(new Error("image-refused: no active note"));
    }
    return api.readNoteImage(this.active.key, imagePath);
  }

  openSymbols(): void {
    if (this.symbolsOpen || !this.canOpenSymbols) return;
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    this.selectionToolbar = null;
    this.colorMenuOpen = false;
    this.symbolsOpen = true;
  }

  /** Closes the dialog. The editor gets focus back with its selection (AC-6). */
  closeSymbols(): void {
    if (!this.symbolsOpen) return;
    this.symbolsOpen = false;
    this.focusEditor();
  }

  /**
   * Inserts one symbol from the dialog (spec 0013, AC-6, AC-8 to AC-10),
   * closes the dialog, and puts the name first in the recent list.
   */
  insertSymbol(entry: SymbolEntry): void {
    if (!this.symbolsOpen) return;
    const editor = this.editor;
    if (editor) {
      editor.insertSymbol(entry);
      this.recordRecentSymbol(entry.name);
    }
    this.closeSymbols();
  }

  /**
   * Writes the name into `recent_symbols` through Rust (spec 0013, AC-13).
   * The list shows the name first at once and then takes the list Rust
   * saved. Recording is best effort, like recent notes: the symbol is
   * already in the note, so a refused or failed write keeps the list in
   * memory for this run and reports nothing.
   */
  private recordRecentSymbol(name: string): void {
    this.recentSymbols = pushRecentSymbol(this.recentSymbols, name);
    const turn = ++this.recentSymbolsTurn;
    void api.recordRecentSymbol(name).then(
      (saved) => {
        if (turn === this.recentSymbolsTurn) this.recentSymbols = saved;
      },
      () => undefined,
    );
  }

  /** Reads the recent symbols once at boot. A failed read leaves the list empty. */
  private async loadRecentSymbols(): Promise<void> {
    const turn = ++this.recentSymbolsTurn;
    try {
      const saved = await api.listRecentSymbols();
      if (turn === this.recentSymbolsTurn) this.recentSymbols = saved;
    } catch {
      // An unreadable settings file opens the dialog on Greckie (D14).
    }
  }

  /** Preloads Typst engine completions and symbols once for smart suggestions (spec 0014). */
  private async ensureSuggestLoaded(): Promise<void> {
    const tasks: Promise<void>[] = [];
    if (this.typstCompletions.length === 0) {
      tasks.push(
        Promise.resolve()
          .then(() => loadTypstCompletions())
          .then((list) => {
            this.typstCompletions = list;
          })
          .catch(() => undefined),
      );
    }
    if (this.symbolEntries.length === 0) {
      tasks.push(
        Promise.resolve()
          .then(() => loadSymbols())
          .then((list) => {
            this.symbolEntries = list;
          })
          .catch(() => undefined),
      );
    }
    await Promise.all(tasks);
  }

  private noteRefPathOf(tab: TabModel): string {
    return tab.kind === "template" ? `template:${tab.key}` : tab.key;
  }

  /** Memory-only reference caches exposed for tests and inspection (spec 0014, AC-11). */
  get cachedNoteRefs(): {
    tabId: number;
    path: string;
    source: string;
    refs: NoteRefs;
  } | null {
    return this.noteRefs;
  }

  get cachedWorkspaceRefs(): readonly FileRefs[] {
    return this.workspaceRefs;
  }

  /** Indexes the active tab's live buffer in memory; drops stale async replies. */
  async refreshNoteRefs(sourceOverride?: string): Promise<NoteRefs | null> {
    const tab = this.active;
    if (!tab) {
      this.noteRefsTurn += 1;
      this.noteRefs = null;
      this.noteRefsPending = null;
      return null;
    }
    const tabId = tab.id;
    const path = this.noteRefPathOf(tab);
    const source = sourceOverride ?? this.editor?.getText() ?? tab.text;
    if (
      this.noteRefsPending &&
      this.noteRefsPending.tabId === tabId &&
      this.noteRefsPending.path === path &&
      this.noteRefsPending.source === source
    ) {
      return this.noteRefsPending.promise;
    }
    const turn = ++this.noteRefsTurn;
    const promise = (async (): Promise<NoteRefs | null> => {
      try {
        const refs = await Promise.resolve().then(() =>
          api.indexNoteRefs(path, source),
        );
        const activeNow = this.active;
        const stillMatchesActive =
          activeNow?.id === tabId && this.noteRefPathOf(activeNow) === path;
        if (turn === this.noteRefsTurn && stillMatchesActive) {
          this.noteRefs = { tabId, path, source, refs };
          return refs;
        }
        if (
          stillMatchesActive &&
          this.noteRefs &&
          this.noteRefs.tabId === tabId &&
          this.noteRefs.path === path &&
          this.noteRefs.source === source
        ) {
          return this.noteRefs.refs;
        }
        return null;
      } catch {
        return null;
      } finally {
        if (this.noteRefsPending?.turn === turn) {
          this.noteRefsPending = null;
        }
      }
    })();
    this.noteRefsPending = { tabId, path, source, turn, promise };
    return promise;
  }

  /** Walks `.typ` files in the open workspace via Rust; drops stale async replies. */
  async refreshWorkspaceRefs(): Promise<void> {
    if (!this.rootName) {
      this.clearWorkspaceRefs();
      return;
    }
    const turn = ++this.workspaceRefsTurn;
    try {
      const indexed = await Promise.resolve().then(() =>
        api.indexWorkspaceRefs(),
      );
      if (turn === this.workspaceRefsTurn && this.rootName) {
        this.workspaceRefs = indexed.files;
      }
    } catch {
      // Keep the last known workspace reference cache on transient failure.
    }
  }

  private clearWorkspaceRefs(): void {
    this.workspaceRefsTurn += 1;
    this.workspaceRefs = [];
  }

  moveHighlight(delta: number): void {
    const count = this.choices.length;
    if (count === 0) return;
    this.highlight = (this.highlight + delta + count) % count;
  }

  confirmNewNote(): Promise<void> {
    return this.run(async () => {
      const choice = this.choices[this.highlight];
      if (!choice) return;
      const target = this.newNoteFolder ?? this.selectedFolder;
      this.newNoteOpen = false;
      this.newNoteFolder = null;
      if (choice.kind === "blank") await this.createBlankNote(target);
      else if (choice.kind === "shipped") {
        await this.createFromTemplate("shipped", choice.stem, target);
      } else {
        await this.createFromTemplate("user", choice.stem, target);
      }
    });
  }

  secondaryChoice(index: number): Promise<void> {
    return this.run(async () => {
      const choice = this.choices[index];
      if (!choice || choice.kind === "blank") return;
      this.newNoteOpen = false;
      this.newNoteFolder = null;
      if (choice.kind === "shipped")
        await this.copyShippedTemplate(choice.stem);
      else await this.editYourTemplate(choice.stem);
    });
  }

  openLoose(): Promise<void> {
    return this.run(() => this.openLooseNow());
  }

  openFolder(): Promise<void> {
    return this.run(() => this.openFolderNow());
  }

  openRecentFolder(index: number, name: string): Promise<void> {
    const clicked = this.recentFolders.find((item) => item.index === index);
    if (clicked?.active) return Promise.resolve();
    const targetPath = clicked?.path;
    return this.run(async () => {
      if (targetPath !== undefined) {
        const fresh = this.recentFolders.find(
          (item) => item.path === targetPath,
        );
        if (!fresh || fresh.active) return;
        await this.openRecentFolderNow(fresh.index, fresh.name);
        return;
      }
      const freshByIndex = this.recentFolders.find(
        (item) => item.index === index,
      );
      if (freshByIndex?.active) return;
      await this.openRecentFolderNow(index, freshByIndex?.name ?? name);
    });
  }

  openNote(path: string): Promise<void> {
    return this.run(() => this.openNoteNow(path));
  }

  focusTab(id: number): Promise<void> {
    return this.run(() => this.focusTabNow(id));
  }

  closeTab(id: number): Promise<void> {
    return this.run(() => this.closeTabNow(id));
  }

  /**
   * Closes several tabs with the close rules of one tab each (AC-17). A tab
   * that a conflict, a failed save, or a pending save holds stays open.
   */
  closeTabs(mode: "others" | "right" | "all" | "saved", id = 0): Promise<void> {
    return this.run(async () => {
      const index = this.tabs.findIndex((tab) => tab.id === id);
      const chosen = this.tabs.filter((tab, at) => {
        if (mode === "others") return tab.id !== id;
        if (mode === "right") return index >= 0 && at > index;
        if (mode === "saved") return tabIsSettled(tab) && !this.liveEdited(tab);
        return true;
      });
      // The active tab goes last, so the others close without loading it away.
      const ordered = [
        ...chosen.filter((tab) => tab.id !== this.activeId),
        ...chosen.filter((tab) => tab.id === this.activeId),
      ];
      for (const tab of ordered) {
        if (!this.tabById(tab.id)) continue;
        await this.closeTabNow(tab.id);
        const still = this.tabById(tab.id);
        // A tab that refused to close shows its banner; stop there.
        if (still && (still.conflict || still.saveFailed)) return;
      }
    });
  }

  /** Ctrl+Shift+W: the newest closed note opens again (AC-18). */
  reopenTab(): Promise<void> {
    return this.run(async () => {
      const path = this.closedTabs.at(-1);
      if (path === undefined) {
        this.notify("info", m.tabs_reopen_none());
        return;
      }
      this.closedTabs = this.closedTabs.slice(0, -1);
      await this.openNoteNow(path);
    });
  }

  /** The preview tab becomes a normal tab (AC-19). */
  pinTab(id: number): void {
    if (this.tabById(id)?.preview) this.patch(id, { preview: false });
  }

  /** A tab shows its name in italics only while `preview_tabs` is on. */
  tabIsPreview(tab: TabModel): boolean {
    return tab.preview && this.previewTabsOn;
  }

  /** The last render of this tab had a Typst error (AC-15). */
  tabHasError(id: number): boolean {
    return this.errorTabs.includes(id);
  }

  /** Kopiuj ścieżkę: the note's full path on the clipboard, on a click only. */
  async copyPath(id: number): Promise<void> {
    const tab = this.tabById(id);
    if (!tab || tab.kind === "template") return;
    await this.copyToClipboard(tab.key);
  }

  /** Kopiuj ścieżkę on a start page card: the note's full path, on a click. */
  async copyNotePath(path: string): Promise<void> {
    await this.copyToClipboard(path);
  }

  /** Rust turns the key into the real path through the gate (Assumption 23). */
  private async copyToClipboard(key: string): Promise<void> {
    let path: string;
    try {
      path = await api.noteFullPath(key);
    } catch (error) {
      this.notify("err", `${this.labels.actionFailed}: ${messageOf(error)}`);
      return;
    }
    try {
      await navigator.clipboard.writeText(path);
      this.notify("ok", m.st_copied({ path }));
    } catch {
      this.notify("err", m.st_copy_failed());
    }
  }

  /** Pokaż w drzewie for a note of the folder: the tree opens down to it. */
  revealNote(path: string): void {
    if (!this.rootName) return;
    this.notesExpanded = true;
    this.openFolders = [
      ...this.openFolders,
      ...ancestorFolders(path).filter(
        (folder) => !this.openFolders.includes(folder),
      ),
    ];
    this.focusRow(path);
  }

  /** Pokaż w drzewie: the sidebar opens at the tab's row and focuses it. */
  revealTab(id: number): void {
    const tab = this.tabById(id);
    if (!tab || tab.kind === "template") return;
    let rowId = tab.key;
    if (tab.kind === "draft") {
      this.draftsExpanded = true;
      rowId = `draft:${tab.key}`;
    } else if (isAbsoluteKey(tab.key)) {
      this.looseExpanded = true;
      rowId = `loose:${tab.id}`;
    } else {
      this.notesExpanded = true;
      this.openFolders = [
        ...this.openFolders,
        ...ancestorFolders(tab.key).filter(
          (folder) => !this.openFolders.includes(folder),
        ),
      ];
    }
    this.focusRow(rowId);
  }

  /** A breadcrumb folder: the tree opens down to it and focuses its row (AC-20). */
  revealFolder(path: string): void {
    if (!this.rootName) return;
    this.notesExpanded = true;
    // The folder itself and every folder above it.
    const wanted = path ? ancestorFolders(`${path}/x`) : [];
    this.openFolders = [
      ...this.openFolders,
      ...wanted.filter((folder) => !this.openFolders.includes(folder)),
    ];
    if (path) this.focusRow(path);
    else this.sidebarCollapsed = false;
  }

  private focusRow(id: string): void {
    this.sidebarCollapsed = false;
    this.searchQuery = "";
    this.clearSearchResults();
    // The row exists after the next render.
    void tick().then(() => {
      const row = document.querySelector<HTMLElement>(
        `.sb [data-id="${CSS.escape(id)}"]`,
      );
      row?.scrollIntoView({ block: "nearest" });
      row?.focus();
    });
  }

  /** The loose file notice shows once per loose tab per session (AC-21). */
  get looseNotice(): boolean {
    const tab = this.active;
    return Boolean(
      tab &&
      tab.kind === "note" &&
      isAbsoluteKey(tab.key) &&
      !this.looseNoticeSeen.some((key) => pathsMatch(key, tab.key)),
    );
  }

  dismissLooseNotice(): void {
    const tab = this.active;
    if (!tab) return;
    this.looseNoticeSeen = [...this.looseNoticeSeen, tab.key];
  }

  /** Strings of the tab strip, the top bar, and the banners (spec 0011, Copy). */
  get tabsCopy() {
    void this.locale;
    return {
      none: m.tabs_none(),
      more: m.tabs_more(),
      newNote: m.new_note(),
      previewSuffix: m.tab_preview_suffix(),
      reopen: m.tabs_reopen(),
      closeAllTabs: m.tabs_close_all(),
      closeSaved: m.tabs_close_saved(),
      previewTabs: m.tabs_preview(),
      close: m.tab_menu_close(),
      closeOthers: m.tab_menu_close_others(),
      closeRight: m.tab_menu_close_right(),
      closeAll: m.tab_menu_close_all(),
      pin: m.tab_menu_pin(),
      copyPath: m.menu_copy_path(),
      reveal: m.menu_reveal(),
      crumbs: m.crumb_label(),
      loose: m.crumb_loose(),
      looseTitle: m.crumb_loose_title(),
      drafts: m.sb_drafts(),
      pdf: m.export_pdf(),
      conflictTitle: m.banner_conflict_title(),
      reload: m.banner_reload(),
      overwrite: m.banner_overwrite(),
      failedTitle: m.banner_failed_title(),
      saveAs: m.banner_save_as(),
      retry: m.banner_retry(),
      looseNoticeTitle: m.banner_loose_title(),
      looseOk: m.banner_loose_ok(),
    };
  }

  /** Zamknij ({key}) on a tab's close button. */
  get tabCloseTitle(): string {
    void this.locale;
    const key = this.shortcutFor("close-tab").join("+");
    return key ? m.tab_close_title({ key }) : m.tab_close();
  }

  conflictText(file: string): string {
    void this.locale;
    return m.banner_conflict_text({ file });
  }

  looseText(path: string): string {
    void this.locale;
    return m.banner_loose_text({ path });
  }

  /** The editor holds text this tab has not taken in yet. */
  private liveEdited(tab: TabModel): boolean {
    return this.liveText(tab) !== tab.text;
  }

  cycleTabs(backward: boolean): Promise<void> {
    return this.run(async () => {
      const index = this.tabs.findIndex((tab) => tab.id === this.activeId);
      const next = this.tabs[this.cycle(index, backward)];
      if (!next || next.id === this.activeId) return;
      await this.focusTabNow(next.id);
    });
  }

  reorderTabs(from: number, to: number): void {
    this.tabs = moveItem(this.tabs, from, to);
    this.persist();
  }

  setSidebarWidth(width: number): void {
    this.sidebarWidth = clampSidebarWidth(width);
  }

  /** Closes every folder of the tree (the folder root stays open). */
  collapseAll(): void {
    this.openFolders = [];
  }

  cycleTheme(): Promise<void> {
    return this.setTheme(nextTheme(this.theme));
  }

  toggleSidebar(): void {
    this.sidebarCollapsed = !this.sidebarCollapsed;
  }

  setSplitRatio(ratio: number, widthPx: number): void {
    this.splitRatio = clampSplitRatio(ratio, widthPx);
  }

  /** Active view's zoom/fit state ("split" or "page"). */
  get activePageView(): ViewZoomState {
    return this.viewMode === "rendered"
      ? this.pageView.page
      : this.pageView.split;
  }

  setPageFit(fit: "width" | "page", currentZoom: number): void {
    const entry = this.activePageView;
    if (entry.fit === fit) {
      entry.fit = null;
      entry.zoom = clampManualZoom(currentZoom);
    } else {
      entry.fit = fit;
    }
  }

  setPageZoom(zoom: number): void {
    const entry = this.activePageView;
    entry.fit = null;
    entry.zoom = clampManualZoom(zoom);
  }

  stepPageZoom(currentZoom: number, direction: 1 | -1): void {
    const next = nextZoomStep(currentZoom, direction);
    if (next !== null) this.setPageZoom(next);
  }

  togglePageOutside(): void {
    this.pageView.outside = this.pageView.outside === "page" ? "theme" : "page";
  }

  togglePageRound(): void {
    this.pageView.round = !this.pageView.round;
  }

  toggleProblems(): void {
    this.problemsOpen = !this.problemsOpen;
  }

  setProblemsHeight(height: number, stageHeight: number, uiZoom = 1): void {
    this.problemsHeight = clampProblemsHeight(height, stageHeight, uiZoom);
  }

  saveActive(): Promise<void> {
    return this.run(() => this.saveActiveNow(true));
  }

  /**
   * The status bar's save state, clicked (AC-29). `saveActiveNow` skips a
   * clean settled note for both `Ctrl+S` and status bar clicks, while
   * unsaved, failed, and conflict states save and drafts go to Save As.
   */
  saveFromStatus(): Promise<void> {
    return this.saveActive();
  }

  dismissSelectionToolbar(): void {
    this.selectionToolbar = null;
  }

  async editSelectionInSource(): Promise<void> {
    const sel = this.selectionToolbar;
    const place = this.editor?.getPlace();
    const anchor = sel?.anchor ?? place?.anchor;
    const head = sel?.head ?? place?.head;
    this.selectionToolbar = null;
    if (anchor === undefined || head === undefined) return;
    this.pendingJump = { anchor, head };
    if (this.viewMode !== "split") {
      this.viewMode = "split";
      this.editor?.setRendered(false);
    }
    await tick();
    const jump = this.pendingJump;
    if (!jump || !this.editor) return;
    this.pendingJump = null;
    this.editor.requestMeasure();
    this.editor.setSelection(jump.anchor, jump.head);
    this.editor.focus();
  }

  private async applyPendingJump(jump: {
    anchor: number;
    head: number;
  }): Promise<void> {
    await tick();
    const editor = this.editor;
    if (!editor) return;
    editor.requestMeasure();
    editor.setSelection(jump.anchor, jump.head);
    editor.focus();
  }

  setView(next: NoteView): void {
    if (next === this.viewMode) return;
    this.editor?.flushActiveWidget?.();
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    this.selectionToolbar = null;
    this.viewMode = next;
    this.editor?.setRendered(next === "rendered");
    if (this.pendingJump !== null && this.editor) {
      const jump = this.pendingJump;
      this.pendingJump = null;
      void this.applyPendingJump(jump);
    }
  }

  jumpToDiagnostic(diagnostic: RenderDiagnostic): void {
    if (!this.activeId) return;
    void this.jumpToTabDiagnostic(this.activeId, diagnostic);
  }

  async jumpToTabDiagnostic(
    tabId: number,
    diagnostic: RenderDiagnostic,
  ): Promise<void> {
    const tab = this.tabById(tabId);
    if (!tab) return;
    const notePath = this.renderPath(tab);
    if (diagnosticApplies(diagnostic.file, notePath)) {
      const entry = this.tabDiagnostics[tab.id];
      const source =
        entry?.sentSource ??
        (tab.id === this.activeId
          ? (this.editor?.getText() ?? tab.text)
          : tab.text);
      const start = byteOffsetToUtf16(source, diagnostic.start);
      const end = byteOffsetToUtf16(source, diagnostic.end);
      const anchor = Math.min(start, end);
      const head = end > start ? end : anchor;
      await this.jumpToTabOffset(tab.id, anchor, head);
      return;
    }

    const rawFile = diagnostic.file.replaceAll("\\", "/").replace(/^\/+/, "");
    const workspaceNote =
      this.rootName !== "" &&
      rawFile !== "" &&
      tab.kind !== "draft" &&
      (tab.kind === "template" || !isAbsoluteKey(tab.key));
    if (!workspaceNote) {
      this.notify("info", m.pb_included_file({ file: diagnostic.file }));
      return;
    }

    const existingIndex = this.findNote(rawFile);
    if (existingIndex >= 0) {
      const existing = this.tabs[existingIndex]!;
      const source =
        existing.id === this.activeId
          ? (this.editor?.getText() ?? existing.text)
          : existing.text;
      const rawSource =
        existing.eol === "\r\n" ? source.replace(/\n/g, "\r\n") : source;
      const rawStart = byteOffsetToUtf16(rawSource, diagnostic.start);
      const rawEnd = byteOffsetToUtf16(rawSource, diagnostic.end);
      const start =
        existing.eol === "\r\n"
          ? editorText(rawSource.slice(0, rawStart)).length
          : rawStart;
      const end =
        existing.eol === "\r\n"
          ? editorText(rawSource.slice(0, rawEnd)).length
          : rawEnd;
      const anchor = Math.min(start, end);
      const head = end > start ? end : anchor;
      await this.jumpToTabOffset(existing.id, anchor, head);
      return;
    }

    let openedTabId = 0;
    let anchor = 0;
    let head = 0;
    try {
      await this.run(async () => {
        await this.flushActive(false);
        const note = await api.openNote(rawFile);
        const rawStart = byteOffsetToUtf16(note.text, diagnostic.start);
        const rawEnd = byteOffsetToUtf16(note.text, diagnostic.end);
        const normStart = editorText(note.text.slice(0, rawStart)).length;
        const normEnd = editorText(note.text.slice(0, rawEnd)).length;
        anchor = Math.min(normStart, normEnd);
        head = normEnd > normStart ? normEnd : anchor;
        this.pendingJump = { anchor, head };
        if (this.viewMode === "rendered") {
          this.selectionToolbar = null;
          this.viewMode = "split";
          this.editor?.setRendered(false);
        }
        await this.addTab("note", note.path, note.text);
        await this.refreshRecents();
        openedTabId = this.activeId;
      });
    } catch {
      this.pendingJump = null;
      this.notify("info", m.pb_included_file({ file: diagnostic.file }));
      return;
    }
    if (!openedTabId) return;
    await tick();
    if (this.activeId !== openedTabId || !this.editor) return;
    this.pendingJump = null;
    this.editor.requestMeasure();
    this.editor.setSelection(anchor, head);
    this.editor.focus();
  }

  private async jumpToTabOffset(
    tabId: number,
    anchor: number,
    head: number,
    focusEditor = true,
  ): Promise<void> {
    this.pendingJump = { anchor, head };
    if (this.viewMode === "rendered") {
      this.selectionToolbar = null;
      this.viewMode = "split";
      this.editor?.setRendered(false);
    }
    if (this.activeId !== tabId || this.startShown) {
      await this.focusTab(tabId);
    }
    await tick();
    if (this.activeId !== tabId || !this.editor) return;
    this.pendingJump = null;
    this.editor.requestMeasure();
    this.editor.setSelection(anchor, head);
    if (focusEditor) this.editor.focus();
  }

  requestReload(): void {
    if (this.active?.savePhase === "unsaved") {
      this.patch(this.active.id, { reloadArmed: true });
      return;
    }
    void this.run(() => this.reloadFromDisk());
  }

  cancelReload(): void {
    if (this.active) this.patch(this.active.id, { reloadArmed: false });
  }

  reloadFromDisk(): Promise<void> {
    return this.run(() => this.reloadActive());
  }

  overwriteFromEditor(): Promise<void> {
    return this.run(async () => {
      const ticket = this.ticketFor(this.active);
      if (!ticket) return;
      this.autosave.cancel();
      await this.enqueueSave(ticket, "force");
    });
  }

  leaveWithoutSaving(): void {
    const tab = this.active;
    if (!tab) return;
    this.leaveApproved.add(tab.id);
    this.patch(tab.id, { saveFailed: false });
  }

  exportPdf(): Promise<void> {
    return this.run(() => this.exportPdfNow());
  }

  openSettings(): void {
    if (
      this.settingsOpen ||
      this.newNoteOpen ||
      this.symbolsOpen ||
      this.linkDialogOpen ||
      this.imageDialogOpen ||
      this.tableDialogOpen ||
      this.tagDialogTarget !== null ||
      this.pendingDelete !== ""
    ) {
      return;
    }
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    this.closeDecoPicker();
    const active = document.activeElement;
    this.settingsTrigger =
      active instanceof HTMLElement && active !== document.body ? active : null;
    this.palette = "closed";
    this.shortcutsOpen = false;
    this.settingsError = "";
    this.settingsOpen = true;
  }

  /** The modal itself returns focus to its trigger when it closes. */
  closeSettings(): void {
    this.settingsOpen = false;
  }

  /** Focus after the modal closes when the element that opened it is gone. */
  focusAfterSettings(): void {
    this.focusEditor();
  }

  openPalette(mode: "commands" | "notes"): void {
    this.openPaletteMode(mode === "commands" ? ">" : "", null);
  }

  /**
   * Open the universal palette in a specific mode (spec 0021, AC-6).
   * Pressing the same mode shortcut while open closes it; pressing a different
   * mode shortcut switches modes in place without closing.
   */
  openPaletteMode(mode: PaletteMode, tagFilter: string | null = null): void {
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    this.closeDecoPicker();
    this.shortcutsOpen = false;
    if (
      this.paletteOpen &&
      this.paletteMode === mode &&
      this.paletteTagFilter === tagFilter
    ) {
      this.closePalette();
      return;
    }
    this.paletteMode = mode;
    this.paletteTagFilter = mode === "#" ? tagFilter : null;
    this.paletteOpen = true;
  }

  closePalette(): void {
    if (!this.paletteOpen) return;
    this.paletteOpen = false;
    this.returnFocus();
  }

  /** Resolved custom or default icon for a tab. */
  tabIcon(tab: TabModel): IconId {
    if (tab.kind === "template") return "note";
    return decoUiIconOf(this.metadata, tab.key, "note");
  }

  /** Resolved custom icon colour suffix for a tab, or "". */
  tabIconColor(tab: TabModel): string {
    if (tab.kind === "template") return "";
    return decoColorOf(this.metadata, tab.key);
  }

  /** Every note path accessible in the current session (workspace + loose + drafts). */
  get accessibleNotePaths(): string[] {
    const out: string[] = [];
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const seen = new Set<string>();
    const add = (path: string) => {
      if (!path) return;
      const key = normalizeMetaKey(path);
      if (seen.has(key)) return;
      seen.add(key);
      out.push(path);
    };
    if (this.rootName) {
      for (const path of allWorkspaceNotePaths(this.tree)) add(path);
    }
    for (const tab of this.looseTabs) add(tab.key);
    for (const draft of this.drafts) add(draft.path);
    for (const tab of this.tabs) {
      if (tab.kind !== "template") add(tab.key);
    }
    return out;
  }

  /** Build the deduplicated note list for the universal palette (open -> recent -> workspace -> drafts). */
  private get paletteNotes(): PaletteNoteEntry[] {
    const entries: PaletteNoteEntry[] = [];
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const seen = new Set<string>();
    const add = (
      id: string,
      path: string,
      label: string,
      dir: string,
      recent = false,
    ) => {
      if (!path) return;
      const key = normalizeMetaKey(path);
      if (seen.has(key)) return;
      seen.add(key);
      entries.push({
        id,
        path,
        label,
        dir,
        icon: decoUiIconOf(this.metadata, path, "note"),
        iconColor: decoColorOf(this.metadata, path),
        recent,
      });
    };

    for (const tab of this.tabs) {
      if (tab.kind === "template") continue;
      add(
        `tab:${tab.id}`,
        tab.key,
        this.tabLabel(tab),
        isAbsoluteKey(tab.key)
          ? looseFolderName(tab.key)
          : parentDirTrail(tab.key),
        true,
      );
    }
    for (const path of this.folderRecents) {
      add(
        `path:${encodeURIComponent(path)}`,
        path,
        fileName(path),
        parentDirTrail(path),
        true,
      );
    }
    if (!this.rootName) {
      // With no folder open, the scope's recents are the ones the welcome
      // page lists; Rust has already allowed each of them (AC-7).
      for (const path of welcomeRecents(this.recentNotes)) {
        add(
          `path:${encodeURIComponent(path)}`,
          path,
          fileName(path),
          looseFolderName(path),
          true,
        );
      }
    }
    if (this.rootName) {
      for (const note of folderNotes(this.tree)) {
        add(
          `path:${encodeURIComponent(note.path)}`,
          note.path,
          note.name || fileName(note.path),
          parentDirTrail(note.path),
        );
      }
    }
    for (const draft of this.drafts) {
      add(`draft:${draft.path}`, draft.path, draft.name, m.sb_drafts());
    }
    return entries;
  }

  /** Configuration passed to `CommandPalette` for five-mode universal operation. */
  get universalPalette(): UniversalPaletteConfig {
    void this.locale;
    const activeTab = !this.startVisible ? this.active : undefined;
    const activeText = activeTab
      ? (this.editorTextOf(activeTab.id) ?? activeTab.text)
      : "";
    const notes = this.paletteNotes;
    const scopeCounts = scopedTagCounts(
      this.metadata,
      this.accessibleNotePaths,
    );
    const wsCounts = this.rootName
      ? scopedTagCounts(this.metadata, allWorkspaceNotePaths(this.tree))
      : null;
    const tags: PaletteTagEntry[] = sortedDefinedTags(
      this.metadata,
      this.locale,
    ).map((name) => ({
      name,
      color: tagColorOf(this.metadata, name),
      count: scopeCounts.get(name) ?? 0,
      workspaceCount: wsCounts?.get(name) ?? 0,
    }));

    return {
      mode: this.paletteMode,
      tagFilter: this.paletteTagFilter,
      onModeChange: (nextMode, nextTag = null) => {
        this.paletteMode = nextMode;
        this.paletteTagFilter = nextMode === "#" ? nextTag : null;
      },
      notes,
      headings: activeTab ? extractHeadings(activeText) : [],
      tags,
      notesForTag: (tag) => {
        const target = tag.toLowerCase();
        return notes.filter((note) =>
          lookupTags(this.metadata, note.path).some(
            (t) => t.toLowerCase() === target,
          ),
        );
      },
      hasActiveNote: Boolean(activeTab),
      hasWorkspace: Boolean(this.rootName),
      hasSearchScope:
        Boolean(this.rootName) ||
        this.tabs.some((tab) => tab.kind !== "template"),
      totalLines: activeTab ? countLines(activeText) : 1,
      onOpenNote: (entry) => {
        if (entry.id.startsWith("tab:")) {
          const tabId = Number(entry.id.slice(4));
          if (Number.isInteger(tabId)) void this.focusTab(tabId);
        } else if (entry.id.startsWith("draft:")) {
          void this.openSidebarRow(entry.id);
        } else {
          void this.openNote(entry.path);
        }
      },
      onJumpHeading: (heading: PaletteHeading) => {
        void this.jumpToLine(heading.line, 1);
      },
      onJumpLine: (line: number, col: number) => {
        void this.jumpToLine(line, col);
      },
      onSearchFiles: (query: string) => this.searchPaletteFiles(query),
      onJumpSearchHit: (path: string, line: number, col: number) => {
        void this.jumpToPaletteSearchHit(path, line, col);
      },
      onCreateTitledNote: (title: string) => {
        void this.createTitledNoteFromPalette(title);
      },
      onShowTagOnStart: (tag: string) => {
        this.showTagOnStart(tag);
      },
    };
  }

  /** Refresh local metadata from Rust, discarding stale out-of-order replies. */
  async refreshMetadata(): Promise<void> {
    const seq = ++this.metadataEpoch;
    try {
      const snapshot = await api.getMetadata();
      if (seq !== this.metadataEpoch) return;
      this.applyMetadataSnapshot(snapshot, seq);
    } catch {
      // Leave the previous snapshot in place if disk read fails.
    }
  }

  private applyMetadataSnapshot(
    snapshot: MetadataSnapshot,
    seq?: number,
  ): void {
    if (seq === undefined) this.metadataEpoch += 1;
    this.metadata = snapshot;
    if (snapshot.quarantined && !this.metadataQuarantineNotified) {
      this.metadataQuarantineNotified = true;
      this.notify("info", m.meta_quarantined_toast());
    }
  }

  async setItemDeco(
    path: string,
    icon: string | null,
    color: string | null,
  ): Promise<void> {
    try {
      const snapshot = await api.setItemDeco(path, icon, color);
      this.applyMetadataSnapshot(snapshot);
    } catch (error) {
      this.notify("err", this.commandStatus(error, m.meta_err_generic()));
    }
  }

  async setNoteTags(path: string, tags: string[]): Promise<void> {
    try {
      const snapshot = await api.setNoteTags(path, tags);
      this.applyMetadataSnapshot(snapshot);
    } catch (error) {
      this.notify("err", this.commandStatus(error, m.meta_err_generic()));
    }
  }

  async removeNoteTag(path: string, tag: string): Promise<void> {
    const lower = tag.toLowerCase();
    const next = lookupTags(this.metadata, path).filter(
      (item) => item.toLowerCase() !== lower,
    );
    await this.setNoteTags(path, next);
  }

  async upsertTagDef(name: string, color: string): Promise<void> {
    try {
      const snapshot = await api.upsertTagDef(name, color);
      this.applyMetadataSnapshot(snapshot);
    } catch (error) {
      this.notify("err", this.commandStatus(error, m.meta_err_generic()));
    }
  }

  async createAndAssignTag(
    path: string,
    name: string,
    color: string,
  ): Promise<boolean> {
    try {
      const snapshot = await api.createAndAssignTag(path, name, color);
      this.applyMetadataSnapshot(snapshot);
      return true;
    } catch (error) {
      this.notify("err", this.commandStatus(error, m.meta_err_generic()));
      return false;
    }
  }

  async deleteTagDef(name: string): Promise<void> {
    try {
      const snapshot = await api.deleteTagDef(name);
      this.applyMetadataSnapshot(snapshot);
      if (
        this.startTagFilter &&
        this.startTagFilter.toLowerCase() === name.toLowerCase()
      ) {
        this.startTagFilter = null;
      }
      if (
        this.paletteTagFilter &&
        this.paletteTagFilter.toLowerCase() === name.toLowerCase()
      ) {
        this.paletteTagFilter = null;
      }
    } catch (error) {
      this.notify("err", this.commandStatus(error, m.meta_err_generic()));
    }
  }

  openDecoPicker(
    path: string,
    name: string,
    isDir: boolean,
    rowId?: string,
  ): void {
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    let anchor: HTMLElement | null = null;
    if (typeof document !== "undefined") {
      if (rowId) {
        anchor = document.querySelector<HTMLElement>(
          `.tree-row[data-id="${CSS.escape(rowId)}"]`,
        );
      }
      if (!anchor && document.activeElement instanceof HTMLElement) {
        anchor = document.activeElement;
      }
    }
    this.decoTarget = { path, name, isDir, anchor };
  }

  openDecoForTab(tabId: number): void {
    const tab = this.tabById(tabId);
    if (!tab || tab.kind === "template") return;
    const rowId =
      tab.kind === "draft"
        ? `draft:${tab.key}`
        : isAbsoluteKey(tab.key)
          ? `loose:${tab.id}`
          : tab.key;
    this.openDecoPicker(tab.key, this.tabLabel(tab), false, rowId);
  }

  closeDecoPicker(): void {
    this.decoTarget = null;
  }

  openTagDialog(path: string, name: string): void {
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    this.closeDecoPicker();
    this.paletteOpen = false;
    this.shortcutsOpen = false;
    this.tagDialogTarget = { path, name };
  }

  openTagDialogForActive(): void {
    const tab = !this.startVisible ? this.active : undefined;
    if (!tab || tab.kind === "template") return;
    this.openTagDialog(tab.key, this.tabLabel(tab));
  }

  closeTagDialog(): void {
    if (!this.tagDialogTarget) return;
    this.tagDialogTarget = null;
    this.returnFocus();
  }

  /** Jump to 1-based `{ line, col }` in the active note buffer (spec 0021, AC-8/AC-11). */
  async jumpToLine(line: number, col = 1): Promise<void> {
    const tab = this.active;
    if (!tab) return;
    const text = this.editorTextOf(tab.id) ?? tab.text;
    const offset = offsetFromLineCol(text, line, col);
    await this.jumpToTabOffset(tab.id, offset, offset, true);
  }

  /** Open a note (workspace, draft, or loose) and jump to 1-based `{ line, col }`. */
  async jumpToPaletteSearchHit(
    path: string,
    line: number,
    col: number,
  ): Promise<void> {
    const existingIdx = this.findNote(path);
    if (existingIdx >= 0) {
      const existing = this.tabs[existingIdx];
      if (!existing) return;
      const text = this.editorTextOf(existing.id) ?? existing.text;
      const offset = offsetFromLineCol(text, line, col);
      await this.jumpToTabOffset(existing.id, offset, offset, true);
      return;
    }
    const draft = this.drafts.find(
      (d) => normalizeMetaKey(d.path) === normalizeMetaKey(path),
    );
    if (draft) {
      await this.openSidebarRow(`draft:${draft.path}`);
    } else {
      await this.openNote(path);
    }
    // Jump only when the requested note really opened: after a failed open
    // the active tab is some other note, and its caret must stay put.
    const openedIdx = this.findNote(path);
    const tab = openedIdx >= 0 ? this.tabs[openedIdx] : undefined;
    if (!tab || this.active?.id !== tab.id) return;
    const text = this.editorTextOf(tab.id) ?? tab.text;
    const offset = offsetFromLineCol(text, line, col);
    await this.jumpToTabOffset(tab.id, offset, offset, true);
  }

  /** Search workspace files on disk and merge open dirty/draft/loose buffers (AC-9). */
  async searchPaletteFiles(
    query: string,
  ): Promise<readonly PaletteSearchHit[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const maxPerNote = 6;
    const maxTotal = 60;
    let diskHits: PaletteSearchHit[] = [];
    if (this.rootName) {
      try {
        diskHits = await api.searchNotesPalette(trimmed, maxPerNote, maxTotal);
      } catch {
        diskHits = [];
      }
    }
    const openTabs: BufferSearchSource[] = [];
    for (const tab of this.tabs) {
      if (tab.kind === "template") continue;
      const source = this.editorTextOf(tab.id) ?? tab.text;
      const inWorkspace =
        Boolean(this.rootName) &&
        tab.kind === "note" &&
        !isAbsoluteKey(tab.key);
      openTabs.push({
        path: tab.key,
        source,
        dirty: tab.dirty || tab.savePhase !== "saved",
        inWorkspace,
      });
    }
    return mergePaletteSearchHits(
      diskHits,
      openTabs,
      trimmed,
      maxPerNote,
      maxTotal,
    );
  }

  /** Create a titled note from the universal palette quick-create row (AC-7). */
  createTitledNoteFromPalette(title: string): Promise<void> {
    if (!this.rootName) return Promise.resolve();
    return this.run(async () => {
      try {
        const created = await api.createTitledNote(this.selectedFolder, title);
        await this.refreshTree();
        void this.refreshWorkspaceRefs();
        void this.refreshMetadata();
        await this.addTab("note", created.path, created.text);
        await this.refreshRecents();
      } catch (error) {
        this.notify("err", this.commandStatus(error, this.labels.actionFailed));
      }
    });
  }

  openShortcuts(): void {
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    this.palette = "closed";
    if (this.shortcutsOpen) {
      this.shortcutsOpen = false;
      this.returnFocus();
      return;
    }
    this.shortcutsOpen = true;
  }

  closeShortcuts(): void {
    if (!this.shortcutsOpen) return;
    this.shortcutsOpen = false;
    this.returnFocus();
  }

  /** A note that already has a path saves in place. A draft opens Save As. */
  saveAs(): Promise<void> {
    return this.saveActive();
  }

  setTheme(next: AppTheme): Promise<void> {
    return this.writeSettings(() => api.setTheme(next));
  }

  setPageColor(next: NotePageColor): Promise<void> {
    return this.writeSettings(() => api.setPageColor(next));
  }

  setFonts(source: string, render: string): Promise<void> {
    return this.writeSettings(() => api.setFonts(source, render));
  }

  setSetting(change: SettingChange): Promise<void> {
    return this.writeSettings(() => api.setSetting(change));
  }

  /** Labels and state for the float-mode pin button on each panel (spec 0020). */
  pinInfo(panel: FloatPanelKind): {
    pinned: boolean;
    label: string;
    tip: string;
  } {
    const autohide =
      panel === "top"
        ? this.topAutohide
        : panel === "sb"
          ? this.sbAutohide
          : panel === "status"
            ? this.statusAutohide
            : this.vtbAutohide;
    const pinned = !autohide;
    const what =
      panel === "top"
        ? m.pin_what_top()
        : panel === "sb"
          ? m.pin_what_sb()
          : panel === "status"
            ? m.pin_what_status()
            : m.pin_what_vtb();
    return {
      pinned,
      label: m.pin_panel({ what }),
      tip: pinned ? m.pin_unpin_tip({ what }) : m.pin_pin_tip({ what }),
    };
  }

  setUiStyle(next: UiStyle): Promise<void> {
    return this.setSetting({ key: "ui_style", value: next });
  }

  toggleUiStyle(): Promise<void> {
    return this.setUiStyle(this.uiStyle === "float" ? "fixed" : "float");
  }

  setFloatShow(panel: FloatPanelKind, show: boolean): void {
    if (panel === "top") this.floatShowTop = show;
    else if (panel === "sb") this.floatShowSb = show;
    else if (panel === "status") this.floatShowDock = show;
    else this.floatShowVtb = show;
  }

  async setPanelAutohide(
    panel: FloatPanelKind,
    autohide: boolean,
  ): Promise<void> {
    const key =
      panel === "top"
        ? "top_autohide"
        : panel === "sb"
          ? "sb_autohide"
          : panel === "status"
            ? "status_autohide"
            : "vtb_autohide";
    // Keep a freshly unpinned panel visible until the pointer leaves (spec 0020 AC-5).
    // When pinning, wait until the setting applies before clearing floatShow so the panel never flickers out.
    if (autohide) this.setFloatShow(panel, true);
    await this.setSetting({ key, value: autohide });
    if (!autohide) this.setFloatShow(panel, false);
  }

  togglePanelPin(panel: FloatPanelKind): Promise<void> {
    const currentAutohide =
      panel === "top"
        ? this.topAutohide
        : panel === "sb"
          ? this.sbAutohide
          : panel === "status"
            ? this.statusAutohide
            : this.vtbAutohide;
    return this.setPanelAutohide(panel, !currentAutohide);
  }

  /** Sends the full override map, unknown ids included, so Rust keeps them. */
  setKeys(next: Record<string, string>): Promise<void> {
    return this.writeSettings(() => api.setKeys(next));
  }

  /**
   * Saves the startup view and shows it now. A switch from the toolbar or a
   * shortcut goes through `setView` alone and is not written.
   */
  setStartView(next: NoteView): Promise<void> {
    return this.run(async () => {
      try {
        this.applySettings(
          await api.setSetting({ key: "view", value: settingFromView(next) }),
        );
        this.settingsError = "";
        this.setView(next);
      } catch (error) {
        this.settingsFailed(error);
      }
    });
  }

  /** Writes one change through Rust, then shows what Rust saved. */
  private writeSettings(write: () => Promise<Settings>): Promise<void> {
    return this.run(async () => {
      try {
        this.applySettings(await write());
        this.settingsError = "";
      } catch (error) {
        this.settingsFailed(error);
      }
    });
  }

  focusSearch(): void {
    if (!this.rootName) {
      this.notify("info", m.search_no_folder());
      return;
    }
    if (this.sidebarCollapsed) this.sidebarCollapsed = false;
    const st = this.editor?.getState();
    const main = st?.selection.main;
    const sel =
      main && !main.empty ? st.sliceDoc(main.from, main.to).trim() : "";
    if (
      sel &&
      !sel.includes("\n") &&
      !sel.includes("\r") &&
      sel.length <= 120 &&
      sel !== this.searchQuery
    ) {
      this.searchQuery = sel;
      this.searchActiveIndex = -1;
      this.searchCollapsed = [];
      this.runSearch();
    }
    queueMicrotask(() => {
      const input = document.querySelector<HTMLInputElement>(
        "input.sidebar-search",
      );
      input?.focus();
      input?.select();
    });
  }

  /**
   * One format action on the live editor, from the toolbar, the palette, or
   * an editor chord. The colour action opens the colour menu; clear with no
   * selection only tells the student (AC-26).
   */
  runEditorFormat(action: FormatAction): void {
    const editor = this.editor;
    if (!editor) return;
    this.selectionToolbar = null;
    if (action === "link") {
      this.openLinkDialog();
      return;
    }
    if (action === "table") {
      this.openTableDialog();
      return;
    }
    if (action === "color") {
      editor.closeSuggest();
      this.closeSpellMenu(false);
      this.colorMenuOpen = true;
      return;
    }
    if (action === "clear") {
      const place = editor.getPlace();
      if (place.anchor === place.head) {
        this.notify("info", m.fmt_clear_none());
        editor.focus();
        return;
      }
    }
    runFormat(editor, action, this.formatOptions(action));
    editor.focus();
  }

  private formatOptions(action: FormatAction): FormatOptions | undefined {
    switch (action) {
      case "table":
        return { rows: 2, cols: 3 };
      case "term":
        return { sample: m.fmt_term_sample() };
      case "footnote":
        return { sample: m.fmt_footnote_sample() };
      case "align-center":
      case "align-right":
        return { sample: m.fmt_align_sample() };
      case "date":
        return { date: formatTodayText(Date.now(), this.locale) };
      default:
        return undefined;
    }
  }

  /**
   * A swatch of the colour menu (AC-27). `null` is Domyślny, which runs
   * clear formatting.
   */
  applySwatch(kind: "text" | "highlight", color: SwatchColor | null): void {
    this.colorMenuOpen = false;
    const editor = this.editor;
    if (!editor) return;
    if (color === null) {
      this.runEditorFormat("clear");
      return;
    }
    const place = editor.getPlace();
    const edit = colorEdit(
      editor.getText(),
      place.anchor,
      place.head,
      kind,
      color,
    );
    editor.replaceRange(
      edit.from,
      edit.to,
      edit.insert,
      edit.anchor,
      edit.head,
    );
    editor.focus();
  }

  /**
   * Run a palette action. Returns true when another overlay should stay up,
   * so the palette does not also steal focus on the way out.
   */
  perform(id: string): boolean {
    if (id === "show-palette") {
      this.openPaletteMode(">", null);
      return this.paletteOpen;
    }
    if (id === "go-to-note") {
      this.openPaletteMode("", null);
      return this.paletteOpen;
    }
    if (id === "go-to-line") {
      this.openPaletteMode(":", null);
      return this.paletteOpen;
    }
    if (id === "manage-tags") {
      this.openTagDialogForActive();
      return this.tagDialogTarget !== null;
    }
    if (id === "show-shortcuts") {
      this.openShortcuts();
      return this.shortcutsOpen;
    }
    if (id.startsWith("tab:")) {
      const tabId = Number(id.slice(4));
      if (Number.isInteger(tabId)) void this.focusTab(tabId);
      return false;
    }
    if (id.startsWith("path:")) {
      void this.openNote(decodeURIComponent(id.slice(5)));
      return false;
    }
    const format = formatOf(id);
    if (format && this.editor) {
      if (format === "link") {
        this.palette = "closed";
        this.openLinkDialog();
        return this.linkDialogOpen;
      }
      if (format === "table") {
        this.palette = "closed";
        this.openTableDialog();
        return this.tableDialogOpen;
      }
      this.runEditorFormat(format);
      return this.colorMenuOpen;
    }
    switch (id) {
      case "new-note":
        this.palette = "closed";
        void this.requestNewNote();
        return true;
      case "open-note":
        void this.openLoose();
        return false;
      case "close-folder":
        void this.closeFolder();
        return false;
      case "open-folder":
        void this.openFolder();
        return false;
      case "save":
        void this.saveActive();
        return false;
      case "save-as":
        void this.saveAs();
        return false;
      case "close-tab":
        // The start page hides the active tab; it must not close unseen.
        if (this.active && !this.startShown) void this.closeTab(this.active.id);
        return false;
      case "reopen-tab":
        void this.reopenTab();
        return false;
      case "next-tab":
        void this.cycleTabs(false);
        return false;
      case "previous-tab":
        void this.cycleTabs(true);
        return false;
      case "toggle-sidebar":
        this.toggleSidebar();
        return false;
      case "toggle-problems":
        this.toggleProblems();
        return false;
      case "toggle-ui-style":
        void this.toggleUiStyle();
        return false;
      case "show-start":
        this.toggleStart();
        return false;
      case "view-page":
        this.setView("rendered");
        this.editor?.focus();
        return false;
      case "view-source":
        this.setView("source");
        this.editor?.focus();
        return false;
      case "view-split":
        this.setView("split");
        this.editor?.focus();
        return false;
      case "export-pdf":
        void this.exportPdf();
        return false;
      case "search-notes":
        this.palette = "closed";
        this.focusSearch();
        return true;
      case "settings":
        if (this.settingsOpen) this.closeSettings();
        else this.openSettings();
        return true;
      case "theme-system":
        void this.setTheme("system");
        return false;
      case "theme-light":
        void this.setTheme("light");
        return false;
      case "theme-dark":
        void this.setTheme("dark");
        return false;
      case "cycle-theme":
        void this.cycleTheme();
        return false;
      case "page-white":
        void this.setPageColor("white");
        return false;
      case "page-beige":
        void this.setPageColor("beige");
        return false;
      case "page-graphite":
        void this.setPageColor("graphite");
        return false;
      case "page-oled":
        void this.setPageColor("oled");
        return false;
      case "language-pl":
        void this.changeLocale("pl");
        return false;
      case "language-en":
        void this.changeLocale("en");
        return false;
      case "insert-symbol":
        if (this.symbolsOpen) {
          this.closeSymbols();
          return false;
        }
        if (!this.canOpenSymbols) return false;
        // The palette steps aside without taking focus back to the editor.
        this.palette = "closed";
        this.openSymbols();
        return true;
      case "insert-image":
        if (this.imageDialogOpen) {
          this.closeImageDialog();
          return false;
        }
        if (!this.canOpenInsertDialog) return false;
        this.palette = "closed";
        this.openImageDialog();
        return true;
      case "undo":
        this.editor?.undo();
        this.editor?.focus();
        return false;
      case "redo":
        this.editor?.redo();
        this.editor?.focus();
        return false;
      case "trigger-suggest":
        if (!this.canTriggerSuggest()) return false;
        this.palette = "closed";
        requestAnimationFrame(() => {
          if (!this.canTriggerSuggest() || this.palette !== "closed") return;
          this.editor?.focus();
          this.editor?.triggerSuggest();
        });
        return true;
      case "spell-fix":
        if (!this.canTriggerSuggest() || !this.spellcheckEnabled) return false;
        this.palette = "closed";
        requestAnimationFrame(() => {
          if (
            !this.canTriggerSuggest() ||
            !this.spellcheckEnabled ||
            this.palette !== "closed"
          ) {
            return;
          }
          this.editor?.focus();
          this.editor?.openSpellFixAtCaret();
        });
        return true;
      default:
        return false;
    }
  }

  private canTriggerSuggest(): boolean {
    return (
      !this.startVisible &&
      this.editor !== undefined &&
      !this.settingsOpen &&
      !this.symbolsOpen &&
      !this.linkDialogOpen &&
      !this.imageDialogOpen &&
      !this.tableDialogOpen &&
      !this.shortcutsOpen &&
      !this.newNoteOpen &&
      this.pendingDelete === ""
    );
  }

  private returnFocus(): void {
    queueMicrotask(() => this.editor?.focus());
  }

  /** The packages in the Typst download cache. Rust picks the folder. */
  listPackages(): Promise<PackageInfo[]> {
    return api.listPackages();
  }

  /** Empties the download cache and returns the bytes freed. */
  async clearPackages(): Promise<number> {
    const cleared = await api.clearPackageCache();
    return cleared.freed_bytes ?? 0;
  }

  /** The app version Tauri reports, for the About section. */
  appVersion(): Promise<string> {
    return getVersion();
  }

  /** The About button: the modal steps aside and the shortcut sheet opens. */
  showShortcutsFromSettings(): void {
    this.closeSettings();
    this.palette = "closed";
    this.shortcutsOpen = true;
  }

  /** The settings file path and its raw text. Rust picks the file. */
  readSettingsFile(): Promise<SettingsFileText> {
    return api.readSettingsFile();
  }

  /**
   * Saves every open draft, lets Rust pick a new drafts folder and move the
   * drafts there, then points draft tabs at their new paths. Returns how many
   * drafts moved, or null when the picker was cancelled. A refusal or a
   * failed move throws Rust's words, and nothing changed on disk.
   */
  changeDraftsDir(): Promise<number | null> {
    return this.run(async () => {
      await this.flushAll();
      await this.saveChain;
      // An empty draft is never flushed. Its tab follows the move, and its
      // text is written to the new path later, so it does not block.
      const kept = this.tabs.filter((tab) => !this.disposable(tab));
      if (hasUnsavedDraft(kept)) throw new Error(DRAFTS_UNSAVED);
      // The picker blurs the window. A blur save must not write a draft
      // while it is on the way to the new folder.
      this.autosave.cancel();
      this.draftDialog = true;
      try {
        const result = await api.chooseDraftsDir();
        if (!result) return null;
        this.tabs = retargetDraftTabs(this.tabs, result.moved);
        this.applySettings(result.settings);
        this.persist();
        void this.refreshDrafts();
        void this.refreshMetadata();
        if (this.active?.kind === "draft") void this.runRender();
        return result.moved.length;
      } finally {
        this.draftDialog = false;
      }
    });
  }

  /** Shows the saved settings: html attributes, the editor, and the modal. */
  applySettings(saved: Settings): void {
    const wasSpellcheck = this.spellcheckEnabled;
    this.settings = saved;
    this.theme = asTheme(saved.theme);
    this.storedPageColor = asPageColor(saved.page_color);
    this.pageFollow = saved.page_follow;
    this.accent = asAccent(saved.accent);
    this.uiSize = asUiSize(saved.ui_size);
    this.uiStyle = asUiStyle(saved.ui_style);
    this.topAutohide = saved.top_autohide;
    this.sbAutohide = saved.sb_autohide;
    this.statusAutohide = saved.status_autohide;
    this.vtbAutohide = saved.vtb_autohide;
    this.restoreTabs = saved.restore_tabs;
    this.sourceFont = saved.source_font || DEFAULT_SOURCE_FONT;
    this.renderFont = saved.render_font || DEFAULT_RENDER_FONT;
    applyDocumentTheme(this.theme);
    applyDocumentAccent(this.accent);
    applyDocumentUiSize(this.uiSize);
    applyDocumentUiStyle(this.uiStyle);
    applyDocumentAutohide({
      top: this.topAutohide,
      sb: this.sbAutohide,
      status: this.statusAutohide,
      vtb: this.vtbAutohide,
    });
    if (this.uiStyle !== "float") {
      this.floatShowTop = false;
      this.floatShowSb = false;
      this.floatShowDock = false;
      this.floatShowVtb = false;
    }
    this.editor?.setFonts({
      source: this.sourceFont,
      render: this.renderFont,
    });
    this.editor?.setPrefs(prefsFromSettings(saved));
    this.editor?.setKeys(bindingsFor(saved.keys));
    if (!saved.spellcheck) {
      this.cancelSpellcheck();
      this.closeSpellMenu(false);
      this.editor?.clearSpellIssues();
    } else if (!wasSpellcheck) {
      void this.runSpellcheck();
    }
    if (this.autosaveOff) this.autosave.cancel();
    // With preview tabs off every tab is a normal tab (AC-19).
    if (!saved.preview_tabs && this.tabs.some((tab) => tab.preview)) {
      this.tabs = this.tabs.map((tab) =>
        tab.preview ? { ...tab, preview: false } : tab,
      );
    }
  }

  private settingsFailed(error: unknown): void {
    const message = `${this.labels.saveFailed}: ${messageOf(error)}`;
    if (this.settingsOpen) this.settingsError = message;
    else this.notify("err", message);
  }

  changeLocale(next: AppLocale): Promise<void> {
    return this.run(async () => {
      try {
        const saved = await api.setLocale(next);
        this.locale = saved.locale === "en" ? "en" : "pl";
        applyLocale(this.locale);
        this.applySettings(saved);
        this.editor?.refreshSuggestLocale();
        this.editor?.refreshTableLocale?.();
        this.settingsError = "";
        await this.refreshTemplates();
      } catch (error) {
        this.settingsFailed(error);
      }
    });
  }

  private clearSearchResults(): void {
    this.searchHits = [];
    this.searchHitsQuery = "";
    this.searchTouched = false;
    this.searchPending = false;
    this.searchActiveIndex = -1;
    this.searchCollapsed = [];
  }

  clearSearch(refocus = false): void {
    this.searchQuery = "";
    this.clearSearchResults();
    if (refocus) {
      queueMicrotask(() => {
        document
          .querySelector<HTMLInputElement>("input.sidebar-search")
          ?.focus();
      });
    }
  }

  onSearchInput(value: string): void {
    if (!this.rootName) return;
    this.searchQuery = value;
    this.searchActiveIndex = -1;
    this.searchCollapsed = [];
    if (!value.trim()) {
      this.clearSearchResults();
      return;
    }
    this.scheduleSearch();
  }

  toggleSearchGroup(path: string): void {
    this.searchCollapsed = this.searchCollapsed.includes(path)
      ? this.searchCollapsed.filter((item) => item !== path)
      : [...this.searchCollapsed, path];
  }

  toggleAllSearchGroups(): void {
    const groups = this.searchGroups;
    if (groups.length === 0) return;
    const allCollapsed = groups.every((group) =>
      this.searchCollapsed.includes(group.path),
    );
    this.searchCollapsed = allCollapsed
      ? []
      : groups.map((group) => group.path);
  }

  openSearchHit(
    hit: SearchHitItem,
    options?: { pin?: boolean; keepSearchFocus?: boolean },
  ): Promise<void> {
    const matchQuery = this.searchHitsQuery;
    return this.run(async () => {
      this.searchActiveIndex = hit.index;
      if (this.searchCollapsed.includes(hit.path)) {
        this.searchCollapsed = this.searchCollapsed.filter(
          (item) => item !== hit.path,
        );
      }
      const pin = options?.pin ?? false;
      const keepSearchFocus = options?.keepSearchFocus ?? false;
      await this.openNoteNow(hit.path, this.previewTabsOn && !pin);
      const found = this.tabs[this.findNote(hit.path)];
      if (pin && found) this.pinTab(found.id);
      const tab = this.active;
      if (tab && tab.key === hit.path) {
        const { anchor, head } = findLineMatchOffset(
          tab.text,
          hit.line,
          matchQuery,
        );
        await this.jumpToTabOffset(tab.id, anchor, head, !keepSearchFocus);
      }
      if (keepSearchFocus) {
        queueMicrotask(() => {
          document
            .querySelector<HTMLInputElement>("input.sidebar-search")
            ?.focus();
        });
      }
    });
  }

  stepSearchHit(delta: 1 | -1, keepSearchFocus = false): Promise<void> {
    if (this.searchPending || this.searchHitsQuery !== this.searchQuery) {
      return Promise.resolve();
    }
    const groups = this.searchGroups;
    const flat = groups.flatMap((group) => group.hits);
    const next = nextHitIndex(this.searchActiveIndex, flat.length, delta);
    if (next < 0) return Promise.resolve();
    const target = flat[next];
    if (!target) return Promise.resolve();
    this.searchActiveIndex = target.index;
    if (this.searchCollapsed.includes(target.path)) {
      this.searchCollapsed = this.searchCollapsed.filter(
        (item) => item !== target.path,
      );
    }
    return this.openSearchHit(target, { keepSearchFocus });
  }

  toggleFolder(path: string): void {
    this.openFolders = this.openFolders.includes(path)
      ? this.openFolders.filter((folder) => folder !== path)
      : [...this.openFolders, path];
  }

  chooseFolder(path: string): void {
    this.selectedFolder = path;
    if (!this.openFolders.includes(path)) {
      this.openFolders = [...this.openFolders, path];
    }
  }

  clearPlace(): void {
    this.selectedFolder = "";
  }

  /**
   * New folder (AC-13): the first free "Nowy folder" name among the siblings
   * in the tree, made through `create_folder`, then renamed in place.
   */
  newFolder(parent?: string): Promise<void> {
    return this.run(() => this.newFolderNow(parent));
  }

  /** Open a Luźne pliki or Szkice row, or a note of the tree (AC-8). */
  openSidebarRow(id: string): Promise<void> {
    if (id.startsWith("loose:")) {
      const tab = this.tabById(Number(id.slice("loose:".length)));
      return tab ? this.focusTab(tab.id) : Promise.resolve();
    }
    if (id.startsWith("draft:")) {
      const path = id.slice("draft:".length);
      return this.run(() => this.openDraftNow(path));
    }
    // A tree note opens as a preview tab while `preview_tabs` is on (AC-19).
    return this.run(() => this.openNoteNow(id, this.previewTabsOn));
  }

  /** Double click on a tree row keeps that note's preview tab (AC-19). */
  pinSidebarRow(id: string): Promise<void> {
    if (id.startsWith("loose:") || id.startsWith("draft:")) {
      return Promise.resolve();
    }
    // After the single click's open, which runs first through the same gate.
    return this.run(async () => {
      const found = this.tabs[this.findNote(id)];
      if (found) this.pinTab(found.id);
    });
  }

  /** F2 or Zmień nazwę on a row of the opened folder (AC-13). */
  startRename(path: string): void {
    const node = this.findTreeNode(path);
    if (!node) return;
    this.renamingPath = path;
    this.renamingKind = node.kind === "folder" ? "folder" : "note";
    this.renameValue = renameStem(path, this.renamingKind);
    this.renameError = "";
    this.pendingDelete = "";
    this.sidebarCollapsed = false;
  }

  cancelRename(): void {
    this.renamingPath = "";
    this.renameError = "";
  }

  applyRename(): Promise<void> {
    // Enter and the blur that follows must not rename twice.
    if (this.renameBusy || !this.renamingPath) return Promise.resolve();
    this.renameBusy = true;
    return this.run(() => this.applyRenameNow()).finally(() => {
      this.renameBusy = false;
    });
  }

  /** Zamknij folder (AC-40): open tabs stay, as loose files. */
  closeFolder(): Promise<void> {
    if (!this.rootName) return Promise.resolve();
    return this.run(() => this.closeFolderNow());
  }

  askDelete(path: string): void {
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    this.pendingDelete = path;
    this.renamingPath = "";
    this.sidebarCollapsed = false;
  }

  closeDelete(): void {
    this.pendingDelete = "";
  }

  confirmDelete(): Promise<void> {
    return this.run(() => this.confirmDeleteNow());
  }

  onWindowFocus(): Promise<void> {
    if (this.draftDialog) return Promise.resolve();
    if (this.rootName) void this.refreshWorkspaceRefs();
    return this.checkExternalChange();
  }

  onWindowBlur(): void {
    if (this.draftDialog) return;
    this.snapshotActive();
    const tab = this.active;
    if (!tab || tab.conflict || tab.savePhase === "saved") return;
    if (this.autosaveOff) return;
    const pending = this.autosave.take();
    const ticket = pending ?? this.ticketFor(tab);
    if (ticket) void this.enqueueSave(ticket, "auto");
  }

  onWindowKey(event: KeyboardEvent): void {
    // The recorder in the settings modal owns every key until it stops.
    if (this.recordingKeys) return;
    const action = windowActionId(event, this.bindings);
    if (this.newNoteOpen) {
      if (action === "toggle-problems") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // Esc closes the dialog through the layer registry (layers.ts).
      if (event.key === "Enter") {
        event.preventDefault();
        void this.confirmNewNote();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        this.moveHighlight(event.key === "ArrowDown" ? 1 : -1);
      }
      return;
    }
    if (this.symbolsOpen) {
      // The symbol dialog owns the keyboard (spec 0013, AC-7). Its arrows,
      // Enter, and Esc are its own. Only its shortcut closes it here, and
      // Ctrl+J is still swallowed so WebView2 never opens Downloads.
      if (action === "insert-symbol") {
        event.preventDefault();
        event.stopPropagation();
        this.closeSymbols();
      } else if (action === "toggle-problems") {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (this.linkDialogOpen) {
      // The link dialog owns the keyboard (spec 0016, AC-17). Ctrl+J is still
      // swallowed so WebView2 never opens Downloads.
      if (action === "toggle-problems") {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (this.tagDialogTarget !== null) {
      if (action === "toggle-problems") {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (this.imageDialogOpen) {
      if (action === "insert-image") {
        event.preventDefault();
        event.stopPropagation();
        this.closeImageDialog();
      } else if (action === "toggle-problems") {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (this.tableDialogOpen) {
      if (action === "toggle-problems") {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (this.settingsOpen) {
      // The modal owns the keyboard. Only its own shortcut closes it here.
      if (action === "settings") {
        event.preventDefault();
        event.stopPropagation();
        this.closeSettings();
      } else if (action === "toggle-problems") {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (action === "toggle-problems") {
      event.preventDefault();
      event.stopPropagation();
      const blocked =
        this.startVisible ||
        this.palette !== "closed" ||
        this.shortcutsOpen ||
        this.pendingDelete !== "" ||
        (typeof document !== "undefined" &&
          document.querySelector('dialog[open], [role="menu"], .pop') !== null);
      if (!blocked) this.toggleProblems();
      return;
    }
    if (action) {
      const overlay = this.palette !== "closed" || this.shortcutsOpen;
      const toggles =
        action === "show-palette" ||
        action === "go-to-note" ||
        action === "go-to-line" ||
        action === "show-shortcuts" ||
        action === "settings";
      if (overlay && !toggles) return;
      event.preventDefault();
      event.stopPropagation();
      this.perform(action);
    }
  }

  private watchStartup(): void {
    $effect(() => this.watchSystemTheme());
    $effect(() => {
      // Theme, `page_follow`, and a Windows switch can all change the shown colour.
      const color = this.pageColor;
      untrack(() => {
        this.editorShared.pageColor = color;
        this.editor?.setPageColor(color);
      });
    });
    $effect(() => {
      if (this.pendingStartupError === "") return;
      this.notify(
        "err",
        `${this.labels.openFailed}: ${this.pendingStartupError}`,
      );
      this.pendingStartupError = "";
    });
    $effect(() => {
      if (this.started) return;
      this.started = true;
      void this.boot();
      return this.listenForClose();
    });
  }

  private watchSystemTheme(): (() => void) | undefined {
    const query = darkQuery();
    if (!query) return undefined;
    const onChange = () => {
      this.systemDark = query.matches;
    };
    onChange();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }

  private listenForClose(): () => void {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    try {
      void getCurrentWindow()
        .onCloseRequested(async (event) => {
          event.preventDefault();
          // Rust closes the window by itself after a short wait, so a hang
          // or a failure here can never keep the window open for good.
          const ok = await this.run(() => this.settleAll());
          if (!ok) {
            // A save failed: keep the window open until the student decides.
            await api.holdClose().catch(() => undefined);
            return;
          }
          if (this.restoreTabs) {
            await this.writeSession().catch(() => undefined);
          }
          await getCurrentWindow().destroy();
        })
        .then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        })
        .catch(() => undefined);
    } catch {
      // A plain browser preview has no Tauri window.
    }
    return () => {
      disposed = true;
      unlisten?.();
    };
  }

  private async boot(): Promise<void> {
    void this.loadRecentSymbols();
    void this.ensureSuggestLoaded();
    await this.refreshTemplates();
    await this.refreshRecents();
    await this.refreshDrafts();
    void this.refreshMetadata();
    if (this.tabs.length > 0) return;
    // With `restore_tabs` off the stored session is not read and stays on
    // disk, so turning it back on restores it next time. Drafts that hold
    // text still open, because no other place in the app lists them.
    if (!this.restoreTabs) {
      try {
        const restored = await api.restoreDrafts();
        const files = restored.files.filter(
          (file) => file.draft && !isBlankDraft(file.text),
        );
        if (files.length > 0) this.installRestored({ ...restored, files });
        void this.refreshMetadata();
      } catch {
        // Unreadable drafts leave the welcome page as it is.
      }
      return;
    }
    try {
      this.installRestored(await api.restoreSession());
      void this.refreshMetadata();
    } catch {
      // A broken session opens the welcome page and shows no error.
    }
  }

  private installRestored(restored: SessionRestore): void {
    if (this.tabs.length > 0) return;
    const untitled = this.labels.untitled;
    const tabs = restored.files.map((file) => {
      this.nextId += 1;
      const kind: TabKind = file.template
        ? "template"
        : file.draft
          ? "draft"
          : "note";
      return createTab(this.nextId, kind, file.path, file.text, untitled);
    });
    this.tabs = tabs;
    const active =
      tabs.find(
        (tab) =>
          sessionToken(tab).toLowerCase() === restored.active.toLowerCase(),
      ) ?? tabs[0];
    this.activeId = active?.id ?? 0;
  }

  private run<T>(task: () => Promise<T>): Promise<T> {
    const run = this.gate.then(task, task);
    this.gate = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private cycle(index: number, backward: boolean): number {
    const length = this.tabs.length;
    if (length <= 0) return -1;
    const current = index < 0 ? 0 : index;
    const step = backward ? -1 : 1;
    return (current + step + length) % length;
  }

  private tabById(id: number): TabModel | undefined {
    return this.tabs.find((tab) => tab.id === id);
  }

  private tabForTicket(ticket: SaveTicket): TabModel | undefined {
    return this.tabs.find(
      (tab) => tab.epoch === ticket.id && sessionToken(tab) === ticket.path,
    );
  }

  private patch(id: number, change: Partial<TabModel>): void {
    this.tabs = this.tabs.map((tab) =>
      tab.id === id ? { ...tab, ...change } : tab,
    );
  }

  private findNote(path: string): number {
    return this.tabs.findIndex(
      (tab) => tab.kind !== "template" && pathsMatch(tab.key, path),
    );
  }

  private tabIsCurrent(path: string): boolean {
    const tab = this.active;
    return Boolean(tab && tab.kind !== "template" && pathsMatch(tab.key, path));
  }

  private tabIsDirty(path: string): boolean {
    return this.tabs.some(
      (tab) =>
        tab.kind !== "template" &&
        pathsMatch(tab.key, path) &&
        (tab.dirty || tab.conflict || tab.savePhase !== "saved"),
    );
  }

  private tabHasConflict(path: string): boolean {
    return this.tabs.some(
      (tab) =>
        tab.kind !== "template" && pathsMatch(tab.key, path) && tab.conflict,
    );
  }

  private compactNoteMenu(rowId: string, path: string, name: string) {
    void this.locale;
    const entries: MenuEntry[] = [
      {
        label: m.menu_deco(),
        icon: "palette" as const,
        onclick: () => this.openDecoPicker(path, name, false, rowId),
      },
      {
        label: m.menu_tags(),
        icon: "tag" as const,
        onclick: () => this.openTagDialog(path, name),
      },
    ];
    return {
      menuLabel: `${this.labels.rowMenu} ${name}`,
      menu: entries,
    };
  }

  private entryMenu(path: string, name: string, kind: "folder" | "note") {
    void this.locale;
    const entries: MenuEntry[] = [
      {
        label: m.menu_rename(),
        icon: "rename" as const,
        onclick: () => this.startRename(path),
      },
    ];
    if (kind === "note") {
      entries.push({
        label: m.menu_duplicate(),
        icon: "copy" as const,
        onclick: () => void this.duplicateNote(path),
      });
    }
    entries.push({
      label: m.menu_deco(),
      icon: "palette" as const,
      onclick: () => this.openDecoPicker(path, name, kind === "folder", path),
    });
    if (kind === "note") {
      entries.push({
        label: m.menu_tags(),
        icon: "tag" as const,
        onclick: () => this.openTagDialog(path, name),
      });
    }
    entries.push(
      {
        label: m.menu_reveal_explorer(),
        icon: "openFolder" as const,
        onclick: () => void this.revealInExplorer(path),
      },
      { separator: true },
      {
        label: this.labels.delete,
        icon: "delete" as const,
        danger: true,
        onclick: () => this.askDelete(path),
      },
    );
    return {
      menuLabel: `${this.labels.rowMenu} ${name}`,
      menu: entries,
    };
  }

  /** Duplicate a note beside the original with a safe numbered name (spec 0019). */
  duplicateNote(path: string): Promise<void> {
    return this.run(async () => {
      const openIdx = this.findNote(path);
      const openTab = openIdx >= 0 ? this.tabs[openIdx] : undefined;
      if (openTab && !openTab.conflict && !openTab.saveFailed) {
        if (openTab.id === this.activeId) {
          await this.flushActive(false);
        } else {
          await this.flushAll();
        }
      }
      try {
        const created = await api.duplicateNote(path);
        await this.refreshTree();
        void this.refreshWorkspaceRefs();
        void this.refreshMetadata();
        this.focusRow(created.path);
        this.notify(
          "ok",
          m.duplicate_created({ name: fileName(created.path) }),
        );
      } catch (error) {
        this.notify("err", this.commandStatus(error, m.duplicate_failed()));
      }
    });
  }

  /** Highlight a note, subfolder, or workspace root in Windows Explorer (spec 0019). */
  revealInExplorer(path: string): Promise<void> {
    return this.run(async () => {
      try {
        await api.revealInExplorer(path);
      } catch (error) {
        this.notify("err", `${m.reveal_failed()}: ${messageOf(error)}`);
      }
    });
  }

  private shippedTitle(stem: string): string {
    switch (stem) {
      case "lecture":
        return this.labels.templateLecture;
      case "problem-set":
        return this.labels.templateProblemSet;
      case "lab":
        return this.labels.templateLab;
      case "definitions":
        return this.labels.templateDefinitions;
      case "proof":
        return this.labels.templateProof;
      case "example":
        return this.labels.templateExample;
      case "review":
        return this.labels.templateReview;
      case "reading":
        return this.labels.templateReading;
      case "project":
        return this.labels.templateProject;
      case "formulas":
        return this.labels.templateFormulas;
      default:
        return stem;
    }
  }

  private commandStatus(error: unknown, fallback: string): string {
    const message = messageOf(error);
    if (message.startsWith("note-names-exhausted:")) {
      return this.labels.noteNamesExhausted;
    }
    if (message.startsWith("template-names-exhausted:")) {
      return this.labels.templateNamesExhausted;
    }
    if (message.startsWith("draft-names-exhausted:")) {
      return this.labels.draftNamesExhausted;
    }
    if (message.startsWith("image-refused:")) return this.labels.imageRefused;
    if (message.startsWith("metadata-read-only:")) {
      // Rust says "unsupported metadata schema version 2": keep the number.
      const rest = message.slice("metadata-read-only:".length);
      const version = /\d+/.exec(rest)?.[0] ?? "?";
      return m.meta_err_readonly({ version });
    }
    if (message.startsWith("metadata-corrupt:")) {
      return m.meta_err_corrupt();
    }
    if (message.startsWith("bad-tag-name:")) {
      return m.meta_err_bad_tag_name();
    }
    if (message.startsWith("too-many-tags:")) {
      return m.meta_err_too_many_tags();
    }
    return `${fallback}: ${message}`;
  }

  private ticketFor(tab: TabModel | undefined): SaveTicket | null {
    if (!tab) return null;
    const text = this.editorTextOf(tab.id) ?? tab.text;
    return {
      id: tab.epoch,
      path: sessionToken(tab),
      revision: tab.revision,
      text,
    };
  }

  private get autosaveOff(): boolean {
    return this.settings?.autosave === false;
  }

  private scheduleAutosave(): void {
    if (this.autosaveOff) return;
    const ticket = this.ticketFor(this.active);
    if (!ticket || this.active?.conflict) return;
    this.autosave.schedule(ticket, (pending) => {
      void this.enqueueSave(pending, "auto");
    });
  }

  private enqueueSave(ticket: SaveTicket, origin: SaveOrigin): Promise<void> {
    const run = this.saveChain.then(() => this.runSave(ticket, origin));
    this.saveChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async runSave(ticket: SaveTicket, origin: SaveOrigin): Promise<void> {
    const tab = this.tabForTicket(ticket);
    if (!tab) return;
    const open = this.openOf(tab);
    if (!shouldRunSave(open, ticket, tab.conflict, tab.savePhase, origin)) {
      return;
    }
    const serial = ++this.saveSerial;
    const phaseBefore = tab.savePhase;
    this.patch(tab.id, { savePhase: "saving" });
    try {
      if (tab.kind === "template") {
        await api.saveTemplate(tab.key, ticket.text, origin === "force");
      } else {
        await api.saveNote(ticket.path, ticket.text, origin === "force");
      }
      const saved = this.tabForTicket(ticket);
      if (!saved) return;
      const openNow = this.openOf(saved);
      if (!shouldApplySaveResult(openNow, ticket, serial, this.saveSerial)) {
        return;
      }
      const textNow = this.editorTextOf(saved.id) ?? saved.text;
      if (savedTextIsCurrent(openNow, ticket, textNow)) {
        this.patch(saved.id, {
          text: ticket.text,
          conflict: false,
          reloadArmed: false,
          saveFailed: false,
          dirty: false,
          savePhase: "saved",
        });
        if (origin !== "auto" && this.activeId === saved.id) {
          this.notify("ok", this.labels.saved);
        }
        if (saved.kind !== "template" && this.rootName) {
          void this.refreshWorkspaceRefs();
        }
      } else {
        this.patch(saved.id, {
          text: textNow,
          conflict: false,
          reloadArmed: false,
          saveFailed: false,
          savePhase: "unsaved",
          dirty: true,
        });
        if (saved.id === this.activeId) {
          this.rememberEditor(saved.id);
          this.scheduleAutosave();
        }
      }
    } catch (error) {
      const failed = this.tabForTicket(ticket);
      if (!failed) return;
      const openNow = this.openOf(failed);
      if (!shouldApplySaveResult(openNow, ticket, serial, this.saveSerial)) {
        return;
      }
      if (isExternalChange(error)) {
        const textNow = this.editorTextOf(failed.id) ?? failed.text;
        const stillThatWrite = savedTextIsCurrent(openNow, ticket, textNow);
        this.patch(failed.id, {
          conflict: true,
          reloadArmed: false,
          savePhase:
            stillThatWrite && phaseBefore !== "unsaved" ? "saved" : "unsaved",
        });
        if (failed.id === this.activeId) this.autosave.cancel();
        if (!failed.conflict) this.conflictToast(failed.id);
        return;
      }
      this.patch(failed.id, {
        savePhase: "unsaved",
        saveFailed: true,
        dirty: true,
      });
      if (!failed.saveFailed) this.failedToast(failed.id);
    }
  }

  /** The first sign of a disk conflict on a tab: an err toast with Pokaż (AC-21). */
  private conflictToast(id: number): void {
    const tab = this.tabById(id);
    if (!tab) return;
    this.notify("err", m.toast_conflict({ file: tab.title }), {
      label: m.toast_show(),
      run: () => void this.focusTab(id),
    });
  }

  /** The first failed save of a tab: an err toast with Spróbuj ponownie (AC-21). */
  private failedToast(id: number): void {
    const tab = this.tabById(id);
    if (!tab) return;
    this.notify("err", m.toast_failed({ file: tab.title }), {
      label: m.banner_retry(),
      run: () => void this.retrySave(id),
    });
  }

  /** The banner's and the toast's Spróbuj ponownie: that tab, saved again. */
  retrySave(id: number): Promise<void> {
    return this.run(async () => {
      if (!this.tabById(id)) return;
      if (this.activeId !== id) await this.focusTabNow(id);
      if (this.activeId !== id) return;
      await this.saveActiveNow(true);
    });
  }

  private openOf(tab: TabModel): OpenNote {
    return {
      id: tab.epoch,
      path: sessionToken(tab),
      revision: tab.revision,
    };
  }

  private async flushActive(block: boolean): Promise<boolean> {
    this.snapshotActive();
    const tab = this.active;
    if (!tab) return true;
    if (block && this.leaveApproved.has(tab.id)) {
      this.leaveApproved.delete(tab.id);
      this.autosave.cancel();
      return true;
    }
    if (tab.conflict) return !block;
    const pending = this.autosave.take();
    if (pending) await this.enqueueSave(pending, "auto");
    await this.saveChain;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const latest = this.tabById(tab.id);
      if (!latest || latest.conflict || latest.savePhase === "saved") break;
      const ticket = this.ticketFor(latest);
      if (!ticket) break;
      await this.enqueueSave(ticket, "auto");
    }
    const done = this.tabById(tab.id);
    if (!done) return true;
    if (
      block &&
      (done.conflict || done.saveFailed || done.savePhase !== "saved")
    ) {
      return false;
    }
    return true;
  }

  private async flushAll(): Promise<void> {
    for (const id of this.tabs.map((tab) => tab.id)) {
      const tab = this.tabById(id);
      if (!tab || tab.conflict || tab.savePhase === "saved") continue;
      if (this.disposable(tab)) continue;
      if (tab.id === this.activeId) await this.flushActive(false);
      else {
        await this.enqueueSave(
          {
            id: tab.epoch,
            path: sessionToken(tab),
            revision: tab.revision,
            text: tab.text,
          },
          "auto",
        );
      }
    }
  }

  private async settleAll(): Promise<boolean> {
    for (const tab of this.tabs) {
      if (tab.conflict || tab.saveFailed) {
        if (this.activeId !== tab.id) await this.focusTabNow(tab.id);
        return false;
      }
    }
    for (const tab of [...this.tabs]) {
      if (!this.disposable(tab)) continue;
      const removed = await this.dropDraft(tab.id);
      const still = this.tabById(tab.id);
      if (
        !removed &&
        still &&
        (still.conflict || still.saveFailed || this.disposable(still))
      ) {
        if (this.activeId !== still.id) await this.focusTabNow(still.id);
        return false;
      }
    }
    await this.flushAll();
    const blocked = this.tabs.find(
      (tab) => tab.conflict || tab.saveFailed || tab.savePhase !== "saved",
    );
    if (!blocked) return true;
    if (this.activeId !== blocked.id) await this.focusTabNow(blocked.id);
    return false;
  }

  private editorOptions(): EditorOptions {
    const notePath = this.active ? this.renderPath(this.active) : "";
    this.editorShared.notePath = notePath;
    this.editorShared.pageColor = this.pageColor;
    return {
      rendered: this.viewMode === "rendered",
      fonts: { source: this.sourceFont, render: this.renderFont },
      prefs: prefsFromSettings(this.settings),
      keys: this.bindings,
      notePath,
      pageColor: this.pageColor,
      services: this.editorShared.services,
      onNotice: this.editorShared.onNotice,
      shared: this.editorShared,
    };
  }

  private applyEditorChrome(): void {
    const notePath = this.active ? this.renderPath(this.active) : "";
    this.editorShared.notePath = notePath;
    this.editorShared.pageColor = this.pageColor;
    this.editor?.setRendered(this.viewMode === "rendered");
    this.editor?.setFonts({
      source: this.sourceFont,
      render: this.renderFont,
    });
    this.editor?.setPrefs(prefsFromSettings(this.settings));
    this.editor?.setKeys(this.bindings);
    this.editor?.setNotePath(notePath);
    this.editor?.setPageColor(this.pageColor);
  }

  /** The new-note dialog can move focus after it closes, so focus again. */
  private focusEditor(): void {
    const editor = this.editor;
    if (!editor) return;
    editor.focus();
    requestAnimationFrame(() => {
      if (this.editor === editor) editor.focus();
    });
  }

  private renderPath(tab: TabModel): string {
    return tab.kind === "template" ? "" : tab.key;
  }

  private liveText(tab: TabModel): string {
    return this.editorTextOf(tab.id) ?? tab.text;
  }

  /**
   * The editor text, only when the editor holds that tab's own document.
   * A save or snapshot never takes text loaded for another tab.
   */
  private editorTextOf(id: number): string | undefined {
    if (!id || id !== this.activeId || id !== this.editorTabId) return;
    return this.editor?.getText();
  }

  private disposable(tab: TabModel): boolean {
    if (tab.conflict || tab.saveFailed) return false;
    return draftIsDisposable({ ...tab, text: this.liveText(tab) });
  }

  private async dropDraft(id: number): Promise<boolean> {
    this.autosave.cancel();
    await this.saveChain;
    const tab = this.tabById(id);
    if (!tab || !this.disposable(tab)) return false;
    try {
      await api.discardDraft(tab.key);
    } catch (error) {
      this.notify("err", `${this.labels.actionFailed}: ${messageOf(error)}`);
      return false;
    }
    if (this.tabById(id)) this.removeTab(id);
    await this.refreshDrafts();
    void this.refreshMetadata();
    return true;
  }

  /** The editor's undo history, when it still shows this tab. */
  private rememberEditor(id: number): void {
    if (!id || this.activeId !== id || !this.editor) return;
    const tab = this.tabById(id);
    const state = readEditorState(this.editor);
    if (!tab || !storedEditorMatches(state.doc.toString(), tab.text)) return;
    this.editorStates.set(id, state);
  }

  private snapshotActive(): void {
    const tab = this.active;
    if (!tab || !this.editor || this.editorTabId !== tab.id) return;
    this.editor.flushActiveWidget?.();
    const state = readEditorState(this.editor);
    const text = state.doc.toString();
    const changed = text !== tab.text;
    this.patch(tab.id, {
      text,
      place: this.editor.getPlace(),
      ...(changed
        ? {
            dirty: true,
            savePhase: "unsaved" as const,
            revision: tab.revision + 1,
            preview: false,
          }
        : {}),
    });
    this.editorStates.set(tab.id, state);
    if (changed && !tab.conflict) this.scheduleAutosave();
  }

  private restoreEditor(id: number): void {
    const tab = this.tabById(id);
    if (!tab || !this.editor) return;
    const state = this.editorStates.get(id);
    if (state && storedEditorMatches(state.doc.toString(), tab.text)) {
      writeEditorState(this.editor, state);
    } else {
      this.editorStates.delete(id);
      replaceEditorText(this.editor, tab.text, this.editorOptions());
    }
    this.editorTabId = id;
    this.applyEditorChrome();
    this.rememberEditor(id);
  }

  private showCached(id: number): void {
    const cached = this.pages.get(id);
    this.pageUrls = cached?.urls ?? [];
    this.diagnostics =
      this.tabDiagnostics[id]?.diagnostics ?? cached?.diagnostics ?? [];
  }

  private setTabDiagnostics(
    id: number,
    diagnostics: RenderDiagnostic[],
    sentSource: string,
  ): void {
    this.tabDiagnostics = {
      ...this.tabDiagnostics,
      [id]: { diagnostics: [...diagnostics], sentSource },
    };
  }

  private clearTabDiagnostics(id: number): void {
    if (!(id in this.tabDiagnostics)) return;
    const next = { ...this.tabDiagnostics };
    delete next[id];
    this.tabDiagnostics = next;
  }

  /** Keeps the tab strip's error underline in step with a tab's diagnostics. */
  private markErrors(id: number, diagnostics: RenderDiagnostic[]): void {
    const has = diagnostics.some((item) => item.severity === "error");
    if (has === this.errorTabs.includes(id)) return;
    this.errorTabs = has
      ? [...this.errorTabs, id]
      : this.errorTabs.filter((item) => item !== id);
  }

  private dropPages(id: number): void {
    this.markErrors(id, []);
    this.clearTabDiagnostics(id);
    const cached = this.pages.get(id);
    if (!cached) {
      if (this.activeId === id) {
        this.pageUrls = [];
        this.diagnostics = [];
      }
      return;
    }
    for (const url of cached.urls) URL.revokeObjectURL(url);
    this.pages.delete(id);
    if (this.activeId === id) {
      this.pageUrls = [];
      this.diagnostics = [];
    }
  }

  private async focusTabNow(id: number): Promise<void> {
    this.editor?.flushActiveWidget?.();
    if (id === this.activeId) {
      this.startShown = false;
      this.snapshotActive();
      this.focusEditor();
      return;
    }
    const next = this.tabById(id);
    if (!next) return;
    this.editor?.closeSuggest();
    this.closeSpellMenu(false);
    this.cancelSpellcheck();
    await this.flushActive(false);
    if (!this.tabById(id) || this.activeId === id) return;
    this.activeId = id;
    // A tab that takes focus ends the start page (AC-34).
    this.startShown = false;
    this.restoreEditor(id);
    this.showCached(id);
    this.focusEditor();
    this.persist();
    void this.runRender();
    void this.refreshNoteRefs();
    void this.runSpellcheck();
  }

  private async closeTabNow(id: number): Promise<void> {
    if (this.activeId === id) this.snapshotActive();
    let tab = this.tabById(id);
    if (!tab) return;
    if (this.disposable(tab)) {
      const removed = await this.dropDraft(id);
      const latest = this.tabById(id);
      if (removed || !latest || this.disposable(latest)) return;
      tab = latest;
    }
    if (this.activeId !== id) {
      if (tab.conflict || tab.saveFailed) {
        await this.focusTabNow(id);
        return;
      }
      if (tab.savePhase !== "saved") {
        await this.enqueueSave(
          {
            id: tab.epoch,
            path: sessionToken(tab),
            revision: tab.revision,
            text: tab.text,
          },
          "auto",
        );
      }
      const latest = this.tabById(id);
      if (
        !latest ||
        latest.conflict ||
        latest.saveFailed ||
        latest.savePhase !== "saved"
      ) {
        await this.focusTabNow(id);
        return;
      }
    } else if (!(await this.flushActive(true))) {
      return;
    }
    const closed = this.tabById(id);
    // Only notes go on the reopen stack; drafts and templates do not (AC-18).
    if (closed?.kind === "note") {
      this.closedTabs = pushClosed(this.closedTabs, closed.key);
    }
    this.removeTab(id);
  }

  private removeTab(id: number): void {
    const index = this.tabs.findIndex((tab) => tab.id === id);
    if (index < 0) return;
    const wasActive = this.activeId === id;
    const next = neighborIndex(this.tabs.length, index);
    this.dropPages(id);
    this.editorStates.delete(id);
    this.leaveApproved.delete(id);
    this.tabs = this.tabs.filter((tab) => tab.id !== id);
    if (wasActive) {
      this.editor?.closeSuggest();
      this.closeSpellMenu(false);
      this.cancelSpellcheck();
      // The closed note stays in the editor until a neighbour is loaded or the
      // editor goes away. It must never be snapshotted or saved again.
      this.editorTabId = 0;
      const neighbor = next >= 0 ? this.tabs[next] : undefined;
      this.activeId = neighbor?.id ?? 0;
      if (neighbor) {
        this.restoreEditor(neighbor.id);
        this.showCached(neighbor.id);
        this.focusEditor();
        void this.runRender();
        void this.refreshNoteRefs();
        void this.runSpellcheck();
      } else {
        this.noteRefsTurn += 1;
        this.noteRefs = null;
        this.noteRefsPending = null;
      }
    }
    this.persist();
  }

  private async addTab(
    kind: TabKind,
    key: string,
    text: string,
    status?: string,
  ): Promise<void> {
    const existing =
      kind === "template"
        ? findTabByKey(this.tabs, "template", key)
        : this.findNote(key);
    if (existing >= 0) {
      const found = this.tabs[existing];
      if (found) await this.focusTabNow(found.id);
      return;
    }
    this.nextId += 1;
    const tab = createTab(this.nextId, kind, key, text, this.labels.untitled);
    this.tabs = [...this.tabs, tab];
    await this.focusTabNow(tab.id);
    if (status) this.notify("ok", status);
    this.persist();
  }

  private async createDraft(): Promise<void> {
    try {
      const note = await api.createDraft();
      await this.addTab(note.draft ? "draft" : "note", note.path, note.text);
      await this.refreshDrafts();
      void this.refreshMetadata();
    } catch (error) {
      this.notify("err", this.commandStatus(error, this.labels.actionFailed));
    }
  }

  private async openLooseNow(): Promise<void> {
    try {
      const note = await api.openLooseFile();
      if (!note) return;
      await this.addTab(note.draft ? "draft" : "note", note.path, note.text);
      if (!note.draft) await this.refreshRecents();
      void this.refreshMetadata();
    } catch (error) {
      this.notify("err", `${this.labels.openFailed}: ${messageOf(error)}`);
    }
  }

  private async openNoteNow(path: string, preview = false): Promise<void> {
    const existing = this.findNote(path);
    if (existing >= 0) {
      const found = this.tabs[existing];
      if (found) await this.focusTabNow(found.id);
      return;
    }
    await this.flushActive(false);
    try {
      const note = await api.openNote(path);
      if (preview) await this.addPreviewTab(note.path, note.text);
      else await this.addTab("note", note.path, note.text);
      await this.refreshRecents();
    } catch (error) {
      this.notify("err", `${this.labels.openFailed}: ${messageOf(error)}`);
    }
  }

  /**
   * A single click in the tree (AC-19). The new preview tab takes the place
   * of the old one only when nothing in the old one waits for disk; else the
   * old one is kept as a normal tab. The new tab is focused before the old
   * one goes, so the editor never holds a tab that is being removed.
   */
  private async addPreviewTab(key: string, text: string): Promise<void> {
    const existing = this.findNote(key);
    if (existing >= 0) {
      const found = this.tabs[existing];
      if (found) await this.focusTabNow(found.id);
      return;
    }
    this.nextId += 1;
    const tab: TabModel = {
      ...createTab(this.nextId, "note", key, text, this.labels.untitled),
      preview: true,
    };
    const old = this.tabs.find((item) => item.preview);
    if (old && previewReplaceable(old, this.liveText(old))) {
      const at = this.tabs.findIndex((item) => item.id === old.id);
      const next = [...this.tabs];
      next.splice(at + 1, 0, tab);
      this.tabs = next;
      await this.focusTabNow(tab.id);
      const stale = this.tabById(old.id);
      if (stale && previewReplaceable(stale, this.liveText(stale))) {
        this.removeTab(old.id);
      } else if (stale) {
        this.patch(old.id, { preview: false });
      }
    } else {
      if (old) this.patch(old.id, { preview: false });
      this.tabs = [...this.tabs, tab];
      await this.focusTabNow(tab.id);
    }
    this.persist();
  }

  private async createBlankNote(folder = this.selectedFolder): Promise<void> {
    if (!this.rootName) {
      await this.createDraft();
      return;
    }
    await this.flushActive(false);
    try {
      const note = await api.createBlankNote(folder);
      await this.refreshTree();
      void this.refreshWorkspaceRefs();
      if (folder && !this.openFolders.includes(folder)) {
        this.openFolders = [...this.openFolders, folder];
      }
      await this.addTab("note", note.path, note.text);
    } catch (error) {
      this.notify("err", this.commandStatus(error, this.labels.actionFailed));
    }
  }

  private async createFromTemplate(
    kind: string,
    name: string,
    folder = this.selectedFolder,
  ): Promise<void> {
    if (!this.rootName || this.templatePending) return;
    this.templatePending = true;
    try {
      await this.flushActive(false);
      const note = await api.createFromTemplate(folder, kind, name);
      await this.refreshTree();
      void this.refreshWorkspaceRefs();
      if (folder && !this.openFolders.includes(folder)) {
        this.openFolders = [...this.openFolders, folder];
      }
      await this.addTab(
        "note",
        note.path,
        note.text,
        `${this.labels.templateCreated}: ${note.path}`,
      );
    } catch (error) {
      this.notify("err", this.commandStatus(error, this.labels.templateFailed));
    } finally {
      this.templatePending = false;
    }
  }

  private async copyShippedTemplate(stem: string): Promise<void> {
    if (this.templatePending) return;
    this.templatePending = true;
    try {
      await this.flushActive(false);
      const doc = await api.copyShippedTemplate(stem);
      await this.refreshTemplates();
      await this.addTab("template", doc.name, doc.text);
    } catch (error) {
      this.notify("err", this.commandStatus(error, this.labels.templateFailed));
    } finally {
      this.templatePending = false;
    }
  }

  private async editYourTemplate(name: string): Promise<void> {
    if (this.templatePending) return;
    this.templatePending = true;
    try {
      await this.flushActive(false);
      const doc = await api.openTemplate(name);
      await this.addTab("template", doc.name, doc.text);
    } catch (error) {
      this.notify("err", `${this.labels.openFailed}: ${messageOf(error)}`);
    } finally {
      this.templatePending = false;
    }
  }

  private async createSample(): Promise<void> {
    await this.flushActive(false);
    try {
      const note = await api.createSampleNote();
      await this.refreshTree();
      void this.refreshWorkspaceRefs();
      await this.addTab("note", note.path, note.text);
    } catch (error) {
      this.notify("err", `${this.labels.openFailed}: ${messageOf(error)}`);
    }
  }

  private async saveActiveNow(explicit: boolean): Promise<void> {
    this.editor?.flushActiveWidget?.();
    const tab = this.active;
    if (!tab) return;
    if (tab.kind === "draft") {
      await this.flushActive(false);
      await this.saveDraftAs(tab.id);
      return;
    }
    if (tabIsSettled(tab) && this.liveText(tab) === tab.text) {
      return;
    }
    this.autosave.cancel();
    const ticket = this.ticketFor(this.tabById(tab.id));
    if (!ticket) return;
    await this.enqueueSave(ticket, explicit ? "manual" : "auto");
  }

  private async saveDraftAs(id: number): Promise<void> {
    const tab = this.tabById(id);
    if (!tab || tab.kind !== "draft") return;
    // The dialog blurs the window. A blur save would keep writing the draft
    // after the file has moved, then mark this tab failed.
    this.autosave.cancel();
    await this.saveChain;
    this.draftDialog = true;
    try {
      const placed = await api.saveDraftAs(tab.key);
      if (!placed) return;
      const kind: TabKind = placed.draft ? "draft" : "note";
      const current = this.tabById(id);
      this.patch(id, {
        kind,
        key: placed.path,
        title: tabTitle(kind, placed.path, this.labels.untitled),
        epoch: (current?.epoch ?? tab.epoch) + 1,
        conflict: false,
        reloadArmed: false,
        saveFailed: false,
      });
      const placedText = editorText(placed.text);
      const live = this.editorTextOf(id) ?? placedText;
      if (live !== placedText && this.activeId === id) {
        this.patch(id, { text: live, dirty: true, savePhase: "unsaved" });
        this.applyEditorChrome();
        const ticket = this.ticketFor(this.tabById(id));
        if (ticket) await this.enqueueSave(ticket, "auto");
      } else {
        this.patch(id, {
          text: placedText,
          dirty: false,
          savePhase: "saved",
          conflict: false,
          saveFailed: false,
        });
        this.applyEditorChrome();
      }
      if (!placed.draft) {
        await this.refreshRecents();
        if (this.activeId === id) {
          this.noteRefsTurn += 1;
          this.noteRefs = null;
          this.noteRefsPending = null;
          void this.refreshNoteRefs();
        }
      }
      await this.refreshDrafts();
      if (this.rootName) {
        await this.refreshTree();
        void this.refreshWorkspaceRefs();
      }
      void this.refreshMetadata();
      this.persist();
      await this.runRender();
    } catch (error) {
      this.notify("err", this.commandStatus(error, this.labels.actionFailed));
    } finally {
      this.draftDialog = false;
    }
  }

  private async openFolderNow(): Promise<void> {
    await this.switchWorkspace(() => api.openWorkspace());
  }

  private async openRecentFolderNow(
    index: number,
    name: string,
  ): Promise<void> {
    await this.switchWorkspace(() => api.openRecentFolder(index), name);
  }

  private async switchWorkspace(
    openFn: () => Promise<WorkspaceInfo | null>,
    missingFolderName?: string,
  ): Promise<void> {
    const active = this.active;
    if (active && (active.conflict || active.saveFailed)) {
      if (!(await this.flushActive(true))) return;
    } else {
      await this.flushAll();
    }
    try {
      await this.releaseFolderTabs();
    } catch (error) {
      this.notify("err", `${this.labels.openFailed}: ${messageOf(error)}`);
      return;
    }
    try {
      const picked = await openFn();
      if (!picked) {
        await this.adoptBack();
        return;
      }
      this.rootName = picked.root_name;
      this.startTagFilter = null;
      this.forgetFolderClosedTabs();
      this.folderRecents = [];
      this.searchQuery = "";
      this.clearSearchResults();
      this.selectedFolder = "";
      this.openFolders = [];
      this.renamingPath = "";
      this.renameError = "";
      this.pendingDelete = "";
      await this.adoptBack();
      await this.refreshTree();
      void this.refreshWorkspaceRefs();
      void this.refreshMetadata();
      if (this.tree.length === 0) this.notify("info", this.labels.clickNote);
      else this.notify("ok", this.labels.workspaceReady);
      await this.runRender();
    } catch (error) {
      try {
        await this.adoptBack();
      } catch {
        // The keys stay absolute, which is still a path the gate allows.
      }
      if (
        missingFolderName !== undefined &&
        messageOf(error).includes("recent-folder-missing")
      ) {
        await this.refreshRecentFolders();
        this.notify(
          "warn",
          m.recent_folder_missing({ name: missingFolderName }),
        );
        return;
      }
      this.notify("err", `${this.labels.openFailed}: ${messageOf(error)}`);
    }
  }

  /**
   * The reopen stack keeps folder notes by their folder relative key. Once
   * the folder changes, that key names nothing, or another folder's file,
   * so those entries go. Loose files keep their absolute keys.
   */
  private forgetFolderClosedTabs(): void {
    this.closedTabs = this.closedTabs.filter((key) => isAbsoluteKey(key));
  }

  private async adoptBack(): Promise<void> {
    const adopted = await api.adoptOpenPaths(
      this.tabs.map((tab) => sessionToken(tab)),
    );
    this.applyKeys(adopted);
    this.persist();
  }

  private applyKeys(next: string[]): void {
    const before = this.active ? this.renderPath(this.active) : "";
    this.tabs = this.tabs.map((tab, index) => {
      const key = next[index];
      if (!key || tab.kind === "template" || key === tab.key) return tab;
      return {
        ...tab,
        key,
        title: tabTitle(tab.kind, key, this.labels.untitled),
      };
    });
    // The editor resolves images and path completion against the note's
    // path, so a key that moved between relative and absolute reaches it.
    const notePath = this.active ? this.renderPath(this.active) : "";
    if (notePath !== before) {
      this.editorShared.notePath = notePath;
      this.editor?.setNotePath(notePath);
      this.noteRefsTurn += 1;
      this.noteRefs = null;
      this.noteRefsPending = null;
      void this.refreshNoteRefs();
    }
  }

  /**
   * Turn the folder tabs' keys absolute so they outlive the folder. A tab
   * of the folder is not a file the student picked in a system dialog, so
   * the loose notice (AC-21) is marked seen for it.
   */
  private async releaseFolderTabs(): Promise<void> {
    const released = await api.releaseWorkspacePaths(
      this.tabs.map((tab) => sessionToken(tab)),
    );
    const moved: string[] = [];
    this.tabs.forEach((tab, index) => {
      const key = released[index] ?? "";
      if (tab.kind === "note" && !isAbsoluteKey(tab.key) && isAbsoluteKey(key))
        moved.push(key);
    });
    this.applyKeys(released);
    if (moved.length)
      this.looseNoticeSeen = [...this.looseNoticeSeen, ...moved];
  }

  private async reloadActive(): Promise<void> {
    const tab = this.active;
    if (!tab) return;
    const epoch = tab.epoch;
    const key = tab.key;
    const kind = tab.kind;
    this.autosave.cancel();
    await this.saveChain;
    const current = this.active;
    if (!current || current.id !== tab.id || current.epoch !== epoch) return;
    try {
      if (kind === "template") {
        const doc = await api.openTemplate(key);
        if (this.active?.id !== tab.id || this.active.epoch !== epoch) return;
        this.replaceTabText(tab.id, doc.text);
      } else {
        const note = await api.openNote(key);
        if (this.active?.id !== tab.id || this.active.epoch !== epoch) return;
        this.replaceTabText(tab.id, note.text);
      }
      this.dropPages(tab.id);
      await this.runRender();
      void this.refreshNoteRefs();
    } catch (error) {
      this.notify("err", `${this.labels.openFailed}: ${messageOf(error)}`);
    }
  }

  private replaceTabText(id: number, raw: string): void {
    const eol: "\r\n" | "\n" = raw.includes("\r\n") ? "\r\n" : "\n";
    const text = editorText(raw);
    const tab = this.tabById(id);
    if (!tab) return;
    this.editorStates.delete(id);
    this.patch(id, {
      text,
      eol,
      revision: 0,
      epoch: tab.epoch + 1,
      dirty: false,
      savePhase: "saved",
      conflict: false,
      reloadArmed: false,
      saveFailed: false,
    });
    if (this.activeId === id && this.editor) {
      this.closeSpellMenu(false);
      replaceEditorText(this.editor, text, this.editorOptions());
      this.applyEditorChrome();
      void this.runSpellcheck();
    }
  }

  private async newFolderNow(explicitParent?: string): Promise<void> {
    if (!this.rootName) return;
    const parent =
      explicitParent !== undefined
        ? explicitParent
        : this.findTreeNode(this.selectedFolder)
          ? this.selectedFolder
          : "";
    const name = freeFolderName(
      childrenOf(this.tree, parent).map((node) => node.name),
      m.new_folder(),
    );
    try {
      const created = await api.createFolder(parent, name);
      this.searchQuery = "";
      this.clearSearchResults();
      this.notesExpanded = true;
      this.sidebarCollapsed = false;
      if (parent && !this.openFolders.includes(parent)) {
        this.openFolders = [...this.openFolders, parent];
      }
      await this.refreshTree();
      this.startRename(created);
    } catch (error) {
      if (isNameTaken(error)) {
        // The disk changed under the tree. Show what is there now.
        await this.refreshTree();
        this.notify("err", m.name_taken());
        return;
      }
      this.notify("err", `${this.labels.actionFailed}: ${messageOf(error)}`);
    }
  }

  private async openDraftNow(path: string): Promise<void> {
    const existing = this.findNote(path);
    if (existing >= 0) {
      const found = this.tabs[existing];
      if (found) await this.focusTabNow(found.id);
      return;
    }
    await this.flushActive(false);
    try {
      const note = await api.openNote(path);
      await this.addTab("draft", note.path, note.text);
    } catch (error) {
      this.notify("err", `${this.labels.openFailed}: ${messageOf(error)}`);
      await this.refreshDrafts();
    }
  }

  private async closeFolderNow(): Promise<void> {
    if (!this.rootName) return;
    // The leave rules: a conflict or a failed save stops it with its banner.
    const active = this.active;
    if (active && (active.conflict || active.saveFailed)) {
      if (!(await this.flushActive(true))) return;
    } else {
      await this.flushAll();
    }
    const stuck = this.tabs.find(
      (tab) =>
        tab.kind === "note" &&
        !isAbsoluteKey(tab.key) &&
        (tab.conflict || tab.saveFailed),
    );
    if (stuck) {
      if (stuck.id !== this.activeId) await this.focusTabNow(stuck.id);
      return;
    }
    try {
      // Tabs of the folder keep their files: their keys become absolute.
      await this.releaseFolderTabs();
    } catch (error) {
      this.notify("err", `${this.labels.actionFailed}: ${messageOf(error)}`);
      return;
    }
    try {
      await api.closeWorkspace();
    } catch (error) {
      // The folder stays open, so its tabs take their relative keys back;
      // otherwise the tree and the tabs would disagree about each note.
      try {
        await this.adoptBack();
      } catch {
        // The keys stay absolute, which is still a path the gate allows.
      }
      this.notify("err", `${this.labels.actionFailed}: ${messageOf(error)}`);
      return;
    }
    this.rootName = "";
    this.startTagFilter = null;
    this.clearWorkspaceRefs();
    this.forgetFolderClosedTabs();
    this.folderRecents = [];
    this.tree = [];
    this.openFolders = [];
    this.selectedFolder = "";
    this.searchQuery = "";
    this.clearSearchResults();
    this.renamingPath = "";
    this.renameError = "";
    this.pendingDelete = "";
    this.persist();
    await this.refreshDrafts();
    await this.refreshRecentFolders();
    void this.refreshMetadata();
  }

  /** Reread the top level drafts. A failure leaves the list as it was. */
  async refreshDrafts(): Promise<void> {
    try {
      this.drafts = await api.listDrafts();
    } catch {
      // Szkice keeps its last rows. The tabs still open each draft.
    }
  }

  private findTreeNode(path: string): TreeNode | undefined {
    if (!path) return undefined;
    return childrenOf(this.tree, parentOf(path)).find(
      (node) => node.path === path,
    );
  }

  private async applyRenameNow(): Promise<void> {
    const from = this.renamingPath;
    if (!from) return;
    const name = this.renameValue.trim();
    if (!name || name === renameStem(from, this.renamingKind)) {
      this.cancelRename();
      return;
    }
    const to = renameTarget(from, this.renamingKind, name);
    const affected = this.tabs.filter(
      (tab) => tab.kind !== "template" && keyWasRemoved(tab.key, from),
    );
    if (affected.some((tab) => tab.id === this.activeId)) {
      if (!(await this.flushActive(true))) return;
    }
    try {
      const next = await api.renameEntry(from, to);
      this.renamingPath = "";
      this.renameError = "";
      this.tabs = this.tabs.map((tab) => {
        if (tab.kind === "template") return tab;
        const key = retargetKey(tab.key, from, next);
        if (key === tab.key) return tab;
        return {
          ...tab,
          key,
          title: tabTitle(tab.kind, key, this.labels.untitled),
        };
      });
      if (
        this.selectedFolder === from ||
        this.selectedFolder.startsWith(`${from}/`)
      ) {
        this.selectedFolder =
          this.selectedFolder === from
            ? next
            : next + this.selectedFolder.slice(from.length);
      }
      this.openFolders = this.openFolders.map((folder) => {
        if (folder === from) return next;
        if (folder.startsWith(`${from}/`))
          return next + folder.slice(from.length);
        return folder;
      });
      await this.refreshTree();
      void this.refreshWorkspaceRefs();
      void this.refreshMetadata();
      for (const tab of affected) {
        const current = this.tabById(tab.id);
        if (!current) continue;
        const note = await api.openNote(current.key);
        this.replaceTabText(current.id, note.text);
        this.dropPages(current.id);
      }
      this.persist();
      await this.runRender();
    } catch (error) {
      if (isNameTaken(error) && this.renamingPath === from) {
        // The input stays open with the message under it (AC-13).
        this.renameError = m.name_taken();
        return;
      }
      this.notify("err", `${this.labels.actionFailed}: ${messageOf(error)}`);
    }
  }

  private async confirmDeleteNow(): Promise<void> {
    const path = this.pendingDelete;
    if (!path) return;
    const removed = this.tabs.filter(
      (tab) => tab.kind !== "template" && keyWasRemoved(tab.key, path),
    );
    if (removed.some((tab) => tab.id === this.activeId)) {
      this.autosave.cancel();
      await this.saveChain;
    }
    try {
      await api.deleteEntry(path);
      this.pendingDelete = "";
      if (
        this.selectedFolder === path ||
        this.selectedFolder.startsWith(`${path}/`)
      ) {
        this.selectedFolder = "";
      }
      this.openFolders = this.openFolders.filter(
        (folder) => folder !== path && !folder.startsWith(`${path}/`),
      );
      for (const tab of removed) this.removeTab(tab.id);
      await this.refreshTree();
      void this.refreshWorkspaceRefs();
      void this.refreshMetadata();
    } catch (error) {
      this.notify("err", `${this.labels.actionFailed}: ${messageOf(error)}`);
      const active = this.active;
      if (active && active.savePhase === "unsaved" && !active.conflict) {
        this.scheduleAutosave();
      }
    }
  }

  private async checkExternalChange(): Promise<void> {
    const tab = this.active;
    if (!tab || tab.conflict || tab.savePhase === "saving") return;
    const started = {
      id: tab.id,
      epoch: tab.epoch,
      path: sessionToken(tab),
    };
    const kind = tab.kind;
    try {
      const changed =
        kind === "template"
          ? await api.templateChangedOnDisk(tab.key)
          : await api.noteChangedOnDisk(tab.key);
      const current = this.active;
      if (
        !current ||
        !diskCheckStillOpen(started, {
          id: current.id,
          epoch: current.epoch,
          path: sessionToken(current),
        }) ||
        current.conflict ||
        current.savePhase === "saving"
      ) {
        return;
      }
      if (changed) {
        this.patch(current.id, { conflict: true, reloadArmed: false });
        this.autosave.cancel();
        this.conflictToast(current.id);
      }
    } catch (error) {
      const current = this.active;
      if (
        !current ||
        !diskCheckStillOpen(started, {
          id: current.id,
          epoch: current.epoch,
          path: sessionToken(current),
        })
      ) {
        return;
      }
      if (isExternalChange(error)) {
        if (!current.conflict) this.conflictToast(current.id);
        this.patch(current.id, { conflict: true, reloadArmed: false });
        this.autosave.cancel();
        return;
      }
      this.notify("err", `${this.labels.actionFailed}: ${messageOf(error)}`);
    }
  }

  private async exportPdfNow(): Promise<void> {
    const tab = this.active;
    if (!tab || this.exporting) return;
    if (tab.kind === "template") {
      this.notify("info", this.labels.pdfNeedsNote);
      return;
    }
    this.editor?.flushActiveWidget?.();
    const source = this.editor?.getText() ?? tab.text;
    this.exporting = true;
    const progress = this.notify("info", this.labels.exportingPdf);
    try {
      const written = await api.exportPdf(tab.key, source);
      this.dismissToast(progress);
      this.notify("ok", `${this.labels.exportedPdf}: ${written}`);
    } catch (error) {
      this.dismissToast(progress);
      this.notify("err", `${this.labels.exportFailed}: ${messageOf(error)}`);
    } finally {
      this.exporting = false;
    }
  }

  private async runRender(): Promise<void> {
    const tab = this.active;
    if (!tab) return;
    const tabId = tab.id;
    if (tab.kind === "template" && !this.rootName) {
      this.dropPages(tabId);
      this.diagnostics = [];
      this.editor?.setDiagnostics([], "", "", false);
      return;
    }
    const token = this.guard.next();
    const source = this.editor?.getText() ?? tab.text;
    const path = this.renderPath(tab);
    try {
      const result = await api.renderNote(path, source, token);
      if (!this.guard.isCurrent(result.revision) || !this.tabById(tabId))
        return;
      const live =
        this.activeId === tabId ? (this.editor?.getText() ?? source) : source;
      const accept = live === source;
      if (this.activeId === tabId) {
        this.editor?.setDiagnostics(
          accept ? result.diagnostics : [],
          source,
          path,
          accept,
        );
        if (accept) this.diagnostics = result.diagnostics;
      }
      if (accept) {
        this.setTabDiagnostics(tabId, result.diagnostics, source);
      }
      const listed = accept
        ? result.diagnostics
        : (this.tabDiagnostics[tabId]?.diagnostics ??
          this.pages.get(tabId)?.diagnostics ??
          []);
      await this.swapPages(tabId, result.pages, listed, token);
    } catch (error) {
      if (this.guard.isCurrent(token) && this.activeId === tabId) {
        this.notify("err", `${this.labels.renderFailed}: ${messageOf(error)}`);
      }
    }
  }

  private async swapPages(
    tabId: number,
    svgs: string[],
    diagnostics: RenderDiagnostic[],
    token: number,
  ): Promise<void> {
    if (this.tabById(tabId)) this.markErrors(tabId, diagnostics);
    const previous = this.pages.get(tabId);
    if (previous && svgPagesEqual(previous.svgs, svgs)) {
      previous.diagnostics = diagnostics;
      if (this.activeId === tabId) this.diagnostics = diagnostics;
      return;
    }
    if (svgs.length === 0) {
      if (previous) previous.diagnostics = diagnostics;
      if (this.activeId === tabId) this.diagnostics = diagnostics;
      return;
    }
    const urls = svgs.map((svg) => svgBlobUrl(svg));
    await Promise.all(urls.map((url) => preloadImage(url)));
    if (!this.guard.isCurrent(token) || !this.tabById(tabId)) {
      for (const url of urls) URL.revokeObjectURL(url);
      return;
    }
    const old = previous?.urls ?? [];
    this.pages.set(tabId, { svgs: [...svgs], urls, diagnostics });
    if (this.activeId === tabId) {
      this.pageUrls = urls;
      this.diagnostics = diagnostics;
    }
    requestAnimationFrame(() => {
      for (const url of old) URL.revokeObjectURL(url);
    });
  }

  private runSearch(): void {
    const query = this.searchQuery;
    if (!query.trim()) {
      this.searchPending = false;
      return;
    }
    this.searchPending = true;
    void (async () => {
      try {
        const hits = await api.searchNotes(query);
        if (this.searchQuery !== query) return;
        this.searchHits = hits;
        this.searchHitsQuery = query;
        this.searchActiveIndex = -1;
        this.searchCollapsed = [];
        this.searchTouched = true;
      } catch (error) {
        if (this.searchQuery !== query) return;
        this.searchHits = [];
        this.searchHitsQuery = query;
        this.notify("err", `${this.labels.searchFailed}: ${messageOf(error)}`);
      } finally {
        if (this.searchQuery === query) this.searchPending = false;
      }
    })();
  }

  private async refreshRecents(): Promise<void> {
    this.recentPending = true;
    this.recentError = "";
    try {
      this.recentNotes = await api.listGlobalRecents();
    } catch (error) {
      this.recentNotes = [];
      this.recentError = `${this.labels.recentFailed}: ${messageOf(error)}`;
    } finally {
      this.recentPending = false;
    }
    await this.refreshFolderRecents();
    await this.refreshRecentFolders();
  }

  /** Recently opened folders from Rust settings (spec 0018). */
  private async refreshRecentFolders(): Promise<void> {
    try {
      this.recentFolders = await api.listRecentFolders();
    } catch {
      this.recentFolders = [];
    }
  }

  /** The recent notes of the open folder, for the start page (AC-35). */
  private async refreshFolderRecents(): Promise<void> {
    if (!this.rootName) {
      this.folderRecents = [];
      return;
    }
    try {
      this.folderRecents = await api.listRecentNotes();
    } catch (error) {
      this.folderRecents = [];
      this.recentError = `${this.labels.recentFailed}: ${messageOf(error)}`;
    }
  }

  private async refreshTree(): Promise<void> {
    if (!this.rootName) return;
    this.tree = await api.listTree();
    this.clearSearchResults();
    await this.refreshRecents();
  }

  private async refreshTemplates(): Promise<void> {
    try {
      const list = await api.listTemplates();
      this.shippedStems = list.shipped;
      this.yourTemplates = list.yours;
      this.templateFolderReady = list.folder_ready;
    } catch (error) {
      this.notify("err", `${this.labels.templateFailed}: ${messageOf(error)}`);
    }
  }

  private persist(): void {
    if (!this.restoreTabs) return;
    if (this.persistTimer !== undefined) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => void this.writeSession(), 300);
  }

  private async writeSession(): Promise<void> {
    const tabs = this.tabs.map((tab) => sessionToken(tab));
    const active = this.active ? sessionToken(this.active) : "";
    try {
      await api.saveSession(tabs, active);
    } catch {
      // The next successful write stores the tabs. Launch still opens drafts.
    }
  }
}

function darkQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || !window.matchMedia) return null;
  return window.matchMedia("(prefers-color-scheme: dark)");
}

function systemPrefersDark(): boolean {
  return darkQuery()?.matches ?? false;
}

export function createSession(startup: StartupAppearance): Session {
  return new Session(startup);
}
