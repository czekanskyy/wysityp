<script lang="ts">
  import { tick, untrack } from "svelte";
  import { m } from "../../paraglide/messages.js";
  import Icon from "../ui/Icon.svelte";
  import IconButton from "../ui/IconButton.svelte";
  import Menu from "../ui/Menu.svelte";
  import Popover from "../ui/Popover.svelte";
  import SegmentedControl from "../ui/SegmentedControl.svelte";
  import type { IconId } from "../ui/icons";
  import type { MenuEntry, SegmentOptions } from "../ui/types";
  import type { NoteView } from "../noteSafety";
  import type { Session } from "../state/session.svelte";
  import {
    COLOR_SWATCHES,
    canInsertImage,
    runFormat,
    runImage,
    type FormatAction,
    type SwatchColor,
  } from "../toolbarActions";
  import {
    TOOLBAR_SECTIONS,
    hiddenSections,
    morePlan,
    moreShown,
    paragraphStyleOf,
    sectionTools,
    type SectionId,
    type ToolId,
  } from "../toolbarLayout";

  let { session }: { session: Session } = $props();

  /** One rule between sections: 1 px plus 6 px on each side (AC-22). */
  const RULE = 13;

  let tableOpen = $state(false);
  let tableRows = $state(2);
  let tableCols = $state(3);
  let tableWrap = $state<HTMLSpanElement | null>(null);
  let colorWrap = $state<HTMLSpanElement | null>(null);
  let moreWrap = $state<HTMLSpanElement | null>(null);
  let midEl = $state<HTMLDivElement | null>(null);
  let hidden = $state<SectionId[]>([]);
  let measuring = $state(false);
  const sectionEls = $state<Record<SectionId, HTMLElement | null>>({
    para: null,
    chars: null,
    lists: null,
    math: null,
    insert: null,
  });
  const tableCells = [0, 1, 2, 3, 4, 5];

  const mode = $derived(session.toolbarMode);

  const copy = $derived.by(() => {
    void session.locale;
    return {
      toolbar: m.toolbar_label(),
      soon: m.coming_soon(),
      more: m.tb_more(),
      rest: m.tb_rest(),
      full: m.tb_full(),
      paragraph: m.paragraph_style(),
      plain: m.tb_para_plain(),
      body: m.body_text(),
      heading1: m.heading_1(),
      heading2: m.heading_2(),
      heading3: m.heading_3(),
      blocksTitle: m.tb_blocks_title(),
      tablePicker: m.table_picker(),
      undo: m.undo(),
      redo: m.redo(),
      view: m.tb_view(),
      source: m.view_source(),
      split: m.view_split(),
      page: m.view_rendered(),
      colorText: m.color_text(),
      colorHighlight: m.color_highlight(),
      sections: {
        para: m.tb_sec_para(),
        chars: m.tb_sec_chars(),
        lists: m.tb_sec_lists(),
        math: m.tb_sec_math(),
        insert: m.tb_sec_insert(),
      } satisfies Record<SectionId, string>,
      tools: {
        para: m.paragraph_style(),
        bold: m.bold(),
        italic: m.italic(),
        underline: m.underline(),
        strike: m.strike(),
        super: m.fmt_super(),
        sub: m.fmt_sub(),
        code: m.inline_code(),
        highlight: m.fmt_highlight(),
        color: m.fmt_color(),
        clear: m.fmt_clear(),
        bullet: m.bullet_list(),
        numbered: m.numbered_list(),
        term: m.fmt_term(),
        quote: m.quote(),
        outdent: m.fmt_outdent(),
        indent: m.fmt_indent(),
        align: m.fmt_align(),
        "math-inline": m.inline_math(),
        "math-block": m.block_math(),
        blocks: m.blocks(),
        symbol: m.symbol(),
        table: m.insert_table(),
        image: m.insert_image(),
        shape: m.shape(),
        link: m.insert_link(),
        footnote: m.fmt_footnote(),
        pagebreak: m.fmt_pagebreak(),
        outline: m.fmt_outline(),
        "code-block": m.code_block(),
        date: m.fmt_date(),
      } satisfies Record<ToolId, string>,
      align: {
        left: m.fmt_align_left(),
        center: m.fmt_align_center(),
        right: m.fmt_align_right(),
        justify: m.fmt_align_justify(),
      },
      colors: {
        none: m.color_none(),
        red: m.color_red(),
        orange: m.color_orange(),
        green: m.color_green(),
        teal: m.color_teal(),
        blue: m.color_blue(),
        purple: m.color_purple(),
      } satisfies Record<SwatchColor | "none", string>,
    };
  });

  const TOOL_ICON: Record<ToolId, IconId> = {
    para: "pilcrow",
    bold: "bold",
    italic: "italic",
    underline: "underline",
    strike: "strike",
    super: "superscript",
    sub: "subscript",
    code: "code",
    highlight: "highlight",
    color: "textColor",
    clear: "eraser",
    bullet: "bulletList",
    numbered: "numberedList",
    term: "termList",
    quote: "quote",
    outdent: "outdent",
    indent: "indent",
    align: "align",
    "math-inline": "inlineMath",
    "math-block": "blockMath",
    blocks: "blocks",
    symbol: "symbol",
    table: "table",
    image: "image",
    shape: "shape",
    link: "link",
    footnote: "footnote",
    pagebreak: "pagebreak",
    outline: "bulletList",
    "code-block": "codeBlock",
    date: "clock",
  };

  /** Drawn and disabled until a later slice builds them (AC-28). */
  const SOON_TOOLS = ["blocks", "shape"] as const;
  type SoonTool = (typeof SOON_TOOLS)[number];
  const SOON: ReadonlySet<ToolId> = new Set<ToolId>(SOON_TOOLS);
  function isSoon(tool: ToolId): tool is SoonTool {
    return SOON.has(tool);
  }

  /** The prototype's swatch tints: the app's tag tokens (AC-27). */
  const SWATCH_TAG: Record<SwatchColor, string> = {
    red: "red",
    orange: "amber",
    green: "green",
    teal: "teal",
    blue: "blue",
    purple: "violet",
  };

  const imageReady = $derived(
    session.editor ? canInsertImage(session.editor) : false,
  );

  const viewOptions = $derived<SegmentOptions>([
    { value: "source", label: copy.source, icon: "code", iconOnly: true },
    { value: "split", label: copy.split, icon: "split", iconOnly: true },
    { value: "rendered", label: copy.page, icon: "eye", iconOnly: true },
  ]);

  const paraLabel = $derived.by(() => {
    const style = paragraphStyleOf(session.caret.lineText);
    if (style === "heading-1") return copy.heading1;
    if (style === "heading-2") return copy.heading2;
    if (style === "heading-3") return copy.heading3;
    if (style === "heading-more") return copy.paragraph;
    if (style === "bullet") return copy.tools.bullet;
    if (style === "numbered") return copy.tools.numbered;
    if (style === "term") return copy.tools.term;
    return copy.plain;
  });

  const visible = $derived(
    TOOLBAR_SECTIONS.filter((section) => !hidden.includes(section.id)),
  );
  const firstVisible = $derived(visible[0]?.id ?? null);
  const showMore = $derived(measuring || moreShown(mode, hidden));

  function shortcut(action: FormatAction): string[] {
    return session.shortcutFor(`format:${action}`);
  }

  function tip(label: string, keys: readonly string[]): string {
    return keys.length > 0 ? `${label} (${keys.join("+")})` : label;
  }

  function soonTip(label: string): string {
    return `${label} (${copy.soon})`;
  }

  function focusEditor() {
    session.editor?.focus();
  }

  function edit(action: FormatAction) {
    session.runEditorFormat(action);
  }

  function keepCaret(event: MouseEvent) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("button, a")) event.preventDefault();
  }

  function pickTable(rows: number, cols: number) {
    tableOpen = false;
    const editor = session.editor;
    if (!editor) return;
    runFormat(editor, "table", { rows, cols });
    editor.focus();
  }

  function insertImage() {
    const editor = session.editor;
    if (!editor || !canInsertImage(editor)) return;
    runImage(editor);
    editor.focus();
  }

  function openSymbols() {
    session.perform("insert-symbol");
  }

  function setView(value: string) {
    if (value === "source" || value === "split" || value === "rendered") {
      session.setView(value as NoteView);
    }
    focusEditor();
  }

  function toggleColor() {
    session.colorMenuOpen = !session.colorMenuOpen;
  }

  function swatch(kind: "text" | "highlight", color: SwatchColor | null) {
    session.applySwatch(kind, color);
  }

  const styleEntries = $derived<MenuEntry[]>([
    {
      label: copy.body,
      icon: "pilcrow",
      shortcut: shortcut("heading-0"),
      onclick: () => edit("heading-0"),
    },
    {
      label: copy.heading1,
      icon: "heading",
      shortcut: shortcut("heading-1"),
      onclick: () => edit("heading-1"),
    },
    {
      label: copy.heading2,
      icon: "heading",
      shortcut: shortcut("heading-2"),
      onclick: () => edit("heading-2"),
    },
    {
      label: copy.heading3,
      icon: "heading",
      shortcut: shortcut("heading-3"),
      onclick: () => edit("heading-3"),
    },
  ]);

  const paraEntries = $derived<MenuEntry[]>([
    ...styleEntries,
    { separator: true },
    ...(["bullet", "numbered", "term", "quote", "code-block"] as const).map(
      (tool): MenuEntry => ({
        label: copy.tools[tool],
        icon: TOOL_ICON[tool],
        shortcut: shortcut(tool),
        onclick: () => edit(tool),
      }),
    ),
  ]);

  const alignEntries = $derived<MenuEntry[]>([
    {
      label: copy.align.left,
      icon: "align",
      shortcut: shortcut("align-left"),
      onclick: () => edit("align-left"),
    },
    {
      label: copy.align.center,
      icon: "alignCenter",
      shortcut: shortcut("align-center"),
      onclick: () => edit("align-center"),
    },
    {
      label: copy.align.right,
      icon: "alignRight",
      shortcut: shortcut("align-right"),
      onclick: () => edit("align-right"),
    },
    {
      label: copy.align.justify,
      icon: "alignJustify",
      shortcut: shortcut("justify"),
      onclick: () => edit("justify"),
    },
  ]);

  /** One tool as ⋯ menu items. Menus inside a section list their items. */
  function toolEntries(tool: ToolId): MenuEntry[] {
    const label = copy.tools[tool];
    const icon = TOOL_ICON[tool];
    if (tool === "para") return styleEntries;
    if (tool === "align") return alignEntries;
    if (isSoon(tool)) {
      return [
        { label: soonTip(label), icon, disabled: true, onclick: () => {} },
      ];
    }
    if (tool === "symbol") {
      return [
        {
          label: `${label}…`,
          icon,
          shortcut: session.shortcutFor("insert-symbol"),
          onclick: openSymbols,
        },
      ];
    }
    if (tool === "image") {
      return [
        {
          label,
          icon,
          shortcut: session.shortcutFor("insert-image"),
          disabled: !imageReady,
          onclick: insertImage,
        },
      ];
    }
    if (tool === "link") {
      return [
        {
          label: `${label}…`,
          icon,
          shortcut: shortcut("link"),
          onclick: () => edit("link"),
        },
      ];
    }
    if (tool === "color") {
      return [
        {
          label: `${label}…`,
          icon,
          shortcut: shortcut("color"),
          onclick: () => (session.colorMenuOpen = true),
        },
      ];
    }
    return [
      {
        label,
        icon,
        shortcut: shortcut(tool),
        onclick: () => edit(tool),
      },
    ];
  }

  const moreEntries = $derived.by<MenuEntry[]>(() => {
    const plan = morePlan(hidden, mode);
    const entries: MenuEntry[] = [];
    for (const section of plan.sections) {
      entries.push({ header: copy.sections[section.id] });
      for (const tool of section.tools) entries.push(...toolEntries(tool));
    }
    entries.push({
      header: plan.sections.length > 0 ? copy.rest : copy.more,
    });
    for (const tool of plan.rest) entries.push(...toolEntries(tool));
    entries.push(
      { separator: true },
      {
        label: copy.full,
        icon: "settings",
        check: mode === "full",
        onclick: () =>
          void session.setSetting({
            key: "toolbar",
            value: mode === "full" ? "compact" : "full",
          }),
      },
    );
    return entries;
  });

  // Overflow (AC-23): show every section, measure, then hide whole sections
  // lowest priority first. A newer pass wins over an older one.
  let pass = 0;
  async function refit() {
    const mine = ++pass;
    measuring = true;
    hidden = [];
    await tick();
    if (mine !== pass) return;
    if (!midEl) {
      measuring = false;
      return;
    }
    const widths = {} as Record<SectionId, number>;
    for (const section of TOOLBAR_SECTIONS) {
      widths[section.id] = sectionEls[section.id]?.offsetWidth ?? 0;
    }
    hidden = hiddenSections({
      widths,
      available: midEl.clientWidth,
      rule: RULE,
      more: moreWrap?.offsetWidth ?? 28,
      mode,
    });
    measuring = false;
  }

  $effect(() => {
    // Recheck when the mode, UI size, language, or fonts change the widths.
    void mode;
    void session.uiSize;
    void session.locale;
    void paraLabel;
    untrack(() => void refit());
  });

  $effect(() => {
    const node = midEl;
    if (!node || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    let lastWidth = node.clientWidth;
    const observer = new ResizeObserver(() => {
      if (node.clientWidth === lastWidth) return;
      lastWidth = node.clientWidth;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => void refit());
    });
    observer.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  });

  // The colour menu belongs to this toolbar; it does not outlive it.
  $effect(() => () => {
    session.colorMenuOpen = false;
  });
