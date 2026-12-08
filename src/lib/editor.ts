import {
  acceptCompletion,
  autocompletion,
  clearSnippet,
  closeCompletion,
  completionStatus,
  hasNextSnippetField,
  hasPrevSnippetField,
  moveCompletionSelection,
  nextSnippetField,
  pickedCompletion,
  prevSnippetField,
  snippet,
  startCompletion,
} from "@codemirror/autocomplete";
import type {
  Completion,
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import {
  isolateHistory,
  redo as redoCommand,
  undo as undoCommand,
} from "@codemirror/commands";
import {
  Compartment,
  EditorSelection,
  EditorState,
  Facet,
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import type { Extension, TransactionSpec } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  WidgetType,
  keymap,
  tooltips,
} from "@codemirror/view";
import type { DecorationSet, Rect } from "@codemirror/view";
import { basicSetup } from "codemirror";
import type { FileRefs, NoteRefs, TypstCompletion } from "../bindings";
import { m } from "../paraglide/messages.js";
import type { AppLocale } from "./locale";
import {
  SUGGEST_LIMIT,
  computeAcceptance,
  detectTrigger,
  localLabelChanges,
  remapByteOffset,
  remapNoteRefs,
  suggestAt,
} from "./suggest";
import type { RankedSuggestion, SuggestTrigger } from "./suggest";
import type { SymbolEntry } from "./symbols";
import {
  EDITOR_PREF_DEFAULTS,
  pairedBrackets,
  prefsClass,
  prefsStyle,
} from "./editorPrefs";
import type { EditorPrefs } from "./editorPrefs";
import { DEFAULT_EDITOR_FONTS, fontFamilyStack } from "./fonts";
import type { EditorFonts } from "./fonts";
import {
  codeBlockSkeleton,
  dollarEdit,
  linkSkeleton,
  mathEnterEdit,
  mathSkeleton,
  mathSpaceBackspaceEdit,
  mathSpaceEdit,
  symbolInsertion,
  tableSkeleton,
} from "./insert";
import { tokenizeTypst, type SyntaxClass } from "./typstSyntax";
import type { SymbolText } from "./insert";
import {
  MATH_SIZE_PT,
  MathBatcher,
  PAGE_TEXT,
  emptyMathSnapshot,
  extractMathPreamble,
  mathCacheKey,
  sizeKey,
} from "./math";
import type {
  FormulaJob,
  FormulaPaint,
  MathFormula,
  MathSnapshot,
  MathSvg,
} from "./math";
import { DEFAULT_BINDINGS, HISTORY_DEFAULTS, editorKeyTable } from "./actions";
import { comboFromEvent, type Bindings } from "./shortcuts";
import { blockInsert, formatEdit, type FormatAction } from "./toolbarActions";
import type { EditorPlace } from "./noteSafety";
import {
  extensionForMime,
  extensionForName,
  imageFileName,
  imageInsertion,
  imageMarkup,
  noteRelativeImagePath,
  ImageLoader,
} from "./paste";
import type { ImageBytes, ImageRecord } from "./paste";
import { parseTypstWidthCss } from "./images";
import { detectLinkContext, type LinkContext } from "./links";
import {
  TABLE_MAX_COLS,
  TABLE_MAX_ROWS,
  TABLE_MIN_COLS,
  TABLE_MIN_ROWS,
  addTableCol,
  addTableRow,
  parseSimpleTable,
  removeTableCol,
  removeTableRow,
  serializeTable,
  setTableBorder,
  tableTotalRows,
  toggleTableHeader,
  updateTableCell,
  type ParsedTable,
  type TableBorderStyle,
  type TableCell,
} from "./tables";
import {
  caretMoveReplacesRanges,
  classifySpans,
  editorDiagnostics,
  flattenRanges,
  integrateSpans,
  linkAt,
  mathArrowTarget,
  parseImageSpan,
  planDecorations,
  structureKey,
} from "./spans";
import type {
  PlanDiagnostic,
  PointWidget,
  RawDiagnostic,
  Span,
  StructureEdit,
} from "./spans";
import type { NotePageColor } from "./ui/types";
import {
  findSpellIssueAtPos,
  isIssueSuppressed,
  normalizeSpellWord,
  spellMenuCoordinates,
  type SpellRange,
} from "./spell";

export type { EditorFonts } from "./fonts";
export type { EditorPlace } from "./noteSafety";
export { EDITOR_PLACE_START } from "./noteSafety";
export type { RawDiagnostic } from "./spans";
export type { SpellRange } from "./spell";

export interface EditorHandle {
  getText(): string;
  getPlace(): EditorPlace;
  setText(text: string): void;
  restorePlace(place: EditorPlace): void;
  setSelection(position: number, head?: number): void;
  focus(): void;
  focusAtEnd(): void;
  requestMeasure(): void;
  destroy(): void;
  getState(): EditorState;
  setState(state: EditorState): void;
  setRendered(rendered: boolean): void;
  setFonts(fonts: EditorFonts): void;
  setPrefs(prefs: EditorPrefs): void;
  /** The shortcuts in force. The editor keymap is rebuilt from them. */
  setKeys(bindings: Bindings): void;
  setDiagnostics(
    diagnostics: RawDiagnostic[],
    sentSource: string,
    notePath: string,
    accept: boolean,
  ): void;
  setSpellIssues(issues: SpellRange[], sentSource: string): void;
  clearSpellIssues(): void;
  removeSpellWord(word: string): void;
  replaceSpellWord(
    from: number,
    to: number,
    replacement: string,
    expectedWord?: string,
  ): boolean;
  openSpellFixAtCaret(): boolean;
  wrapSelection(before: string, after: string): void;
  toggleLinePrefix(prefix: string): void;
  insertText(text: string): void;
  insertTable(rows: number, cols: number): void;
  insertTableMarkup(markup: string, caretOffset?: number): void;
  insertCodeBlock(lang?: string): void;
  insertMath(block: boolean): void;
  /**
   * The Typst name inside math, the glyph elsewhere (spec 0013, AC-8 to
   * AC-10). One undo step on the main selection, then the editor has focus.
   */
  insertSymbol(symbol: SymbolText): void;
  insertImageFromDialog(): void;
  insertImageMarkup(markup: string): void;
  insertLink(): void;
  getLinkContext(): LinkContext;
  applyLinkEdit(from: number, to: number, markup: string): void;
  setNotePath(path: string): void;
  setPageColor(pageColor: NotePageColor): void;
  triggerSuggest(): void;
  closeSuggest(): void;
  refreshSuggestLocale(): void;
  flushActiveWidget(): void;
  refreshTableLocale(): void;
  undo(): void;
  redo(): void;
  replaceRange(
    from: number,
    to: number,
    insert: string,
    anchor: number,
    head: number,
  ): void;
}

export type EditorServices = {
  renderMath: (
    notePath: string,
    preamble: string,
    formulas: MathFormula[],
  ) => Promise<MathSvg[]>;
  saveImage: (
    notePath: string,
    fileName: string,
    bytes: Uint8Array,
  ) => Promise<{ path: string } | { error: string }>;
  loadImage: (
    notePath: string,
    imagePath: string,
  ) => Promise<ImageBytes | { error: string }>;
  openLink: (url: string) => Promise<void>;
};

export type EditorSuggestBridge = {
  getCompletions: () => readonly TypstCompletion[];
  getSymbols: () => readonly SymbolEntry[];
  getRecentSymbols: () => readonly string[];
  getLocale: () => AppLocale;
  getNoteRefs?: () => { source: string; refs: NoteRefs } | null;
  getWorkspaceRefs?: () => readonly FileRefs[];
  ensureLoaded?: () => Promise<void>;
  refreshNoteRefs?: (source: string) => Promise<NoteRefs | null>;
  onSymbolAccepted?: (name: string) => void;
};

export type SpellMenuRequest = {
  issue: SpellRange;
  at: { x: number; y: number };
};

/**
 * One mutable bag for every tab. The math cache and the picture cache
 * live on the single editor, and each tab's state reads this same object.
 */
export type EditorShared = {
  notePath: string;
  pageColor: NotePageColor;
  services?: EditorServices;
  suggest?: EditorSuggestBridge;
  onNotice?: (message: string) => void;
  /**
   * Asked first when an editor owned format chord runs. True means the
   * owner handled it (a menu, a toast, or an edit that needs page copy).
   */
  onFormat?: (action: FormatAction) => boolean;
  /** The caret moved or the text changed. */
  onCaret?: (caret: EditorCaret) => void;
  /** Non-empty user selection in rendered mode, or null when collapsed/suppressed. */
  onSelection?: (selection: EditorSelectionRect | null) => void;
  /** Right click on `.cm-spell-err` or `Alt+Enter` on a misspelled word (spec 0015). */
  onSpellMenu?: (request: SpellMenuRequest) => void;
  /** Editor scroll event so an open spell corrections menu closes cleanly (spec 0015). */
  onSpellScroll?: () => void;
};

/** Viewport rect around the current selection, in screen pixels. */
export type SelectionBox = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

export type EditorSelectionRect = {
  anchor: number;
  head: number;
  from: number;
  to: number;
  rect: SelectionBox;
};

/** Where the main caret is: 1 based line and column, and that line's text. */
export type EditorCaret = { line: number; column: number; lineText: string };

export function caretOf(state: EditorState): EditorCaret {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  return {
    line: line.number,
    column: head - line.from + 1,
    lineText: line.text,
  };
}

export type EditorOptions = {
  /** Decorations on. Source view passes false and keeps the same buffer. */
  rendered?: boolean;
  fonts?: EditorFonts;
  prefs?: EditorPrefs;
  /** The shortcuts in force, defaults plus the `keys` overrides. */
  keys?: Bindings;
  notePath?: string;
  pageColor?: NotePageColor;
  services?: EditorServices;
  onNotice?: (message: string) => void;
  /** When set, tab switches share the cache, the path, and the services. */
  shared?: EditorShared;
};

type TableWidgetCopy = {
  barLabel: string;
  addRow: string;
  removeRow: string;
  addCol: string;
  removeCol: string;
  toggleHeader: string;
  bordersHeading: string;
  borderGrid: string;
  borderHorizontal: string;
  borderNone: string;
  showSource: string;
  cellLabel: (row: number, col: number) => string;
  localeKey: string;
};

function currentTableCopy(): TableWidgetCopy {
  const barLabel = m.tbl_bar_label();
  const addRow = m.tbl_add_row();
  const removeRow = m.tbl_remove_row();
  const addCol = m.tbl_add_col();
  const removeCol = m.tbl_remove_col();
  const toggleHeader = m.tbl_toggle_header();
  const bordersHeading = m.tbl_borders_heading();
  const borderGrid = m.tbl_border_grid();
  const borderHorizontal = m.tbl_border_horizontal();
  const borderNone = m.tbl_border_none();
  const showSource = m.tbl_show_source();
  const sampleCell = m.tbl_cell_label({ row: 1, col: 1 });
  return {
    barLabel,
    addRow,
    removeRow,
    addCol,
    removeCol,
    toggleHeader,
    bordersHeading,
    borderGrid,
    borderHorizontal,
    borderNone,
    showSource,
    cellLabel: (row, col) => m.tbl_cell_label({ row, col }),
    localeKey: [
      barLabel,
      addRow,
      removeRow,
      addCol,
      removeCol,
      toggleHeader,
      bordersHeading,
      borderGrid,
      borderHorizontal,
      borderNone,
      showSource,
      sampleCell,
    ].join("\0"),
  };
}

type PageState = {
  rendered: boolean;
  fonts: EditorFonts;
  notePath: string;
  math: MathSnapshot;
  images: ReadonlyMap<string, ImageRecord>;
  tableCopy: TableWidgetCopy;
  spans: Span[];
  diagnostics: PlanDiagnostic[];
  inline: DecorationSet;
  points: DecorationSet;
  lines: DecorationSet;
};

const pageConfig = Facet.define<
  { rendered: boolean; fonts: EditorFonts; notePath: string },
  { rendered: boolean; fonts: EditorFonts; notePath: string }
>({
  combine(values) {
    return (
      values[values.length - 1] ?? {
        rendered: true,
        fonts: DEFAULT_EDITOR_FONTS,
        notePath: "",
      }
    );
  },
});

/** The saved editor settings of this state. Handlers read it when they run. */
const prefsFacet = Facet.define<EditorPrefs, EditorPrefs>({
  combine(values) {
    return values[values.length - 1] ?? EDITOR_PREF_DEFAULTS;
  },
});

/** One compartment for every tab, so a settings change reconfigures one place. */
const prefsCompartment = new Compartment();

/** One compartment for the shortcut keymap, rebuilt when `keys` changes. */
const keysCompartment = new Compartment();

/** The active shortcut bindings of this state, read by TableGridWidget cells. */
const bindingsFacet = Facet.define<Bindings, Bindings>({
  combine(values) {
    return values[values.length - 1] ?? DEFAULT_BINDINGS;
  },
});

/** One compartment for smart suggestions and tooltip positioning (spec 0014). */
const suggestCompartment = new Compartment();

type SuggestCompletion = Completion & {
  ranked: RankedSuggestion;
};

function suggestSuppressesSelection(state: EditorState): boolean {
  return (
    completionStatus(state) !== null ||
    hasNextSnippetField(state) ||
    hasPrevSnippetField(state)
  );
}

export function suggestTooltipSpace(view: EditorView): Rect {
  const inset = 8;
  const width = typeof window === "undefined" ? 1024 : window.innerWidth;
  const height = typeof window === "undefined" ? 768 : window.innerHeight;
  const fallback: Rect = {
    top: inset,
    left: inset,
    right: Math.max(inset + 1, width - inset),
    bottom: Math.max(inset + 1, height - inset),
  };
  const host = view.dom.closest(".editor");
  if (host) {
    const box = host.getBoundingClientRect();
    if (box.width > inset * 2 && box.height > inset * 2) {
      const top = Math.max(fallback.top, box.top + inset);
      const left = Math.max(fallback.left, box.left + inset);
      const right = Math.min(fallback.right, box.right - inset);
      const bottom = Math.min(fallback.bottom, box.bottom - inset);
      if (right > left && bottom > top) {
        return { top, left, right, bottom };
      }
    }
  }
  return fallback;
}

function suggestKindLabel(kind: RankedSuggestion["kind"]): string {
  switch (kind) {
    case "snippet":
      return m.suggest_kind_snippet();
    case "func":
    case "type":
    case "module":
    case "constant":
      return m.suggest_kind_func();
    case "keyword":
      return m.suggest_kind_keyword();
    case "operator":
    case "spacing":
      return m.suggest_kind_operator();
    case "symbol":
      return m.suggest_kind_symbol();
    case "heading":
      return m.suggest_kind_heading();
    case "figure":
      return m.suggest_kind_figure();
    case "label":
      return m.suggest_kind_label();
  }
}

function suggestBadgeFor(item: RankedSuggestion): {
  text: string;
  variant: string;
} {
  switch (item.kind) {
    case "symbol":
      return { text: item.glyph || "α", variant: "symbol" };
    case "snippet":
      return { text: "⊞", variant: "snippet" };
    case "keyword":
      return { text: "kw", variant: "keyword" };
    case "func":
      return { text: "ƒ", variant: "func" };
    case "type":
      return { text: "T", variant: "func" };
    case "module":
      return { text: "M", variant: "func" };
    case "constant":
      return { text: "c", variant: "func" };
    case "operator":
      return { text: "op", variant: "func" };
    case "spacing":
      return { text: "␣", variant: "func" };
    case "heading":
      return { text: "=", variant: "ref" };
    case "figure":
      return { text: "fig", variant: "ref" };
    case "label":
      return { text: "@", variant: "ref" };
  }
}

function buildSuggestInfoNode(item: RankedSuggestion): HTMLElement | null {
  const metaParts: string[] = [];
  if (item.latexAlias) {
    metaParts.push(m.suggest_latex_from({ alias: item.latexAlias }));
  }
  if (item.autoLabel) {
    metaParts.push(
      m.suggest_auto_label_hint({
        slug: item.autoLabel.slug,
        line: item.autoLabel.line,
      }),
    );
  }
  if (item.sourceFile && item.line !== undefined) {
    metaParts.push(
      m.suggest_from_file({
        file: item.sourceFile,
        line: item.line,
      }),
    );
  }
  if (!item.signature && !item.docs && metaParts.length === 0) {
    return null;
  }
  metaParts.push(suggestKindLabel(item.kind));
  const box = document.createElement("div");
  if (item.signature) {
    const sig = document.createElement("div");
    sig.className = "cm-sg-info-sig";
    sig.appendChild(document.createTextNode(item.signature));
    box.appendChild(sig);
  }
  if (item.docs) {
    const doc = document.createElement("div");
    doc.className = "cm-sg-info-doc";
    doc.appendChild(document.createTextNode(item.docs));
    box.appendChild(doc);
  }
  const meta = document.createElement("div");
  meta.className = "cm-sg-info-meta";
  meta.appendChild(document.createTextNode(metaParts.join(" · ")));
  box.appendChild(meta);
  return box;
}

function toSuggestCompletion(
  item: RankedSuggestion,
  live: LiveEditor,
  builtSource: string,
): SuggestCompletion {
  const apply = (
    view: EditorView,
    completion: Completion,
    from: number,
    to: number,
  ) => {
    if (item.autoLabel) {
      const currentSource = view.state.doc.toString();
      const insertByte =
        currentSource === builtSource
          ? item.autoLabel.insertByte
          : remapByteOffset(
              builtSource,
              currentSource,
              item.autoLabel.insertByte,
            );
      if (insertByte === null) {
        const refInsert = `@${item.autoLabel.slug}`;
        view.dispatch({
          changes: { from, to, insert: refInsert },
          selection: { anchor: from + refInsert.length },
          scrollIntoView: true,
          annotations: [
            pickedCompletion.of(completion),
            Transaction.userEvent.of("input.complete"),
          ],
        });
        return;
      }
      const edit = localLabelChanges(
        currentSource,
        from,
        to,
        insertByte,
        item.autoLabel.slug,
      );
      view.dispatch({
        changes: edit.changes,
        selection: { anchor: edit.caret },
        scrollIntoView: true,
        annotations: [
          isolateHistory.of("full"),
          pickedCompletion.of(completion),
          Transaction.userEvent.of("input.complete"),
        ],
      });
      return;
    }
    if (item.snippetTemplate !== null) {
      snippet(item.snippetTemplate)(view, completion, from, to);
      return;
    }
    const page = view.state.field(pageField, false);
    const edit = computeAcceptance(
      view.state.doc.toString(),
      from,
      to,
      page?.spans ?? [],
      item,
    );
    view.dispatch({
      changes: { from: edit.from, to: edit.to, insert: edit.insert },
      selection: { anchor: edit.caret },
      scrollIntoView: true,
      annotations: [
        pickedCompletion.of(completion),
        Transaction.userEvent.of("input.complete"),
      ],
    });
    if (edit.recordSymbol) {
      live.suggest?.onSymbolAccepted?.(edit.recordSymbol);
    }
    if (edit.retrigger) {
      queueMicrotask(() => {
        if (view.dom.isConnected) startCompletion(view);
      });
    }
  };

  const hasInfo = Boolean(
    item.signature ||
    item.docs ||
    item.latexAlias ||
    item.autoLabel ||
    (item.sourceFile && item.line !== undefined),
  );
  return {
    label: item.label,
    detail: item.detail || undefined,
    type: item.kind,
    info: hasInfo ? () => buildSuggestInfoNode(item) : undefined,
    apply,
    ranked: item,
  };
}

function buildSuggestResult(
  trigger: SuggestTrigger,
  live: LiveEditor,
  source: string,
  overrideNoteRefs?: NoteRefs | null,
): CompletionResult | null {
  const bridge = live.suggest;
  if (!bridge) return null;
  const liveCached = bridge.getNoteRefs?.() ?? null;
  const anchor =
    overrideNoteRefs !== undefined
      ? overrideNoteRefs
        ? { source, refs: overrideNoteRefs }
        : null
      : liveCached;
  const noteRefs =
    trigger.kind === "ref" && anchor
      ? remapNoteRefs(anchor.source, anchor.refs, source)
      : (anchor?.refs ?? null);
  const ranked = suggestAt(trigger, {
    completions: bridge.getCompletions(),
    symbols: bridge.getSymbols(),
    recentSymbols: bridge.getRecentSymbols(),
    locale: bridge.getLocale(),
    noteRefs,
    workspaceRefs: bridge.getWorkspaceRefs?.() ?? [],
    activePath: live.notePath,
    source,
    untitledFigure: m.suggest_untitled_figure(),
  });
  if (ranked.length === 0) return null;
  const options = ranked.map((item) => toSuggestCompletion(item, live, source));
  return {
    from: trigger.from,
    to: trigger.to,
    options,
    filter: false,
    getMatch(completion) {
      return (completion as SuggestCompletion).ranked?.matchRanges ?? [];
    },
    update(_current, _from, _to, nextContext) {
      if (nextContext.state.selection.ranges.length !== 1) {
        return {
          from: nextContext.pos,
          to: nextContext.pos,
          options: [],
          filter: false,
        };
      }
      const nextSource = nextContext.state.doc.toString();
      const nextSpans = nextContext.state.field(pageField, false)?.spans ?? [];
      const nextTrigger = detectTrigger(
        nextSource,
        nextContext.pos,
        nextSpans,
        nextContext.explicit,
      );
      if (!nextTrigger) {
        return {
          from: nextContext.pos,
          to: nextContext.pos,
          options: [],
          filter: false,
        };
      }
      if (nextTrigger.kind === "ref") {
        const currentCached = bridge.getNoteRefs?.() ?? null;
        const nextAnchor =
          currentCached && currentCached.source === nextSource
            ? currentCached
            : (currentCached ?? (noteRefs ? { source, refs: noteRefs } : null));
        if (!nextAnchor) {
          return bridge.refreshNoteRefs
            ? null
            : (buildSuggestResult(nextTrigger, live, nextSource, null) ?? {
                from: nextContext.pos,
                to: nextContext.pos,
                options: [],
                filter: false,
              });
        }
        const remapped = remapNoteRefs(
          nextAnchor.source,
          nextAnchor.refs,
          nextSource,
        );
        if (remapped === null) {
          return bridge.refreshNoteRefs
            ? null
            : (buildSuggestResult(nextTrigger, live, nextSource, null) ?? {
                from: nextContext.pos,
                to: nextContext.pos,
                options: [],
                filter: false,
              });
        }
        return (
          buildSuggestResult(nextTrigger, live, nextSource, remapped) ?? {
            from: nextContext.pos,
            to: nextContext.pos,
            options: [],
            filter: false,
          }
        );
      }
      return (
        buildSuggestResult(nextTrigger, live, nextSource) ?? {
          from: nextContext.pos,
          to: nextContext.pos,
          options: [],
          filter: false,
        }
      );
    },
  };
}

function suggestCompletionSource(live: LiveEditor) {
  return (
    context: CompletionContext,
  ): CompletionResult | null | Promise<CompletionResult | null> => {
    const bridge = live.suggest;
    if (!bridge) return null;
    if (context.state.selection.ranges.length !== 1) return null;
    const source = context.state.doc.toString();
    const spans = context.state.field(pageField, false)?.spans ?? [];
    const trigger = detectTrigger(source, context.pos, spans, context.explicit);
    if (!trigger) return null;
    if (trigger.kind === "ref") {
      const cached = bridge.getNoteRefs?.() ?? null;
      if ((!cached || cached.source !== source) && bridge.refreshNoteRefs) {
        return bridge.refreshNoteRefs(source).then((refs) => {
          if (context.aborted) return null;
          const fallback = bridge.getNoteRefs?.();
          const resolved =
            refs ??
            (fallback && fallback.source === source ? fallback.refs : null);
          return buildSuggestResult(trigger, live, source, resolved);
        });
      }
      return buildSuggestResult(trigger, live, source);
    }
    const needsCompletions =
      trigger.kind !== "prose" && bridge.getCompletions().length === 0;
    const needsSymbols =
      (trigger.kind === "math" ||
        trigger.kind === "latex" ||
        trigger.dottedScope === "sym") &&
      bridge.getSymbols().length === 0;
    if ((needsCompletions || needsSymbols) && bridge.ensureLoaded) {
      return bridge.ensureLoaded().then(() => {
        if (context.aborted) return null;
        return buildSuggestResult(trigger, live, source);
      });
    }
    return buildSuggestResult(trigger, live, source);
  };
}

function suggestOptionAddons() {
  return [
    {
      position: 20,
      render(completion: Completion) {
        const ranked = (completion as SuggestCompletion).ranked;
        if (!ranked) return null;
        const badge = suggestBadgeFor(ranked);
        const span = document.createElement("span");
        span.className = `cm-sg-badge cm-sg-badge-${badge.variant}`;
        span.setAttribute("aria-hidden", "true");
        span.appendChild(document.createTextNode(badge.text));
        return span;
      },
    },
    {
      position: 90,
      render(completion: Completion) {
        const ranked = (completion as SuggestCompletion).ranked;
        if (!ranked?.sourceFile) return null;
        const span = document.createElement("span");
        span.className = "cm-sg-src";
        span.appendChild(document.createTextNode(ranked.sourceFile));
        return span;
      },
    },
  ];
}

function suggestExtensions(
  live: LiveEditor,
  activateOnTyping = true,
): Extension {
  return [
    autocompletion({
      defaultKeymap: false,
      icons: false,
      interactionDelay: 0,
      activateOnTypingDelay: 50,
      activateOnTyping,
      closeOnBlur: true,
      override: [suggestCompletionSource(live)],
      addToOptions: suggestOptionAddons(),
      maxRenderedOptions: SUGGEST_LIMIT,
    }),
    tooltips({
      position: "fixed",
      tooltipSpace: suggestTooltipSpace,
    }),
    EditorState.phrases.of({
      Completions: m.suggest_listbox_label(),
    }),
  ];
}

/**
 * The editor owned shortcuts. Matching reads `KeyboardEvent.code`, as the
 * window matcher does, so it does not depend on the keyboard layout.
 */
function keysExtension(bindings: Bindings, live?: LiveEditor): Extension {
  const table = editorKeyTable(bindings);
  const swallow = HISTORY_DEFAULTS.filter((combo) => !table.has(combo));
  return [
    bindingsFacet.of(bindings),
    Prec.high(
      keymap.of([
        {
          any: (view, event) => {
            const combo = comboFromEvent(event);
            if (!combo) return false;
            const command = table.get(combo);
            if (!command && !swallow.includes(combo)) return false;
            // WebView2 has its own meaning for some of these (Ctrl+= zooms,
            // Ctrl+Shift+C inspects in a dev build), so the default goes.
            event.preventDefault();
            if (command === "undo") return undoCommand(view) || true;
            if (command === "redo") return redoCommand(view) || true;
            if (command === "trigger-suggest")
              return startCompletion(view) || true;
            if (command === "spell-fix") {
              if (live) openSpellFixAtCaretInView(view, live);
              return true;
            }
            if (command) {
              if (live?.onFormat?.(command)) return true;
              return runFormat(command)(view);
            }
            // A history or completion default chord that gave up its owner does nothing now.
            return true;
          },
        },
      ]),
    ),
  ];
}

/**
 * Line wrapping, the classes and sizes the CSS reads, and which brackets
 * CodeMirror closes. `$` is closed by our own input handler, which reads
 * `autopair` from the facet.
 */
function prefsExtensions(prefs: EditorPrefs): Extension {
  return [
    prefsFacet.of(prefs),
    prefs.wrap ? EditorView.lineWrapping : [],
    EditorView.editorAttributes.of({
      class: prefsClass(prefs),
      style: prefsStyle(prefs),
    }),
    Prec.high(
      EditorState.languageData.of(() => [
        { closeBrackets: { brackets: pairedBrackets(prefs.autopair) } },
      ]),
    ),
  ];
}

const setRenderedEffect = StateEffect.define<boolean>();
const setFontsEffect = StateEffect.define<EditorFonts>();
const setDiagnosticsEffect = StateEffect.define<PlanDiagnostic[]>();
const setMathEffect = StateEffect.define<MathSnapshot>();
const setImagesEffect = StateEffect.define<ReadonlyMap<string, ImageRecord>>();
const setNotePathEffect = StateEffect.define<string>();
const refreshTableLocaleEffect = StateEffect.define<TableWidgetCopy>();

const emptyDecorations = {
  inline: Decoration.none,
  points: Decoration.none,
  lines: Decoration.none,
};

class TextChip extends WidgetType {
  constructor(
    readonly text: string,
    readonly className: string,
    readonly openAt: number,
    readonly title = "",
    readonly box: { width: number; height: number } | null = null,
  ) {
    super();
  }

  eq(other: WidgetType): boolean {
    return (
      other instanceof TextChip &&
      other.text === this.text &&
      other.className === this.className &&
      other.openAt === this.openAt &&
      other.title === this.title &&
      other.box?.width === this.box?.width &&
      other.box?.height === this.box?.height
    );
  }

  toDOM(): HTMLElement {
    const chip = document.createElement("span");
    if (this.className) chip.className = this.className;
    chip.appendChild(document.createTextNode(this.text));
    if (isMathClass(this.className) || this.className.includes("cm-image")) {
      chip.dataset.source = String(this.openAt);
    }
    if (this.title) chip.title = this.title;
    if (this.box && this.box.width > 0 && this.box.height > 0) {
      chip.style.minWidth = `calc(${this.box.width}px * var(--editor-render-scale, 1) * var(--pz, 1))`;
      chip.style.minHeight = `calc(${this.box.height}px * var(--editor-render-scale, 1) * var(--pz, 1))`;
      chip.style.display = "inline-block";
    }
    return chip;
  }

  ignoreEvent(event: Event): boolean {
    const opens =
      isMathClass(this.className) || this.className.includes("cm-image");
    if (!opens) return false;
    return (
      event.type === "mousedown" ||
      event.type === "mouseup" ||
      event.type === "click"
    );
  }
}

function isMathClass(className: string): boolean {
  return className.split(" ").some((name) => name.startsWith("cm-math"));
}

class FormulaWidget extends WidgetType {
  constructor(
    readonly openAt: number,
    readonly block: boolean,
    readonly url: string,
    readonly widthPx: number,
    readonly heightPx: number,
    readonly baselinePx: number,
    readonly label: string,
  ) {
    super();
  }

  eq(other: WidgetType): boolean {
    return (
      other instanceof FormulaWidget &&
      other.url === this.url &&
      other.block === this.block &&
      other.openAt === this.openAt &&
      other.widthPx === this.widthPx &&
      other.heightPx === this.heightPx
    );
  }

  toDOM(): HTMLElement {
    const host = document.createElement(this.block ? "div" : "span");
    host.className = this.block
      ? "cm-math-formula cm-math-formula-block"
      : "cm-math-formula";
    host.dataset.source = String(this.openAt);
    const image = document.createElement("img");
    image.src = this.url;
    image.alt = this.label;
    image.draggable = false;
    const width = Math.max(1, this.widthPx);
    const height = Math.max(1, this.heightPx);
    image.style.width = `calc(${width}px * var(--editor-render-scale, 1) * var(--pz, 1))`;
    image.style.height = `calc(${height}px * var(--editor-render-scale, 1) * var(--pz, 1))`;
    if (!this.block) {
      image.style.verticalAlign = `calc(${this.baselinePx - height}px * var(--editor-render-scale, 1) * var(--pz, 1))`;
    }
    host.appendChild(image);
    return host;
  }

  ignoreEvent(event: Event): boolean {
    return (
      event.type === "mousedown" ||
      event.type === "mouseup" ||
      event.type === "click"
    );
  }
}

class MathPreviewWidget extends WidgetType {
  constructor(
    readonly url: string,
    readonly widthPx: number,
    readonly heightPx: number,
    readonly error: string,
    readonly pending: string,
  ) {
    super();
  }

  eq(other: WidgetType): boolean {
    return (
      other instanceof MathPreviewWidget &&
      other.url === this.url &&
      other.error === this.error &&
      other.pending === this.pending &&
      other.widthPx === this.widthPx
    );
  }

  toDOM(): HTMLElement {
    const host = document.createElement("div");
    host.className = "cm-math-preview";
    if (this.url) {
      const image = document.createElement("img");
      image.src = this.url;
      image.alt = "";
      image.draggable = false;
      image.style.width = `calc(${Math.max(1, this.widthPx)}px * var(--editor-render-scale, 1) * var(--pz, 1))`;
      image.style.height = `calc(${Math.max(1, this.heightPx)}px * var(--editor-render-scale, 1) * var(--pz, 1))`;
      host.appendChild(image);
      return host;
    }
    host.classList.add("cm-math-preview-error");
    host.appendChild(document.createTextNode(this.error || this.pending));
    return host;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class PictureWidget extends WidgetType {
  constructor(
    readonly openAt: number,
    readonly url: string,
    readonly width: number,
    readonly block: boolean,
    readonly widthCss: string | null,
    readonly caption: string | null,
    readonly isFigure: boolean,
  ) {
    super();
  }

  eq(other: WidgetType): boolean {
    return (
      other instanceof PictureWidget &&
      other.url === this.url &&
      other.openAt === this.openAt &&
      other.width === this.width &&
      other.block === this.block &&
      other.widthCss === this.widthCss &&
      other.caption === this.caption &&
      other.isFigure === this.isFigure
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const host = document.createElement(
      this.isFigure ? "figure" : this.block ? "div" : "span",
    );
    host.className = this.isFigure
      ? "cm-image-frame cm-figure-frame"
      : "cm-image-frame";
    host.dataset.source = String(this.openAt);
    host.addEventListener("mousedown", (event) => {
      if (!(event instanceof MouseEvent) || event.button !== 0) return;
      event.preventDefault();
      const pos = Math.max(0, Math.min(this.openAt, view.state.doc.length));
      view.dispatch({ selection: { anchor: pos } });
      view.focus();
    });
    const image = document.createElement("img");
    image.src = this.url;
    image.alt = this.caption ?? "";
    image.draggable = false;
    if (this.widthCss) {
      image.style.width = this.widthCss;
    } else if (this.width > 0) {
      image.style.width = `calc(${Math.min(this.width, 720)}px * var(--pz, 1))`;
    }
    image.style.maxWidth = "100%";
    image.style.height = "auto";
    host.appendChild(image);
    if (this.isFigure && this.caption) {
      const cap = document.createElement("figcaption");
      cap.className = "cm-image-caption";
      cap.appendChild(document.createTextNode(this.caption));
      host.appendChild(cap);
    }
    return host;
  }

  ignoreEvent(event: Event): boolean {
    return (
      event.type === "mousedown" ||
      event.type === "mouseup" ||
      event.type === "click"
    );
  }
}

function cloneParsedTable(table: ParsedTable): ParsedTable {
  return {
    ...table,
    columnSpecs: table.columnSpecs ? [...table.columnSpecs] : null,
    header: table.header ? table.header.map((cell) => ({ ...cell })) : null,
    rows: table.rows.map((row) => row.map((cell) => ({ ...cell }))),
  };
}

function setButtonText(button: HTMLButtonElement, text: string): void {
  button.replaceChildren(document.createTextNode(text));
  button.setAttribute("aria-label", text);
}

type TableController = {
  view: EditorView;
  spanFrom: number;
  replaceFrom: number;
  replaceTo: number;
  table: ParsedTable;
  serialized: string;
  copy: TableWidgetCopy;
  dirty: boolean;
  isComposing: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  pendingFocus: { row: number; col: number } | null;
  wrap: HTMLDivElement;
  bar: HTMLDivElement;
  addRowBtn: HTMLButtonElement;
  removeRowBtn: HTMLButtonElement;
  addColBtn: HTMLButtonElement;
  removeColBtn: HTMLButtonElement;
  headerBtn: HTMLButtonElement;
  borderGroup: HTMLDivElement;
  borderBtns: Record<TableBorderStyle, HTMLButtonElement>;
  sourceBtn: HTMLButtonElement;
  tableEl: HTMLTableElement;
  thead: HTMLTableSectionElement;
  tbody: HTMLTableSectionElement;
  flush: () => void;
  revealSource: () => void;
};

const tableControllers = new WeakMap<HTMLElement, TableController>();
const activeTableControllers = new WeakMap<EditorView, Set<TableController>>();

function viewTableControllers(view: EditorView): Set<TableController> {
  let set = activeTableControllers.get(view);
  if (!set) {
    set = new Set();
    activeTableControllers.set(view, set);
  }
  return set;
}

function flushActiveTableWidgets(view: EditorView): void {
  const set = activeTableControllers.get(view);
  if (!set) return;
  for (const ctrl of [...set]) {
    ctrl.flush();
  }
}

function focusTableCell(ctrl: TableController, row: number, col: number): void {
  const total = tableTotalRows(ctrl.table);
  if (total <= 0 || ctrl.table.cols <= 0) return;
  const r = Math.max(0, Math.min(row, total - 1));
  const c = Math.max(0, Math.min(col, ctrl.table.cols - 1));
  const input = ctrl.tableEl.querySelector<HTMLInputElement>(
    `input.cm-tbl-cell[data-row="${r}"][data-col="${c}"]`,
  );
  input?.focus();
}

function dispatchTableEdit(
  ctrl: TableController,
  nextTable: ParsedTable,
  pendingFocus?: { row: number; col: number } | null,
): void {
  const nextText = serializeTable(nextTable);
  const docLen = ctrl.view.state.doc.length;
  if (
    ctrl.replaceFrom < 0 ||
    ctrl.replaceFrom > ctrl.replaceTo ||
    ctrl.replaceTo > docLen
  ) {
    return;
  }
  if (pendingFocus !== undefined) {
    ctrl.pendingFocus = pendingFocus;
  }
  const current = ctrl.view.state.sliceDoc(ctrl.replaceFrom, ctrl.replaceTo);
  if (nextText === current) {
    if (ctrl.pendingFocus) {
      const target = ctrl.pendingFocus;
      ctrl.pendingFocus = null;
      focusTableCell(ctrl, target.row, target.col);
    }
    return;
  }
  ctrl.view.dispatch({
    changes: { from: ctrl.replaceFrom, to: ctrl.replaceTo, insert: nextText },
    annotations: [
      isolateHistory.of("full"),
      Transaction.userEvent.of("input.table"),
    ],
  });
}

function createTableCellInput(
  ctrl: TableController,
  row: number,
  col: number,
  value: string,
): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "text";
  input.className = "cm-tbl-cell";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.dataset.row = String(row);
  input.dataset.col = String(col);
  input.value = value;
  input.setAttribute("aria-label", ctrl.copy.cellLabel(row + 1, col + 1));

  input.addEventListener("compositionstart", () => {
    ctrl.isComposing = true;
    if (ctrl.timer !== null) {
      clearTimeout(ctrl.timer);
      ctrl.timer = null;
    }
  });

  input.addEventListener("compositionend", () => {
    ctrl.isComposing = false;
    const r = Number(input.dataset.row);
    const c = Number(input.dataset.col);
    ctrl.table = updateTableCell(ctrl.table, r, c, input.value);
    ctrl.dirty = true;
    ctrl.flush();
  });

  input.addEventListener("input", () => {
    const r = Number(input.dataset.row);
    const c = Number(input.dataset.col);
    ctrl.table = updateTableCell(ctrl.table, r, c, input.value);
    ctrl.dirty = true;
    if (ctrl.timer !== null) {
      clearTimeout(ctrl.timer);
      ctrl.timer = null;
    }
    if (!ctrl.isComposing) {
      ctrl.timer = setTimeout(() => {
        ctrl.timer = null;
        if (!ctrl.isComposing && ctrl.dirty) {
          ctrl.flush();
        }
      }, 250);
    }
  });

  input.addEventListener("blur", () => {
    if (!ctrl.isComposing && ctrl.dirty) {
      ctrl.flush();
    }
  });

  input.addEventListener("keydown", (event) => {
    const combo = comboFromEvent(event);
    if (combo) {
      const table = editorKeyTable(ctrl.view.state.facet(bindingsFacet));
      const cmd = table.get(combo);
      if (cmd === "undo" || cmd === "redo") {
        event.preventDefault();
        event.stopPropagation();
        if (ctrl.dirty) ctrl.flush();
        if (cmd === "undo") undoCommand(ctrl.view);
        else redoCommand(ctrl.view);
        return;
      }
    }

    if (event.ctrlKey || event.altKey || event.metaKey) return;

    if (event.key === "Escape") {
      if (ctrl.isComposing || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      ctrl.revealSource();
      return;
    }

    if (ctrl.isComposing || event.isComposing) return;

    const r = Number(input.dataset.row);
    const c = Number(input.dataset.col);
    const total = tableTotalRows(ctrl.table);
    const cols = ctrl.table.cols;

    if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      ctrl.flush();
      if (event.shiftKey) {
        if (c > 0) focusTableCell(ctrl, r, c - 1);
        else if (r > 0) focusTableCell(ctrl, r - 1, cols - 1);
        return;
      }
      if (c + 1 < cols) {
        focusTableCell(ctrl, r, c + 1);
      } else if (r + 1 < total) {
        focusTableCell(ctrl, r + 1, 0);
      } else if (total < TABLE_MAX_ROWS) {
        const nextTable = addTableRow(ctrl.table);
        dispatchTableEdit(ctrl, nextTable, { row: total, col: 0 });
      }
      return;
    }

    if (event.key === "ArrowUp" && !event.shiftKey) {
      if (r > 0) {
        event.preventDefault();
        event.stopPropagation();
        ctrl.flush();
        focusTableCell(ctrl, r - 1, c);
      }
      return;
    }

    if (event.key === "ArrowDown" && !event.shiftKey) {
      if (r + 1 < total) {
        event.preventDefault();
        event.stopPropagation();
        ctrl.flush();
        focusTableCell(ctrl, r + 1, c);
      }
      return;
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      ctrl.flush();
      if (r + 1 < total) {
        focusTableCell(ctrl, r + 1, c);
      }
    }
  });

  return input;
}

function buildTableSections(ctrl: TableController): void {
  const table = ctrl.table;
  const thead = ctrl.thead;
  const tbody = ctrl.tbody;
  thead.replaceChildren();
  tbody.replaceChildren();

  let visualRow = 0;
  if (table.header !== null) {
    const tr = document.createElement("tr");
    for (let c = 0; c < table.cols; c += 1) {
      const th = document.createElement("th");
      th.scope = "col";
      th.appendChild(
        createTableCellInput(ctrl, visualRow, c, table.header[c]?.text ?? ""),
      );
      tr.appendChild(th);
    }
    thead.appendChild(tr);
    visualRow += 1;
  }

  for (let r = 0; r < table.rows.length; r += 1) {
    const tr = document.createElement("tr");
    const row = table.rows[r]!;
    for (let c = 0; c < table.cols; c += 1) {
      const td = document.createElement("td");
      td.appendChild(
        createTableCellInput(ctrl, visualRow, c, row[c]?.text ?? ""),
      );
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
    visualRow += 1;
  }
}

function syncTableToolbar(ctrl: TableController): void {
  const table = ctrl.table;
  const copy = ctrl.copy;
  const total = tableTotalRows(table);

  ctrl.bar.setAttribute("aria-label", copy.barLabel);
  setButtonText(ctrl.addRowBtn, copy.addRow);
  setButtonText(ctrl.removeRowBtn, copy.removeRow);
  setButtonText(ctrl.addColBtn, copy.addCol);
  setButtonText(ctrl.removeColBtn, copy.removeCol);
  setButtonText(ctrl.headerBtn, copy.toggleHeader);
  ctrl.borderGroup.setAttribute("aria-label", copy.bordersHeading);
  setButtonText(ctrl.borderBtns.grid, copy.borderGrid);
  setButtonText(ctrl.borderBtns.horizontal, copy.borderHorizontal);
  setButtonText(ctrl.borderBtns.none, copy.borderNone);
  setButtonText(ctrl.sourceBtn, copy.showSource);

  ctrl.addRowBtn.disabled = total >= TABLE_MAX_ROWS;
  ctrl.removeRowBtn.disabled =
    total <= TABLE_MIN_ROWS || table.rows.length === 0;
  ctrl.addColBtn.disabled = table.cols >= TABLE_MAX_COLS;
  ctrl.removeColBtn.disabled = table.cols <= TABLE_MIN_COLS;
  ctrl.headerBtn.setAttribute(
    "aria-pressed",
    table.header !== null ? "true" : "false",
  );

  for (const style of ["grid", "horizontal", "none"] as const) {
    const active = table.customStroke === null && table.border === style;
    ctrl.borderBtns[style].setAttribute(
      "aria-pressed",
      active ? "true" : "false",
    );
  }

  ctrl.wrap.dataset.border = table.border;
  ctrl.wrap.style.marginInlineStart = table.indent
    ? `calc(${table.indent.length}ch * var(--pz, 1))`
    : "";
  ctrl.tableEl.className = `cm-tbl-grid cm-tbl-b-${table.border}`;
}

function reconcileTableGrid(ctrl: TableController): void {
  const table = ctrl.table;
  const activeEl =
    typeof document !== "undefined" ? document.activeElement : null;
  const focusedInput =
    activeEl instanceof HTMLInputElement &&
    activeEl.classList.contains("cm-tbl-cell") &&
    ctrl.wrap.contains(activeEl)
      ? activeEl
      : null;
  const focusedCoords = focusedInput
    ? {
        row: Number(focusedInput.dataset.row),
        col: Number(focusedInput.dataset.col),
      }
    : null;

  const domHasHeader = ctrl.thead.rows.length === 1;
  const domBodyRows = ctrl.tbody.rows.length;
  const sampleRow = ctrl.thead.rows[0] ?? ctrl.tbody.rows[0];
  const domCols = sampleRow ? sampleRow.cells.length : 0;

  const sameShape =
    domHasHeader === (table.header !== null) &&
    domBodyRows === table.rows.length &&
    domCols === table.cols;

  if (!sameShape) {
    buildTableSections(ctrl);
    const target = ctrl.pendingFocus ?? focusedCoords;
    ctrl.pendingFocus = null;
    if (target) {
      focusTableCell(ctrl, target.row, target.col);
    }
    return;
  }

  const allRows: TableCell[][] = table.header
    ? [table.header, ...table.rows]
    : table.rows;
  for (let r = 0; r < allRows.length; r += 1) {
    const row = allRows[r]!;
    for (let c = 0; c < table.cols; c += 1) {
      const input = ctrl.tableEl.querySelector<HTMLInputElement>(
        `input.cm-tbl-cell[data-row="${r}"][data-col="${c}"]`,
      );
      if (!input) continue;
      input.setAttribute("aria-label", ctrl.copy.cellLabel(r + 1, c + 1));
      const nextValue = row[c]?.text ?? "";
      if (input === focusedInput && ctrl.dirty) {
        continue;
      }
      if (input.value !== nextValue) {
        const selStart = input === focusedInput ? input.selectionStart : null;
        const selEnd = input === focusedInput ? input.selectionEnd : null;
        input.value = nextValue;
        if (input === focusedInput && selStart !== null && selEnd !== null) {
          const max = nextValue.length;
          input.setSelectionRange(
            Math.min(selStart, max),
            Math.min(selEnd, max),
          );
        }
      }
    }
  }

  if (ctrl.pendingFocus) {
    const target = ctrl.pendingFocus;
    ctrl.pendingFocus = null;
    focusTableCell(ctrl, target.row, target.col);
  }
}

class TableGridWidget extends WidgetType {
  constructor(
    readonly spanFrom: number,
    readonly replaceFrom: number,
    readonly replaceTo: number,
    readonly table: ParsedTable,
    readonly serialized: string,
    readonly copy: TableWidgetCopy,
  ) {
    super();
  }

  eq(other: WidgetType): boolean {
    return (
      other instanceof TableGridWidget &&
      other.spanFrom === this.spanFrom &&
      other.replaceFrom === this.replaceFrom &&
      other.replaceTo === this.replaceTo &&
      other.serialized === this.serialized &&
      other.copy.localeKey === this.copy.localeKey
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "cm-tbl-wrap";

    const bar = document.createElement("div");
    bar.className = "cm-tbl-bar";
    bar.setAttribute("role", "toolbar");

    const makeBtn = (cls = "cm-tbl-btn"): HTMLButtonElement => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = cls;
      return btn;
    };

    const addRowBtn = makeBtn();
    const removeRowBtn = makeBtn();
    const addColBtn = makeBtn();
    const removeColBtn = makeBtn();
    const headerBtn = makeBtn();
    const borderGroup = document.createElement("div");
    borderGroup.className = "cm-tbl-borders";
    borderGroup.setAttribute("role", "group");
    const borderBtns: Record<TableBorderStyle, HTMLButtonElement> = {
      grid: makeBtn("cm-tbl-btn cm-tbl-border-btn"),
      horizontal: makeBtn("cm-tbl-btn cm-tbl-border-btn"),
      none: makeBtn("cm-tbl-btn cm-tbl-border-btn"),
    };
    borderGroup.append(borderBtns.grid, borderBtns.horizontal, borderBtns.none);
    const sourceBtn = makeBtn("cm-tbl-btn cm-tbl-src");

    bar.append(
      addRowBtn,
      removeRowBtn,
      addColBtn,
      removeColBtn,
      headerBtn,
      borderGroup,
      sourceBtn,
    );

    const scroll = document.createElement("div");
    scroll.className = "cm-tbl-scroll";
    const tableEl = document.createElement("table");
    const thead = document.createElement("thead");
    const tbody = document.createElement("tbody");
    tableEl.append(thead, tbody);
    scroll.appendChild(tableEl);
    wrap.append(bar, scroll);

    const ctrl: TableController = {
      view,
      spanFrom: this.spanFrom,
      replaceFrom: this.replaceFrom,
      replaceTo: this.replaceTo,
      table: cloneParsedTable(this.table),
      serialized: this.serialized,
      copy: this.copy,
      dirty: false,
      isComposing: false,
      timer: null,
      pendingFocus: null,
      wrap,
      bar,
      addRowBtn,
      removeRowBtn,
      addColBtn,
      removeColBtn,
      headerBtn,
      borderGroup,
      borderBtns,
      sourceBtn,
      tableEl,
      thead,
      tbody,
      flush: () => {
        if (ctrl.timer !== null) {
          clearTimeout(ctrl.timer);
          ctrl.timer = null;
        }
        if (!ctrl.dirty) return;
        ctrl.dirty = false;
        dispatchTableEdit(ctrl, ctrl.table);
      },
      revealSource: () => {
        ctrl.flush();
        const pos = Math.max(
          0,
          Math.min(ctrl.spanFrom + 1, ctrl.view.state.doc.length),
        );
        ctrl.view.dispatch({
          selection: { anchor: pos },
          scrollIntoView: true,
        });
        ctrl.view.focus();
      },
    };

    const runMutation = (mutate: (t: ParsedTable) => ParsedTable) => {
      ctrl.flush();
      const next = mutate(ctrl.table);
      if (next === ctrl.table) return;
      dispatchTableEdit(ctrl, next);
    };

    addRowBtn.addEventListener("click", () => runMutation(addTableRow));
    removeRowBtn.addEventListener("click", () => runMutation(removeTableRow));
    addColBtn.addEventListener("click", () => runMutation(addTableCol));
    removeColBtn.addEventListener("click", () => runMutation(removeTableCol));
    headerBtn.addEventListener("click", () => runMutation(toggleTableHeader));
    borderBtns.grid.addEventListener("click", () =>
      runMutation((t) => setTableBorder(t, "grid")),
    );
    borderBtns.horizontal.addEventListener("click", () =>
      runMutation((t) => setTableBorder(t, "horizontal")),
    );
    borderBtns.none.addEventListener("click", () =>
      runMutation((t) => setTableBorder(t, "none")),
    );
    sourceBtn.addEventListener("click", () => ctrl.revealSource());

    tableControllers.set(wrap, ctrl);
    viewTableControllers(view).add(ctrl);
    syncTableToolbar(ctrl);
    buildTableSections(ctrl);
    return wrap;
  }

  updateDOM(dom: HTMLElement, view: EditorView): boolean {
    const ctrl = tableControllers.get(dom);
    if (!ctrl) return false;
    if (ctrl.view !== view) {
      activeTableControllers.get(ctrl.view)?.delete(ctrl);
      ctrl.view = view;
      viewTableControllers(view).add(ctrl);
    }
    ctrl.spanFrom = this.spanFrom;
    ctrl.replaceFrom = this.replaceFrom;
    ctrl.replaceTo = this.replaceTo;
    ctrl.serialized = this.serialized;
    ctrl.copy = this.copy;
    if (!ctrl.dirty) {
      ctrl.table = cloneParsedTable(this.table);
    }
    syncTableToolbar(ctrl);
    reconcileTableGrid(ctrl);
    return true;
  }

  destroy(dom: HTMLElement): void {
    const ctrl = tableControllers.get(dom);
    if (!ctrl) return;
    if (ctrl.timer !== null) {
      clearTimeout(ctrl.timer);
      ctrl.timer = null;
    }
    activeTableControllers.get(ctrl.view)?.delete(ctrl);
    tableControllers.delete(dom);
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function formulaPaint(
  source: string,
  block: boolean,
  math: MathSnapshot,
): FormulaPaint | undefined {
  return math.paints.get(
    mathCacheKey(
      { source, block, color: math.color, sizePt: math.sizePt },
      math.preamble,
    ),
  );
}

function widgetForRange(
  range: { from: number; to: number; text: string; className: string },
  openAt: number,
  source: string,
  spans: Span[],
  math: MathSnapshot,
  images: ReadonlyMap<string, ImageRecord>,
  notePath: string,
): WidgetType {
  if (isMathClass(range.className)) {
    const block = range.className.includes("cm-math-block");
    const paint = formulaPaint(range.text, block, math);
    const reserved = math.sizes.get(sizeKey(range.text, block));
    if (paint?.url && !paint.error) {
      return new FormulaWidget(
        openAt,
        block,
        paint.url,
        paint.widthPx,
        paint.heightPx,
        paint.baselinePx,
        range.text,
      );
    }
    return new TextChip(
      range.text,
      range.className,
      openAt,
      paint?.error ?? "",
      reserved ? { width: reserved.widthPx, height: reserved.heightPx } : null,
    );
  }
  if (range.className.includes("cm-image")) {
    const record = images.get(`${notePath}\0${range.text}`);
    const block = range.className.includes("cm-image-block");
    if (record?.url && !record.error) {
      const span = spans.find(
        (item) =>
          item.kind === "image" &&
          item.from === range.from &&
          item.to === range.to,
      );
      const meta = span ? parseImageSpan(source, span) : null;
      const widthCss = meta?.width ? parseTypstWidthCss(meta.width) : null;
      return new PictureWidget(
        openAt,
        record.url,
        record.width,
        block,
        widthCss,
        meta?.caption ?? null,
        meta?.isFigure ?? false,
      );
    }
    return new TextChip(
      range.text,
      range.className,
      openAt,
      record?.error ?? "",
    );
  }
  return new TextChip(range.text, range.className, openAt);
}

function addMathPreview(
  points: RangeSetBuilder<Decoration>,
  source: string,
  spans: Span[],
  selection: { from: number; to: number }[],
  math: MathSnapshot,
): void {
  if (selection.length !== 1) return;
  const caret = selection[0];
  if (!caret || caret.from !== caret.to) return;
  const pos = caret.from;
  const span = spans.find(
    (item) =>
      item.kind === "math" && item.closed && pos > item.from && pos < item.to,
  );
  if (!span) return;
  const inner = source.slice(span.from + 1, span.to - 1);
  if (!inner) return;
  const paint = formulaPaint(inner, span.block, math);
  const newline = source.indexOf("\n", pos);
  const lineEnd = newline === -1 ? source.length : newline;
  const ready = Boolean(paint?.url && !paint.error);
  points.add(
    lineEnd,
    lineEnd,
    Decoration.widget({
      widget: new MathPreviewWidget(
        ready ? (paint?.url ?? "") : "",
        paint?.widthPx ?? 0,
        paint?.heightPx ?? 0,
        paint?.error ?? "",
        "…",
      ),
      side: 1,
      block: true,
    }),
  );
}

function mergePoints(points: PointWidget[]): PointWidget[] {
  const sorted = [...points].sort((a, b) => a.at - b.at || a.side - b.side);
  const merged: PointWidget[] = [];
  for (const point of sorted) {
    const last = merged[merged.length - 1];
    if (last && last.at === point.at && last.side === point.side) {
      last.text = `${last.text}\n${point.text}`;
      if (
        point.className &&
        !last.className.split(" ").includes(point.className)
      ) {
        last.className = `${last.className} ${point.className}`.trim();
      }
      continue;
    }
    merged.push({ ...point });
  }
  return merged;
}

function decorate(
  source: string,
  spans: Span[],
  selection: { from: number; to: number }[],
  diagnostics: PlanDiagnostic[],
  math: MathSnapshot,
  images: ReadonlyMap<string, ImageRecord>,
  notePath: string,
  tableCopy: TableWidgetCopy,
) {
  const plan = planDecorations(source, spans, selection, diagnostics);
  const inline = new RangeSetBuilder<Decoration>();
  for (const range of flattenRanges(plan)) {
    if (range.from >= range.to) continue;
    if (range.kind === "replace") {
      if (range.className === "cm-table") {
        const span = spans.find(
          (item) =>
            item.kind === "table" &&
            item.from >= range.from &&
            item.to <= range.to,
        );
        const parsed = span
          ? parseSimpleTable(source, span.from, span.to)
          : null;
        if (span && parsed) {
          inline.add(
            range.from,
            range.to,
            Decoration.replace({
              widget: new TableGridWidget(
                span.from,
                range.from,
                span.to,
                parsed,
                serializeTable(parsed),
                tableCopy,
              ),
              block: true,
            }),
          );
        }
        continue;
      }
      if (range.text.length > 0) {
        const openAt =
          isMathClass(range.className) || range.className.includes("cm-image")
            ? range.from + 1
            : range.from;
        inline.add(
          range.from,
          range.to,
          Decoration.replace({
            widget: widgetForRange(
              range,
              openAt,
              source,
              spans,
              math,
              images,
              notePath,
            ),
          }),
        );
      } else {
        inline.add(range.from, range.to, Decoration.replace({}));
      }
      continue;
    }
    if (!range.className) continue;
    inline.add(
      range.from,
      range.to,
      Decoration.mark({ class: range.className }),
    );
  }

  const points = new RangeSetBuilder<Decoration>();
  for (const point of mergePoints(plan.points)) {
    if (!point.text) continue;
    points.add(
      point.at,
      point.at,
      Decoration.widget({
        widget: new TextChip(point.text, point.className, point.at),
        side: point.side,
      }),
    );
  }

  addMathPreview(points, source, spans, selection, math);

  const lines = new RangeSetBuilder<Decoration>();
  for (const line of plan.lines) {
    if (!line.className) continue;
    lines.add(line.at, line.at, Decoration.line({ class: line.className }));
  }

  return {
    inline: inline.finish(),
    points: points.finish(),
    lines: lines.finish(),
  };
}

function selectionRanges(
  selection: EditorSelection,
): { from: number; to: number }[] {
  return selection.ranges.map((range) => ({ from: range.from, to: range.to }));
}

function createPage(
  doc: { toString(): string; length: number },
  rendered: boolean,
  fonts: EditorFonts,
  notePath: string,
): PageState {
  const source = doc.toString();
  const spans = classifySpans(source, 0, source.length).spans;
  const math = emptyMathSnapshot(PAGE_TEXT.white, MATH_SIZE_PT);
  const images = new Map<string, ImageRecord>();
  const tableCopy = currentTableCopy();
  const drawn = rendered
    ? decorate(
        source,
        spans,
        [{ from: 0, to: 0 }],
        [],
        math,
        images,
        notePath,
        tableCopy,
      )
    : emptyDecorations;
  return {
    rendered,
    fonts,
    notePath,
    math,
    images,
    tableCopy,
    spans,
    diagnostics: [],
    ...drawn,
  };
}

function changedRange(tr: Transaction): { from: number; to: number } {
  let from = tr.newDoc.length;
  let to = 0;
  let saw = false;
  tr.changes.iterChanges((_fromA, _toA, fromB, toB) => {
    saw = true;
    from = Math.min(from, fromB);
    to = Math.max(to, toB);
  });
  if (!saw) return { from: 0, to: tr.newDoc.length };
  return { from, to };
}

function updatePage(value: PageState, tr: Transaction): PageState {
  let rendered = value.rendered;
  let fonts = value.fonts;
  let diagnostics = value.diagnostics;
  let math = value.math;
  let images = value.images;
  let notePath = value.notePath;
  let tableCopy = value.tableCopy;
  let modeChanged = false;
  let fontsChanged = false;
  let diagnosticsChanged = false;
  let paintChanged = false;
  for (const effect of tr.effects) {
    if (effect.is(setRenderedEffect)) {
      rendered = effect.value;
      modeChanged = true;
    } else if (effect.is(setFontsEffect)) {
      fonts = effect.value;
      fontsChanged = true;
    } else if (effect.is(setDiagnosticsEffect)) {
      diagnostics = effect.value;
      diagnosticsChanged = true;
    } else if (effect.is(setMathEffect)) {
      math = effect.value;
      paintChanged = true;
    } else if (effect.is(setImagesEffect)) {
      images = effect.value;
      paintChanged = true;
    } else if (effect.is(setNotePathEffect)) {
      notePath = effect.value;
      paintChanged = true;
    } else if (effect.is(refreshTableLocaleEffect)) {
      tableCopy = effect.value;
      paintChanged = true;
    }
  }

  let spans = value.spans;
  if (tr.docChanged) {
    const source = tr.newDoc.toString();
    const change = changedRange(tr);
    spans = integrateSpans(
      spans,
      source,
      change.from,
      change.to,
      (pos, assoc) => tr.changes.mapPos(pos, assoc),
    ).spans;
    diagnostics = [];
    diagnosticsChanged = true;
  }

  const selectionMoved = !tr.newSelection.eq(tr.startState.selection);
  if (
    !tr.docChanged &&
    !diagnosticsChanged &&
    !modeChanged &&
    !fontsChanged &&
    !selectionMoved &&
    !paintChanged
  ) {
    return value;
  }

  if (!rendered) {
    if (
      !value.rendered &&
      value.inline.size === 0 &&
      !fontsChanged &&
      !tr.docChanged &&
      !diagnosticsChanged &&
      !paintChanged
    ) {
      return {
        ...value,
        rendered,
        fonts,
        notePath,
        math,
        images,
        tableCopy,
        spans,
        diagnostics,
      };
    }
    return {
      ...value,
      rendered,
      fonts,
      notePath,
      math,
      images,
      tableCopy,
      spans,
      diagnostics,
      ...emptyDecorations,
    };
  }

  if (
    !tr.docChanged &&
    !diagnosticsChanged &&
    !modeChanged &&
    !fontsChanged &&
    !paintChanged &&
    selectionMoved &&
    caretMoveReplacesRanges(
      tr.newDoc.toString(),
      spans,
      selectionRanges(tr.startState.selection),
      selectionRanges(tr.newSelection),
      diagnostics,
    ) === 0
  ) {
    return value;
  }

  if (
    fontsChanged &&
    !tr.docChanged &&
    !diagnosticsChanged &&
    !modeChanged &&
    !selectionMoved &&
    !paintChanged
  ) {
    return { ...value, fonts };
  }

  const source = tr.newDoc.toString();
  return {
    ...value,
    rendered,
    fonts,
    notePath,
    math,
    images,
    tableCopy,
    spans,
    diagnostics,
    ...decorate(
      source,
      spans,
      selectionRanges(tr.newSelection),
      diagnostics,
      math,
      images,
      notePath,
      tableCopy,
    ),
  };
}

const pageField = StateField.define<PageState>({
  create(state) {
    const config = state.facet(pageConfig);
    return createPage(
      state.doc,
      config.rendered,
      config.fonts,
      config.notePath,
    );
  },
  update: updatePage,
});

type SpellState = {
  issues: SpellRange[];
  activeSuppressPos: number | null;
  decorations: DecorationSet;
};

const setSpellIssuesEffect = StateEffect.define<SpellRange[]>();
const clearSpellIssuesEffect = StateEffect.define<void>();
const removeSpellWordEffect = StateEffect.define<string>();
const clearSpellSuppressEffect = StateEffect.define<void>();
const spellErrMark = Decoration.mark({ class: "cm-spell-err" });

function buildSpellDecorations(
  issues: readonly SpellRange[],
  activeSuppressPos: number | null,
  docLength: number,
): DecorationSet {
  if (issues.length === 0) return Decoration.none;
  const builder = new RangeSetBuilder<Decoration>();
  let lastTo = 0;
  for (const issue of issues) {
    if (issue.from < lastTo || issue.from >= issue.to || issue.to > docLength) {
      continue;
    }
    if (isIssueSuppressed(issue, activeSuppressPos)) continue;
    builder.add(issue.from, issue.to, spellErrMark);
    lastTo = issue.to;
  }
  return builder.finish();
}

function mapSpellIssues(
  issues: readonly SpellRange[],
  tr: Transaction,
): SpellRange[] {
  if (issues.length === 0) return [];
  const touched: { from: number; to: number }[] = [];
  tr.changes.iterChangedRanges((fromA, toA) => {
    touched.push({ from: fromA, to: toA });
  });
  const docLength = tr.newDoc.length;
  const mapped: SpellRange[] = [];
  for (const issue of issues) {
    const hit = touched.some(
      (range) => range.from <= issue.to && range.to >= issue.from,
    );
    if (hit) continue;
    const from = tr.changes.mapPos(issue.from, 1);
    const to = tr.changes.mapPos(issue.to, -1);
    if (from < to && to <= docLength) {
      mapped.push({ from, to, word: issue.word });
    }
  }
  return mapped;
}

type PendingSpellFix = {
  token: number;
  raf: number;
};

const pendingSpellFixes = new WeakMap<EditorView, PendingSpellFix>();
const SPELL_SUPPRESS_WORD_RE = /^[\p{L}\p{N}\p{M}'\u2019-]*$/u;

function spellFixState(view: EditorView): PendingSpellFix {
  let state = pendingSpellFixes.get(view);
  if (!state) {
    state = { token: 0, raf: 0 };
    pendingSpellFixes.set(view, state);
  }
  return state;
}

function cancelPendingSpellFix(view: EditorView): void {
  const state = pendingSpellFixes.get(view);
  if (!state) return;
  state.token += 1;
  if (state.raf !== 0) {
    cancelAnimationFrame(state.raf);
    state.raf = 0;
  }
}

function isPosVerticallyVisible(view: EditorView, pos: number): boolean {
  const container = view.dom.closest(".pg-scroll") ?? view.scrollDOM;
  const containerRect = container.getBoundingClientRect();
  // Zero-height / unlaid-out containers (such as jsdom) are treated as visible
  // so synchronous keyboard invocation stays immediate.
  if (containerRect.height <= 0) return true;

  const viewportHeight = typeof window === "undefined" ? 0 : window.innerHeight;
  const visibleTop = Math.max(containerRect.top, 0);
  const visibleBottom =
    viewportHeight > 0
      ? Math.min(containerRect.bottom, viewportHeight)
      : containerRect.bottom;
  if (visibleBottom <= visibleTop) return false;

  const coords = view.coordsAtPos(pos);
  if (!coords) return false;
  return coords.top >= visibleTop && coords.bottom <= visibleBottom;
}

function stayWithinUntrackedWord(
  doc: EditorState["doc"],
  prevPos: number,
  nextPos: number,
): boolean {
  if (Math.abs(nextPos - prevPos) > 128) return false;
  const from = Math.min(prevPos, nextPos);
  const to = Math.max(prevPos, nextPos);
  if (doc.lineAt(from).number !== doc.lineAt(to).number) return false;
  return SPELL_SUPPRESS_WORD_RE.test(doc.sliceString(from, to));
}

function openSpellFixAtCaretInView(
  view: EditorView,
  live: LiveEditor,
): boolean {
  cancelPendingSpellFix(view);
  if (!view.state.facet(prefsFacet).spellcheck) return false;
  if (view.state.selection.ranges.length !== 1) return false;
  const head = view.state.selection.main.head;
  const spell = view.state.field(spellField, false);
  if (!spell || spell.issues.length === 0) return false;
  const issue = findSpellIssueAtPos(spell.issues, head);
  if (!issue) return false;
  closeCompletion(view);
  live.onSelection?.(null);

  if (isPosVerticallyVisible(view, issue.from)) {
    const at = spellMenuCoordinates(view, issue.from, head);
    live.onSpellMenu?.({ issue, at });
    return true;
  }

  const pending = spellFixState(view);
  const token = ++pending.token;
  view.dispatch({ effects: EditorView.scrollIntoView(issue.from) });
  view.requestMeasure({
    read: () => null,
    write: () => {
      if (pending.token !== token || !view.dom.isConnected) return;
      pending.raf = requestAnimationFrame(() => {
        pending.raf = 0;
        if (pending.token !== token || !view.dom.isConnected) return;
        if (!view.state.facet(prefsFacet).spellcheck) return;
        if (view.state.selection.ranges.length !== 1) return;
        const currentHead = view.state.selection.main.head;
        const currentSpell = view.state.field(spellField, false);
        if (!currentSpell || currentSpell.issues.length === 0) return;
        const currentIssue = findSpellIssueAtPos(
          currentSpell.issues,
          currentHead,
        );
        if (!currentIssue) return;
        const at = spellMenuCoordinates(view, currentIssue.from, currentHead);
        live.onSpellMenu?.({ issue: currentIssue, at });
      });
    },
  });
  return true;
}

const spellField = StateField.define<SpellState>({
  create() {
    return {
      issues: [],
      activeSuppressPos: null,
      decorations: Decoration.none,
    };
  },
  update(value, tr) {
    let issues = value.issues;
    let activeSuppressPos = value.activeSuppressPos;
    let changed = false;

    if (tr.docChanged) {
      issues = mapSpellIssues(issues, tr);
      const isUserEdit =
        (tr.isUserEvent("input") || tr.isUserEvent("delete")) &&
        !tr.isUserEvent("input.spell");
      if (
        isUserEdit &&
        tr.newSelection.ranges.length === 1 &&
        tr.newSelection.main.empty
      ) {
        activeSuppressPos = tr.newSelection.main.head;
      } else {
        activeSuppressPos = null;
      }
      changed = true;
    }

    for (const effect of tr.effects) {
      if (effect.is(setSpellIssuesEffect)) {
        issues = effect.value;
        if (
          activeSuppressPos !== null &&
          !issues.some((issue) => isIssueSuppressed(issue, activeSuppressPos))
        ) {
          activeSuppressPos = null;
        }
        changed = true;
      } else if (effect.is(clearSpellIssuesEffect)) {
        issues = [];
        activeSuppressPos = null;
        changed = true;
      } else if (effect.is(removeSpellWordEffect)) {
        const needle = normalizeSpellWord(effect.value);
        const next = issues.filter(
          (issue) => normalizeSpellWord(issue.word) !== needle,
        );
        if (next.length !== issues.length) {
          issues = next;
          changed = true;
        }
      } else if (effect.is(clearSpellSuppressEffect)) {
        if (activeSuppressPos !== null) {
          activeSuppressPos = null;
          changed = true;
        }
      }
    }

    if (
      !tr.docChanged &&
      activeSuppressPos !== null &&
      !tr.newSelection.eq(tr.startState.selection)
    ) {
      const singleCollapsed =
        tr.newSelection.ranges.length === 1 && tr.newSelection.main.empty;
      const head = tr.newSelection.main.head;
      const current = issues.find((issue) =>
        isIssueSuppressed(issue, activeSuppressPos),
      );
      if (
        singleCollapsed &&
        ((current !== undefined && isIssueSuppressed(current, head)) ||
          (current === undefined &&
            stayWithinUntrackedWord(tr.newDoc, activeSuppressPos, head)))
      ) {
        activeSuppressPos = head;
      } else {
        activeSuppressPos = null;
        changed = true;
      }
    }

    if (!changed) {
      return activeSuppressPos === value.activeSuppressPos
        ? value
        : { ...value, activeSuppressPos };
    }
    return {
      issues,
      activeSuppressPos,
      decorations: buildSpellDecorations(
        issues,
        activeSuppressPos,
        tr.newDoc.length,
      ),
    };
  },
});

const syntaxMarkCache = new Map<SyntaxClass, Decoration>();

function syntaxMark(cls: SyntaxClass): Decoration {
  let mark = syntaxMarkCache.get(cls);
  if (!mark) {
    mark = Decoration.mark({ class: cls });
    syntaxMarkCache.set(cls, mark);
  }
  return mark;
}

function buildSyntaxDecorations(source: string): DecorationSet {
  const tokens = tokenizeTypst(source);
  if (tokens.length === 0) return Decoration.none;
  const builder = new RangeSetBuilder<Decoration>();
  for (const token of tokens) {
    builder.add(token.from, token.to, syntaxMark(token.cls));
  }
  return builder.finish();
}

const syntaxField = StateField.define<DecorationSet>({
  create(state) {
    if (state.field(pageField, false)?.rendered) return Decoration.none;
    return buildSyntaxDecorations(state.doc.toString());
  },
  update(value, tr) {
    const prevRendered =
      tr.startState.field(pageField, false)?.rendered ?? false;
    const nextRendered = tr.state.field(pageField, false)?.rendered ?? false;
    if (nextRendered) return Decoration.none;
    if (!tr.docChanged && prevRendered === nextRendered) return value;
    return buildSyntaxDecorations(tr.newDoc.toString());
  },
});

function runMathEnter(view: EditorView): boolean {
  if (!view.state.facet(prefsFacet).autopair) return false;
  if (view.state.selection.ranges.length !== 1) return false;
  const { from, to } = view.state.selection.main;
  const page = view.state.field(pageField, false);
  const edit = mathEnterEdit(
    view.state.doc.toString(),
    from,
    to,
    page?.spans ?? [],
  );
  if (!edit) return false;
  view.dispatch({
    changes: { from: edit.from, to: edit.to, insert: edit.insert },
    selection: { anchor: edit.selection },
    userEvent: "input.type",
  });
  return true;
}

function runMathSpaceBackspace(view: EditorView): boolean {
  if (!view.state.facet(prefsFacet).autopair) return false;
  if (view.state.selection.ranges.length !== 1) return false;
  const { from, to } = view.state.selection.main;
  const page = view.state.field(pageField, false);
  const edit = mathSpaceBackspaceEdit(
    view.state.doc.toString(),
    from,
    to,
    page?.spans ?? [],
  );
  if (!edit) return false;
  view.dispatch({
    changes: { from: edit.from, to: edit.to, insert: edit.insert },
    selection: { anchor: edit.selection },
    userEvent: "delete.backward",
  });
  return true;
}

function mathSelection(
  tr: Transaction,
): TransactionSpec | readonly TransactionSpec[] {
  const page = tr.startState.field(pageField, false);
  if (!page?.rendered || tr.docChanged || tr.newSelection.ranges.length !== 1) {
    return tr;
  }
  if (tr.startState.selection.ranges.length !== 1) return tr;
  const next = tr.newSelection.main;
  const target = mathArrowTarget(
    tr.startState.doc.toString(),
    page.spans,
    page.diagnostics,
    tr.startState.selection.main.head,
    next.head,
  );
  if (target === null || target === next.head) return tr;
  const caret = next.anchor === next.head;
  return {
    changes: tr.changes,
    effects: tr.effects,
    selection: caret
      ? { anchor: target }
      : { anchor: next.anchor, head: target },
    scrollIntoView: tr.scrollIntoView,
    userEvent: tr.annotation(Transaction.userEvent),
    filter: false,
  };
}

function onMathMouseDown(event: MouseEvent, view: EditorView): boolean {
  const node = event.target;
  if (!(node instanceof Node)) return false;
  const element = node instanceof Element ? node : node.parentElement;
  const chip = element?.closest<HTMLElement>("[data-source]");
  if (!chip || !view.dom.contains(chip)) return false;
  const parsed = Number(chip.dataset.source);
  if (!Number.isInteger(parsed)) return false;
  event.preventDefault();
  const pos = Math.max(0, Math.min(parsed, view.state.doc.length));
  view.dispatch({ selection: { anchor: pos } });
  view.focus();
  return true;
}

export type StructureResult = {
  consume: boolean;
  edit: StructureEdit | null;
};

/** Enter, Backspace, and Tab against the spans stored on this state. */
export function structureResult(
  state: EditorState,
  key: "Enter" | "Backspace" | "Tab",
  shift: boolean,
  composing: boolean,
): StructureResult {
  if (composing) return { consume: false, edit: null };
  const page = state.field(pageField, false);
  if (!page) return { consume: key === "Tab", edit: null };
  if (state.selection.ranges.length !== 1) {
    return { consume: key === "Tab", edit: null };
  }
  const range = state.selection.main;
  const edit = structureKey(
    state.doc.toString(),
    range.from,
    range.to,
    page.spans,
    key,
    shift,
    false,
    state.facet(prefsFacet).listContinue,
    page.rendered,
  );
  if (key === "Tab") return { consume: true, edit };
  return { consume: edit !== null, edit };
}

function runFormat(action: FormatAction) {
  return (view: EditorView): boolean => {
    const range = view.state.selection.main;
    const edit = formatEdit(
      view.state.doc.toString(),
      range.from,
      range.to,
      action,
    );
    const nextLength =
      view.state.doc.length - (edit.to - edit.from) + edit.insert.length;
    const limit = (position: number) =>
      Math.max(0, Math.min(position, nextLength));
    view.dispatch({
      changes: { from: edit.from, to: edit.to, insert: edit.insert },
      selection: { anchor: limit(edit.anchor), head: limit(edit.head) },
      scrollIntoView: true,
    });
    return true;
  };
}

function runStructure(key: "Enter" | "Backspace" | "Tab", shift: boolean) {
  return (view: EditorView): boolean => {
    const result = structureResult(view.state, key, shift, view.composing);
    if (!result.consume || !result.edit) return result.consume;
    const edit = result.edit;
    view.dispatch({
      changes: { from: edit.from, to: edit.to, insert: edit.insert },
      selection: { anchor: edit.selection },
    });
    return true;
  };
}

type LiveEditor = EditorShared;

function liveFrom(options?: EditorOptions): LiveEditor {
  if (options?.shared) {
    if (options.notePath !== undefined)
      options.shared.notePath = options.notePath;
    if (options.pageColor !== undefined) {
      options.shared.pageColor = options.pageColor;
    }
    if (options.services) options.shared.services = options.services;
    if (options.onNotice) options.shared.onNotice = options.onNotice;
    return options.shared;
  }
  return {
    notePath: options?.notePath ?? "",
    pageColor: options?.pageColor ?? "white",
    services: options?.services,
    onNotice: options?.onNotice,
  };
}

function fileFromTransfer(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const file of Array.from(data.files)) {
    if (extensionForMime(file.type) || extensionForName(file.name)) return file;
  }
  for (const item of Array.from(data.items)) {
    if (item.kind !== "file" || !extensionForMime(item.type)) continue;
    const file = item.getAsFile();
    if (file) return file;
  }
  return null;
}

async function insertImageFile(
  view: EditorView,
  file: File,
  from: number,
  to: number,
  live: LiveEditor,
): Promise<void> {
  const services = live.services;
  if (!services) return;
  try {
    const name = imageFileName(file.type, file.name);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const saved = await services.saveImage(live.notePath, name, bytes);
    if ("error" in saved) {
      live.onNotice?.(saved.error);
      return;
    }
    if (!view.dom.isConnected) return;
    const relative = noteRelativeImagePath(live.notePath, saved.path);
    const edit = imageInsertion(
      view.state.doc.toString(),
      from,
      to,
      imageMarkup(relative),
    );
    view.dispatch({
      changes: { from, to, insert: edit.text },
      selection: { anchor: edit.cursor },
    });
  } catch (error) {
    live.onNotice?.(error instanceof Error ? error.message : String(error));
  }
}

function editorExtensions(
  options?: EditorOptions,
  live: LiveEditor = liveFrom(options),
): Extension[] {
  const rendered = options?.rendered ?? true;
  const fonts = options?.fonts ?? DEFAULT_EDITOR_FONTS;
  const prefs = options?.prefs ?? EDITOR_PREF_DEFAULTS;
  return [
    pageConfig.of({
      rendered,
      fonts,
      notePath: options?.notePath ?? live.notePath,
    }),
    basicSetup,
    EditorView.contentAttributes.of({ spellcheck: "false" }),
    prefsCompartment.of(prefsExtensions(prefs)),
    suggestCompartment.of(suggestExtensions(live, prefs.autocomplete)),
    pageField,
    spellField,
    syntaxField,
    EditorView.decorations.compute([syntaxField], (state) =>
      state.field(syntaxField),
    ),
    EditorView.decorations.compute(
      [pageField],
      (state) => state.field(pageField).inline,
    ),
    EditorView.decorations.compute(
      [pageField],
      (state) => state.field(pageField).points,
    ),
    EditorView.decorations.compute(
      [pageField],
      (state) => state.field(pageField).lines,
    ),
    EditorView.decorations.compute(
      [spellField],
      (state) => state.field(spellField).decorations,
    ),
    EditorView.editorAttributes.compute([pageField], (state) => {
      const page = state.field(pageField);
      return {
        class: page.rendered ? "cm-rendered" : "",
        style: `--editor-source-font: ${fontFamilyStack("source", page.fonts.source)}; --editor-render-font: ${fontFamilyStack("render", page.fonts.render)}`,
      };
    }),
    EditorState.transactionFilter.of(mathSelection),
    Prec.highest(
      keymap.of([
        { key: "ArrowDown", run: moveCompletionSelection(true) },
        { key: "ArrowUp", run: moveCompletionSelection(false) },
        { key: "PageDown", run: moveCompletionSelection(true, "page") },
        { key: "PageUp", run: moveCompletionSelection(false, "page") },
        {
          key: "Escape",
          run: (view) => closeCompletion(view) || clearSnippet(view),
        },
        {
          key: "Enter",
          run: (view) =>
            (completionStatus(view.state) === "active" &&
              acceptCompletion(view)) ||
            runMathEnter(view) ||
            runStructure("Enter", false)(view),
        },
        {
          key: "Backspace",
          run: (view) =>
            runMathSpaceBackspace(view) ||
            runStructure("Backspace", false)(view),
        },
        {
          key: "Tab",
          run: (view) =>
            (completionStatus(view.state) === "active" &&
              acceptCompletion(view)) ||
            nextSnippetField(view) ||
            runStructure("Tab", false)(view),
        },
        {
          key: "Shift-Tab",
          run: (view) =>
            prevSnippetField(view) || runStructure("Tab", true)(view),
        },
      ]),
    ),
    keysCompartment.of(keysExtension(options?.keys ?? DEFAULT_BINDINGS, live)),
    EditorView.inputHandler.of((view, from, to, text) => {
      if ((text !== "$" && text !== " ") || view.composing) return false;
      if (!view.state.facet(prefsFacet).autopair) return false;
      if (view.state.selection.ranges.length !== 1) return false;
      const page = view.state.field(pageField, false);
      const source = view.state.doc.toString();
      const spans = page?.spans ?? [];
      const edit =
        text === "$"
          ? dollarEdit(source, from, to, spans)
          : mathSpaceEdit(source, from, to, spans);
      if (!edit) return false;
      view.dispatch({
        changes: { from: edit.from, to: edit.to, insert: edit.insert },
        selection: { anchor: edit.selection },
        userEvent: "input.type",
      });
      return true;
    }),
    EditorView.domEventHandlers({
      blur(_event, view) {
        cancelPendingSpellFix(view);
        const spell = view.state.field(spellField, false);
        if (spell && spell.activeSuppressPos !== null) {
          view.dispatch({ effects: clearSpellSuppressEffect.of(undefined) });
        }
        return false;
      },
      contextmenu(event, view) {
        if (!view.state.facet(prefsFacet).spellcheck) return false;
        const target = event.target;
        const el =
          target instanceof Element
            ? target
            : target instanceof Node
              ? target.parentElement
              : null;
        const spellSpan = el?.closest(".cm-spell-err");
        if (!spellSpan || !view.contentDOM.contains(spellSpan)) return false;
        const spell = view.state.field(spellField, false);
        if (!spell || spell.issues.length === 0) return false;
        let pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (pos === null) {
          try {
            pos = view.posAtDOM(spellSpan);
          } catch {
            pos = null;
          }
        }
        let issue =
          pos !== null ? findSpellIssueAtPos(spell.issues, pos) : null;
        if (!issue) {
          try {
            const domPos = view.posAtDOM(spellSpan);
            issue = findSpellIssueAtPos(spell.issues, domPos);
          } catch {
            issue = null;
          }
        }
        if (!issue) return false;
        cancelPendingSpellFix(view);
        event.preventDefault();
        closeCompletion(view);
        live.onSelection?.(null);
        live.onSpellMenu?.({
          issue,
          at: { x: event.clientX, y: event.clientY },
        });
        return true;
      },
      mousedown(event, view) {
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          live.services
        ) {
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos !== null) {
            const page = view.state.field(pageField, false);
            const url = page
              ? linkAt(view.state.doc.toString(), page.spans, pos)
              : null;
            if (url) {
              event.preventDefault();
              void live.services.openLink(url).catch((error: unknown) => {
                const message =
                  error instanceof Error ? error.message : String(error);
                live.onNotice?.(message);
              });
              return true;
            }
          }
        }
        return onMathMouseDown(event, view);
      },
      paste(event, view) {
        const file = fileFromTransfer(event.clipboardData);
        if (!file || !live.services) return false;
        event.preventDefault();
        const range = view.state.selection.main;
        void insertImageFile(view, file, range.from, range.to, live);
        return true;
      },
      dragover(event) {
        if (!live.services?.saveImage || !event.dataTransfer) return false;
        if (!Array.from(event.dataTransfer.types).includes("Files"))
          return false;
        event.preventDefault();
        return true;
      },
      drop(event, view) {
        const file = fileFromTransfer(event.dataTransfer);
        if (!file || !live.services) return false;
        event.preventDefault();
        const coords = view.posAtCoords({
          x: event.clientX,
          y: event.clientY,
        });
        const pos = coords ?? view.state.selection.main.from;
        void insertImageFile(view, file, pos, pos, live);
        return true;
      },
    }),
    EditorView.theme({
      "&": { height: "100%" },
      "&.cm-focused": { outline: "none" },
    }),
  ];
}

export function createEditorState(
  doc: string,
  options?: EditorOptions,
): EditorState {
  return EditorState.create({
    doc,
    extensions: editorExtensions(options),
  });
}

export function editorSnapshot(state: EditorState): {
  rendered: boolean;
  inline: number;
  diagnostics: number;
  head: number;
} {
  const page = state.field(pageField);
  return {
    rendered: page.rendered,
    inline: page.inline.size,
    diagnostics: page.diagnostics.length,
    head: state.selection.main.head,
  };
}

export function spellSnapshot(state: EditorState): {
  issues: SpellRange[];
  activeSuppressPos: number | null;
  decorations: number;
} {
  const spell = state.field(spellField);
  return {
    issues: spell.issues,
    activeSuppressPos: spell.activeSuppressPos,
    decorations: spell.decorations.size,
  };
}

export function applyEditorDiagnostics(
  state: EditorState,
  diagnostics: RawDiagnostic[],
  sentSource: string,
  notePath: string,
  accept: boolean,
): EditorState {
  const applied = editorDiagnostics(
    diagnostics,
    sentSource,
    state.doc.toString(),
    notePath,
    accept,
  );
  return state.update({ effects: setDiagnosticsEffect.of(applied) }).state;
}

export function createEditor(
  parent: HTMLElement,
  initial: string,
  onChange: (text: string) => void,
  options?: EditorOptions,
): EditorHandle {
  const live = liveFrom(options);
  let notifying = true;
  let applyingPaint = false;
  let suppressSelection = false;
  let pointerDragging = false;
  let selectionRaf = 0;
  const blobUrls = new Map<string, string>();

  const batcher = new MathBatcher(
    (path, preamble, formulas) => {
      if (!live.services) {
        return Promise.resolve(
          formulas.map((formula) => ({
            id: formula.id,
            svg: "",
            width_px: 0,
            height_px: 0,
            baseline_px: 0,
            error: "",
          })),
        );
      }
      return live.services.renderMath(path, preamble, formulas);
    },
    () => publishMath(),
  );

  function measureImage(
    url: string,
  ): Promise<{ width: number; height: number }> {
    return new Promise((resolve) => {
      const image = new Image();
      image.onload = () =>
        resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => resolve({ width: 0, height: 0 });
      image.src = url;
    });
  }

  const imageLoader = new ImageLoader(
    (path, imagePath) => {
      if (!live.services) return Promise.resolve({ error: "" });
      return live.services.loadImage(path, imagePath);
    },
    async (loaded) => {
      const copy = new Uint8Array(loaded.bytes.byteLength);
      copy.set(loaded.bytes);
      const blob = new Blob([copy.buffer], {
        type: loaded.mime || "application/octet-stream",
      });
      const url = URL.createObjectURL(blob);
      const size = await measureImage(url);
      return { url, width: size.width, height: size.height, error: "" };
    },
    () => publishImages(),
  );

  function paintsFrom(snap: MathSnapshot): Map<string, FormulaPaint> {
    const paints = new Map<string, FormulaPaint>();
    for (const [key, paint] of snap.paints) {
      let url = "";
      if (paint.svg) {
        url = blobUrls.get(key) ?? "";
        if (!url) {
          url = URL.createObjectURL(
            new Blob([paint.svg], { type: "image/svg+xml" }),
          );
          blobUrls.set(key, url);
        }
      }
      paints.set(key, { ...paint, url });
    }
    return paints;
  }

  function publishMath() {
    if (applyingPaint) return;
    const snap = batcher.snapshot();
    applyingPaint = true;
    try {
      view.dispatch({
        effects: setMathEffect.of({ ...snap, paints: paintsFrom(snap) }),
      });
    } finally {
      applyingPaint = false;
    }
  }

  function publishImages() {
    if (applyingPaint) return;
    applyingPaint = true;
    try {
      view.dispatch({ effects: setImagesEffect.of(imageLoader.snapshot()) });
    } finally {
      applyingPaint = false;
    }
  }

  function collectMath(state: EditorState) {
    if (!live.services || applyingPaint) return;
    const page = state.field(pageField, false);
    if (!page?.rendered) return;
    const source = state.doc.toString();
    const selection = selectionRanges(state.selection);
    const preamble = extractMathPreamble(source);
    const color = PAGE_TEXT[live.pageColor];
    const jobs: FormulaJob[] = [];
    const seen = new Set<string>();
    for (const span of page.spans) {
      if (span.kind === "image" && span.closed && span.marker) {
        const touched = selection.some(
          (range) => range.from < span.to && range.to > span.from,
        );
        if (!touched) imageLoader.want(live.notePath, span.marker);
        continue;
      }
      if (span.kind !== "math" || !span.closed) continue;
      const inner = source.slice(
        span.from + 1,
        Math.max(span.from + 1, span.to - 1),
      );
      if (!inner) continue;
      const caretInside = selection.some(
        (range) =>
          range.from === range.to &&
          range.from > span.from &&
          range.from < span.to,
      );
      const touched = selection.some(
        (range) => range.from < span.to && range.to > span.from,
      );
      if (touched && !caretInside) continue;
      const job: FormulaJob = {
        source: inner,
        block: span.block,
        color,
        sizePt: MATH_SIZE_PT,
      };
      const key = `${job.block}\0${job.source}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (caretInside) jobs.unshift(job);
      else jobs.push(job);
    }
    batcher.schedule(jobs, preamble, color, MATH_SIZE_PT, live.notePath);
  }

  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: initial,
      extensions: editorExtensions(options, live),
    }),
    dispatchTransactions(transactions, editorView) {
      editorView.update(transactions);
      const docChanged = transactions.some(
        (transaction) => transaction.docChanged,
      );
      if (
        docChanged ||
        transactions.some(
          (transaction) =>
            transaction.selection !== undefined ||
            transaction.effects.some((effect) =>
              effect.is(clearSpellIssuesEffect),
            ),
        )
      ) {
        cancelPendingSpellFix(editorView);
      }
      if (notifying && docChanged) {
        onChange(editorView.state.doc.toString());
      }
      if (
        live.onCaret &&
        transactions.some(
          (transaction) => transaction.docChanged || transaction.selection,
        )
      ) {
        live.onCaret(caretOf(editorView.state));
      }
      if (live.onSelection) {
        if (
          suppressSelection ||
          docChanged ||
          suggestSuppressesSelection(editorView.state)
        ) {
          cancelAnimationFrame(selectionRaf);
          selectionRaf = 0;
          live.onSelection(null);
        } else if (
          transactions.some(
            (transaction) =>
              transaction.selection !== undefined ||
              transaction.effects.some((effect) =>
                effect.is(setRenderedEffect),
              ),
          )
        ) {
          const page = editorView.state.field(pageField, false);
          if (!page?.rendered || editorView.state.selection.main.empty) {
            cancelAnimationFrame(selectionRaf);
            selectionRaf = 0;
            live.onSelection(null);
          } else if (!pointerDragging) {
            scheduleSelectionEmit();
          }
        }
      }
      if (!applyingPaint) collectMath(editorView.state);
    },
  });
  collectMath(view.state);

  function selectionRectOf(from: number, to: number): SelectionBox | null {
    const domSelection = window.getSelection();
    if (
      domSelection &&
      domSelection.rangeCount > 0 &&
      !domSelection.isCollapsed
    ) {
      const range = domSelection.getRangeAt(0);
      if (
        view.contentDOM.contains(range.startContainer) &&
        view.contentDOM.contains(range.endContainer)
      ) {
        const box = range.getBoundingClientRect();
        if (box.width > 0 || box.height > 0) {
          return {
            top: box.top,
            bottom: box.bottom,
            left: box.left,
            right: box.right,
          };
        }
      }
    }
    const start = view.coordsAtPos(from);
    const end = view.coordsAtPos(to);
    if (start && end) {
      return {
        top: Math.min(start.top, end.top),
        bottom: Math.max(start.bottom, end.bottom),
        left: Math.min(start.left, end.left),
        right: Math.max(start.right, end.right),
      };
    }
    const single = start ?? end;
    if (single) {
      return {
        top: single.top,
        bottom: single.bottom,
        left: single.left,
        right: single.right,
      };
    }
    return null;
  }

  function emitSelectionNow() {
    if (!live.onSelection) return;
    const page = view.state.field(pageField, false);
    if (
      !page?.rendered ||
      !view.hasFocus ||
      suggestSuppressesSelection(view.state)
    ) {
      live.onSelection(null);
      return;
    }
    const range = view.state.selection.main;
    if (range.empty) {
      live.onSelection(null);
      return;
    }
    const rect = selectionRectOf(range.from, range.to);
    if (!rect) {
      live.onSelection(null);
      return;
    }
    live.onSelection({
      anchor: range.anchor,
      head: range.head,
      from: range.from,
      to: range.to,
      rect,
    });
  }

  function scheduleSelectionEmit() {
    cancelAnimationFrame(selectionRaf);
    selectionRaf = requestAnimationFrame(() => {
      selectionRaf = 0;
      if (!view.dom.isConnected || pointerDragging) return;
      emitSelectionNow();
    });
  }

  function clearSelectionNotice() {
    cancelAnimationFrame(selectionRaf);
    selectionRaf = 0;
    live.onSelection?.(null);
  }

  function onPointerUp() {
    pointerDragging = false;
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    if (!view.dom.isConnected || !live.onSelection) return;
    const page = view.state.field(pageField, false);
    if (!page?.rendered || view.state.selection.main.empty) return;
    scheduleSelectionEmit();
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const target = event.target;
    if (target instanceof Element && target.closest(".cm-tbl-wrap")) {
      clearSelectionNotice();
      return;
    }
    pointerDragging = true;
    clearSelectionNotice();
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  }

  function onContentBlur(event: FocusEvent) {
    if (!view.dom.isConnected) return;
    const next = event.relatedTarget;
    if (next instanceof Element && next.closest(".float-tb")) return;
    clearSelectionNotice();
  }

  function onScroll() {
    live.onSpellScroll?.();
  }

  view.dom.addEventListener("pointerdown", onPointerDown);
  view.contentDOM.addEventListener("blur", onContentBlur);
  view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });

  function clamp(position: number): number {
    return Math.max(0, Math.min(position, view.state.doc.length));
  }

  function withoutNotice(run: () => void) {
    notifying = false;
    try {
      run();
    } finally {
      notifying = true;
    }
  }

  function withoutSelectionEmit(run: () => void) {
    suppressSelection = true;
    try {
      run();
    } finally {
      suppressSelection = false;
    }
    clearSelectionNotice();
  }

  return {
    getText: () => view.state.doc.toString(),
    getPlace: () => {
      const range = view.state.selection.main;
      return {
        anchor: range.anchor,
        head: range.head,
        scrollTop: view.scrollDOM.scrollTop,
        scrollLeft: view.scrollDOM.scrollLeft,
      };
    },
    setText: (text) => {
      withoutSelectionEmit(() => {
        withoutNotice(() => {
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: text },
            selection: { anchor: 0 },
            effects: clearSpellIssuesEffect.of(undefined),
          });
        });
      });
    },
    restorePlace: (place) => {
      const anchor = clamp(place.anchor);
      const head = clamp(place.head);
      withoutSelectionEmit(() => {
        view.dispatch({ selection: { anchor, head } });
      });
      view.requestMeasure();
      const applyScroll = () => {
        view.scrollDOM.scrollTop = place.scrollTop;
        view.scrollDOM.scrollLeft = place.scrollLeft;
      };
      applyScroll();
      requestAnimationFrame(applyScroll);
    },
    setSelection: (position, head) => {
      const anchor = clamp(position);
      const headPos = clamp(head ?? position);
      withoutSelectionEmit(() => {
        view.dispatch({
          selection: { anchor, head: headPos },
          effects: EditorView.scrollIntoView(headPos, { y: "nearest" }),
        });
      });
    },
    focus: () => view.focus(),
    focusAtEnd: () => {
      const end = view.state.doc.length;
      view.dispatch({ selection: { anchor: end } });
      view.focus();
    },
    requestMeasure: () => view.requestMeasure(),
    destroy: () => {
      cancelPendingSpellFix(view);
      cancelAnimationFrame(selectionRaf);
      selectionRaf = 0;
      view.dom.removeEventListener("pointerdown", onPointerDown);
      view.contentDOM.removeEventListener("blur", onContentBlur);
      view.scrollDOM.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      for (const url of blobUrls.values()) URL.revokeObjectURL(url);
      blobUrls.clear();
      for (const record of imageLoader.snapshot().values()) {
        if (record.url) URL.revokeObjectURL(record.url);
      }
      imageLoader.clear();
      view.destroy();
    },
    getState: () => view.state,
    setState: (state) => {
      cancelPendingSpellFix(view);
      closeCompletion(view);
      const snap = batcher.snapshot();
      const next = state.field(pageField, false)
        ? state.update({
            effects: [
              setMathEffect.of({ ...snap, paints: paintsFrom(snap) }),
              setImagesEffect.of(imageLoader.snapshot()),
              setNotePathEffect.of(live.notePath),
              refreshTableLocaleEffect.of(currentTableCopy()),
            ],
          }).state
        : state;
      withoutSelectionEmit(() => {
        withoutNotice(() => {
          view.setState(next);
        });
      });
      live.onCaret?.(caretOf(view.state));
      collectMath(view.state);
    },
    setRendered: (rendered) => {
      view.dispatch({ effects: setRenderedEffect.of(rendered) });
    },
    setFonts: (fonts) => {
      view.dispatch({ effects: setFontsEffect.of(fonts) });
    },
    setPrefs: (prefs) => {
      if (!prefs.autocomplete) closeCompletion(view);
      const effects: StateEffect<unknown>[] = [
        prefsCompartment.reconfigure(prefsExtensions(prefs)),
        suggestCompartment.reconfigure(
          suggestExtensions(live, prefs.autocomplete),
        ),
      ];
      if (!prefs.spellcheck) {
        effects.push(clearSpellIssuesEffect.of(undefined));
      }
      view.dispatch({ effects });
    },
    setKeys: (bindings) => {
      view.dispatch({
        effects: keysCompartment.reconfigure(keysExtension(bindings, live)),
      });
    },
    setDiagnostics: (diagnostics, sentSource, notePath, accept) => {
      const applied = editorDiagnostics(
        diagnostics,
        sentSource,
        view.state.doc.toString(),
        notePath,
        accept,
      );
      view.dispatch({ effects: setDiagnosticsEffect.of(applied) });
    },
    setSpellIssues: (issues, sentSource) => {
      if (!view.state.facet(prefsFacet).spellcheck) return;
      if (sentSource !== view.state.doc.toString()) return;
      view.dispatch({ effects: setSpellIssuesEffect.of(issues) });
    },
    clearSpellIssues: () => {
      view.dispatch({ effects: clearSpellIssuesEffect.of(undefined) });
    },
    removeSpellWord: (word) => {
      view.dispatch({ effects: removeSpellWordEffect.of(word) });
    },
    replaceSpellWord: (from, to, replacement, expectedWord) => {
      const docLength = view.state.doc.length;
      if (from < 0 || from >= to || to > docLength) return false;
      if (
        expectedWord !== undefined &&
        view.state.sliceDoc(from, to) !== expectedWord
      ) {
        return false;
      }
      const endPos = from + replacement.length;
      view.dispatch({
        changes: { from, to, insert: replacement },
        selection: { anchor: endPos },
        scrollIntoView: true,
        annotations: [
          isolateHistory.of("full"),
          Transaction.userEvent.of("input.spell"),
        ],
      });
      view.focus();
      return true;
    },
    openSpellFixAtCaret: () => openSpellFixAtCaretInView(view, live),
    wrapSelection: (before, after) => {
      view.dispatch(
        view.state.changeByRange((range) => {
          const selected = view.state.sliceDoc(range.from, range.to);
          return {
            changes: {
              from: range.from,
              to: range.to,
              insert: before + selected + after,
            },
            range: EditorSelection.range(
              range.from + before.length,
              range.to + before.length,
            ),
          };
        }),
      );
    },
    toggleLinePrefix: (prefix) => {
      if (!prefix) return;
      const doc = view.state.doc;
      const numbers = new Set<number>();
      for (const range of view.state.selection.ranges) {
        const start = doc.lineAt(range.from).number;
        const endLine = doc.lineAt(range.to);
        const end =
          range.to === endLine.from && range.to > range.from
            ? endLine.number - 1
            : endLine.number;
        for (let number = start; number <= Math.max(start, end); number += 1) {
          numbers.add(number);
        }
      }
      const lines = [...numbers].sort((a, b) => a - b);
      const remove = lines.every((number) =>
        doc.line(number).text.startsWith(prefix),
      );
      view.dispatch({
        changes: lines.map((number) => {
          const line = doc.line(number);
          if (remove) {
            return {
              from: line.from,
              to: line.from + prefix.length,
              insert: "",
            };
          }
          return { from: line.from, to: line.from, insert: prefix };
        }),
      });
    },
    insertText: (text) => {
      view.dispatch(
        view.state.changeByRange((range) => ({
          changes: { from: range.from, to: range.to, insert: text },
          range: EditorSelection.cursor(range.from + text.length),
        })),
      );
    },
    insertTable: (rows, cols) => {
      const range = view.state.selection.main;
      const text = tableSkeleton(rows, cols);
      view.dispatch({
        changes: { from: range.from, to: range.to, insert: text },
        selection: { anchor: range.from + text.length },
      });
    },
    insertTableMarkup: (markup, caretOffset) => {
      const range = view.state.selection.main;
      const doc = view.state.doc.toString();
      const offset =
        caretOffset !== undefined
          ? Math.max(0, Math.min(caretOffset, markup.length))
          : markup.length;
      const edit = blockInsert(doc, range.from, markup, offset, offset);
      view.dispatch({
        changes: { from: edit.from, to: edit.to, insert: edit.insert },
        selection: { anchor: edit.anchor, head: edit.head },
        scrollIntoView: true,
        annotations: [
          isolateHistory.of("full"),
          Transaction.userEvent.of("input.table"),
        ],
      });
      view.focus();
    },
    insertCodeBlock: (lang) => {
      const range = view.state.selection.main;
      const selected = view.state.sliceDoc(range.from, range.to);
      const skeleton = codeBlockSkeleton(lang, selected);
      view.dispatch({
        changes: { from: range.from, to: range.to, insert: skeleton.text },
        selection: { anchor: range.from + skeleton.cursor },
      });
    },
    insertMath: (block) => {
      const range = view.state.selection.main;
      const selected = view.state.sliceDoc(range.from, range.to);
      const skeleton = mathSkeleton(block, selected);
      view.dispatch({
        changes: { from: range.from, to: range.to, insert: skeleton.text },
        selection: { anchor: range.from + skeleton.cursor },
      });
    },
    insertSymbol: (symbol) => {
      const range = view.state.selection.main;
      const page = view.state.field(pageField, false);
      const edit = symbolInsertion(
        view.state.doc.toString(),
        range.from,
        range.to,
        page?.spans ?? [],
        symbol,
      );
      view.dispatch({
        changes: { from: edit.from, to: edit.to, insert: edit.insert },
        selection: { anchor: edit.caret },
        userEvent: "input.symbol",
        // Its own undo step, never joined with typing just before or after.
        annotations: isolateHistory.of("full"),
        scrollIntoView: true,
      });
      view.focus();
    },
    insertImageFromDialog: () => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/png,image/jpeg,image/gif,image/webp";
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return;
        const range = view.state.selection.main;
        void insertImageFile(view, file, range.from, range.to, live);
      };
      input.click();
    },
    insertImageMarkup: (markup) => {
      const range = view.state.selection.main;
      const doc = view.state.doc.toString();
      const edit = imageInsertion(doc, range.from, range.to, markup);
      view.dispatch({
        changes: { from: range.from, to: range.to, insert: edit.text },
        selection: { anchor: edit.cursor },
        scrollIntoView: true,
        annotations: [
          isolateHistory.of("full"),
          Transaction.userEvent.of("input.image"),
        ],
      });
      view.focus();
    },
    insertLink: () => {
      const range = view.state.selection.main;
      const selected = view.state.sliceDoc(range.from, range.to);
      const skeleton = linkSkeleton(selected);
      view.dispatch({
        changes: { from: range.from, to: range.to, insert: skeleton.text },
        selection: {
          anchor: range.from + skeleton.selectFrom,
          head: range.from + skeleton.selectTo,
        },
      });
    },
    getLinkContext: () => {
      const range = view.state.selection.main;
      const page = view.state.field(pageField, false);
      return detectLinkContext(
        view.state.doc.toString(),
        range.from,
        range.to,
        page?.spans ?? [],
      );
    },
    applyLinkEdit: (from, to, markup) => {
      const length = view.state.doc.length;
      const lo = Math.max(0, Math.min(from, to, length));
      const hi = Math.max(0, Math.min(Math.max(from, to), length));
      const caret = lo + markup.length;
      view.dispatch({
        changes: { from: lo, to: hi, insert: markup },
        selection: { anchor: caret },
        scrollIntoView: true,
        annotations: [
          isolateHistory.of("full"),
          Transaction.userEvent.of("input.link"),
        ],
      });
      view.focus();
    },
    setNotePath: (path) => {
      live.notePath = path;
      if (!view.state.field(pageField, false)) return;
      view.dispatch({ effects: setNotePathEffect.of(path) });
      collectMath(view.state);
    },
    setPageColor: (pageColor) => {
      live.pageColor = pageColor;
      collectMath(view.state);
    },
    triggerSuggest: () => {
      startCompletion(view);
    },
    closeSuggest: () => {
      closeCompletion(view);
    },
    refreshSuggestLocale: () => {
      const autocomplete = view.state.facet(prefsFacet).autocomplete;
      view.dispatch({
        effects: suggestCompartment.reconfigure(
          suggestExtensions(live, autocomplete),
        ),
      });
    },
    flushActiveWidget: () => {
      flushActiveTableWidgets(view);
    },
    refreshTableLocale: () => {
      if (!view.state.field(pageField, false)) return;
      view.dispatch({
        effects: refreshTableLocaleEffect.of(currentTableCopy()),
      });
    },
    undo: () => {
      flushActiveTableWidgets(view);
      undoCommand(view);
    },
    redo: () => {
      flushActiveTableWidgets(view);
      redoCommand(view);
    },
    replaceRange: (from, to, insert, anchor, head) => {
      const length = view.state.doc.length;
      const start = Math.max(0, Math.min(from, length));
      const end = Math.max(0, Math.min(to, length));
      const lo = Math.min(start, end);
      const hi = Math.max(start, end);
      const nextLength = length - (hi - lo) + insert.length;
      const limit = (position: number) =>
        Math.max(0, Math.min(position, nextLength));
      view.dispatch({
        changes: { from: lo, to: hi, insert },
        selection: { anchor: limit(anchor), head: limit(head) },
        scrollIntoView: true,
      });
    },
  };
}