</script>

{#snippet toolButton(tool: ToolId)}
  {@const label = copy.tools[tool]}
  {#if tool === "para"}
    <Menu
      label={copy.paragraph}
      entries={paraEntries}
      triggerClass="dd"
      tip={copy.paragraph}
      returnFocus={false}
      onClose={focusEditor}
    >
      {#snippet trigger()}
        <span class="dd-l one-line">{paraLabel}</span>
        <Icon id="chevronDown" size="sm" />
      {/snippet}
    </Menu>
  {:else if tool === "align"}
    <Menu
      {label}
      entries={alignEntries}
      triggerClass="ibtn sm"
      returnFocus={false}
      onClose={focusEditor}
    >
      {#snippet trigger()}
        <Icon id="align" size="sm" />
      {/snippet}
    </Menu>
  {:else if tool === "blocks"}
    <button
      type="button"
      class="dd sm"
      disabled
      aria-disabled="true"
      tabindex="-1"
      title={soonTip(copy.blocksTitle)}
    >
      <Icon id="blocks" size="sm" />
      <span>{label}</span>
      <Icon id="chevronDown" size="sm" />
    </button>
  {:else if isSoon(tool)}
    <IconButton
      icon={TOOL_ICON[tool]}
      {label}
      size="sm"
      disabled
      tip={soonTip(label)}
    />
  {:else if tool === "symbol"}
    <IconButton
      icon="symbol"
      {label}
      size="sm"
      shortcut={session.shortcutFor("insert-symbol")}
      tip={tip(label, session.shortcutFor("insert-symbol"))}
      onclick={openSymbols}
    />
  {:else if tool === "color"}
    <span class="tb-anchor" bind:this={colorWrap}>
      <IconButton
        icon="textColor"
        {label}
        size="sm"
        pressed={session.colorMenuOpen}
        shortcut={shortcut("color")}
        onclick={toggleColor}
      />
    </span>
  {:else if tool === "table"}
    <span class="tb-anchor" bind:this={tableWrap}>
      <IconButton
        icon="table"
        {label}
        size="sm"
        pressed={tableOpen}
        onclick={() => (tableOpen = !tableOpen)}
      />
    </span>
  {:else if tool === "image"}
    <IconButton
      icon="image"
      {label}
      size="sm"
      disabled={!imageReady}
      shortcut={session.shortcutFor("insert-image")}
      tip={imageReady
        ? tip(label, session.shortcutFor("insert-image"))
        : soonTip(label)}
      onclick={insertImage}
    />
  {:else}
    <IconButton
      icon={TOOL_ICON[tool]}
      {label}
      size="sm"
      shortcut={shortcut(tool)}
      onclick={() => edit(tool)}
    />
  {/if}
{/snippet}

<div
  class={["wt-toolbar", { full: mode === "full" }]}
  role="toolbar"
  aria-label={copy.toolbar}
  tabindex="-1"
  onmousedown={keepCaret}
>
  <div class="tb-l">
    <IconButton
      icon="undo"
      label={copy.undo}
      size="sm"
      shortcut={session.shortcutFor("undo")}
      onclick={() => {
        session.editor?.undo();
        focusEditor();
      }}
    />
    <IconButton
      icon="redo"
      label={copy.redo}
      size="sm"
      shortcut={session.shortcutFor("redo")}
      onclick={() => {
        session.editor?.redo();
        focusEditor();
      }}
    />
  </div>
  <div class="tb-mid" bind:this={midEl}>
    <div class="mid-in">
      {#each TOOLBAR_SECTIONS as section (section.id)}
        {@const off = hidden.includes(section.id)}
        {#if !off && section.id !== firstVisible}
          <span class="tb-rule" aria-hidden="true"></span>
        {/if}
        <div
          class="tb-sec"
          role="group"
          aria-label={copy.sections[section.id]}
          hidden={off}
          bind:this={sectionEls[section.id]}
        >
          {#each sectionTools(section, mode) as tool (tool)}
            {@render toolButton(tool)}
          {/each}
        </div>
      {/each}
      {#if showMore}
        {#if visible.length > 0}
          <span class="tb-rule" aria-hidden="true"></span>
        {/if}
        <span class="tb-more" bind:this={moreWrap}>
          <Menu
            label={copy.more}
            entries={moreEntries}
            triggerClass="ibtn sm"
            menuClass="more-menu"
            returnFocus={false}
            onClose={() => {
              if (
                !session.colorMenuOpen &&
                !session.symbolsOpen &&
                !session.linkDialogOpen
              ) {
                focusEditor();
              }
            }}
          >
            {#snippet trigger()}
              <Icon id="more" size="sm" />
            {/snippet}
          </Menu>
        </span>
      {/if}
    </div>
  </div>
  <div class="tb-r">
    <SegmentedControl
      label={copy.view}
      options={viewOptions}
      value={session.viewMode}
      onchange={setView}
    />
  </div>
</div>

{#if tableOpen}
  <Popover
    label={copy.tablePicker}
    anchor={tableWrap}
    returnFocus={false}
    cls="table-pop"
    onClose={(restore) => {
      tableOpen = false;
      if (restore) focusEditor();
    }}
  >
    <div class="table-grid">
      {#each tableCells as row (row)}
        {#each tableCells as col (col)}
          <button
            type="button"
            class="table-cell"
            class:on={row < tableRows && col < tableCols}
            aria-label={`${row + 1}×${col + 1}`}
            onpointerenter={() => {
              tableRows = row + 1;
              tableCols = col + 1;
            }}
            onclick={() => pickTable(row + 1, col + 1)}
          ></button>
        {/each}
      {/each}
    </div>
    <p class="table-size">{tableRows}×{tableCols}</p>
  </Popover>
{/if}

{#if session.colorMenuOpen}
  <Popover
    label={copy.tools.color}
    anchor={hidden.includes("chars") ? moreWrap : colorWrap}
    returnFocus={false}
    cls="cmenu-pop"
    onClose={(restore) => {
      session.colorMenuOpen = false;
      if (restore) focusEditor();
    }}
  >
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="cmenu" onmousedown={(event) => event.preventDefault()}>
      <div class="cmenu-label">{copy.colorText}</div>
      <div class="cmenu-row">
        <button
          type="button"
          class="cmenu-sw"
          title={copy.colors.none}
          aria-label={`${copy.colorText}: ${copy.colors.none}`}
          onclick={() => swatch("text", null)}>A</button
        >
        {#each COLOR_SWATCHES as color (color)}
          <button
            type="button"
            class="cmenu-sw"
            title={copy.colors[color]}
            aria-label={`${copy.colorText}: ${copy.colors[color]}`}
            style:color="var(--tag-{SWATCH_TAG[color]}-fg)"
            onclick={() => swatch("text", color)}>A</button
          >
        {/each}
      </div>
      <div class="cmenu-label">{copy.colorHighlight}</div>
      <div class="cmenu-row">
        <button
          type="button"
          class="cmenu-sw"
          title={copy.colors.none}
          aria-label={`${copy.colorHighlight}: ${copy.colors.none}`}
          onclick={() => swatch("highlight", null)}
        >
          <Icon id="close" size="sm" />
        </button>
        {#each COLOR_SWATCHES as color (color)}
          <button
            type="button"
            class="cmenu-sw"
            title={copy.colors[color]}
            aria-label={`${copy.colorHighlight}: ${copy.colors[color]}`}
            style:background="var(--tag-{SWATCH_TAG[color]}-bg)"
            onclick={() => swatch("highlight", color)}
          ></button>
        {/each}
      </div>
    </div>
  </Popover>
{/if}
