<script lang="ts" module>
  let paletteSeq = 0;

  function nextPaletteId(): string {
    paletteSeq += 1;
    return `palette-${paletteSeq}`;
  }

  export type PaletteNoteEntry = {
    id: string;
    path: string;
    label: string;
    dir: string;
    icon: IconId;
    iconColor: string;
    recent?: boolean;
  };

  export type PaletteTagEntry = {
    name: string;
    color: TagColor;
    count: number;
    workspaceCount: number;
  };

  export type UniversalPaletteConfig = {
    mode: PaletteMode;
    tagFilter: string | null;
    onModeChange: (mode: PaletteMode, tagFilter?: string | null) => void;
    notes: readonly PaletteNoteEntry[];
    headings: readonly PaletteHeading[];
    tags: readonly PaletteTagEntry[];
    /** Notes carrying a given canonical tag (accessible scope). */
    notesForTag: (tag: string) => readonly PaletteNoteEntry[];
    hasActiveNote: boolean;
    hasWorkspace: boolean;
    hasSearchScope: boolean;
    totalLines: number;
    onOpenNote: (entry: PaletteNoteEntry) => void;
    onJumpHeading: (heading: PaletteHeading) => void;
    onJumpLine: (line: number, col: number) => void;
    onSearchFiles: (query: string) => Promise<readonly PaletteSearchHit[]>;
    onJumpSearchHit: (path: string, line: number, col: number) => void;
    onCreateTitledNote: (title: string) => void;
    onShowTagOnStart: (tag: string) => void;
  };
</script>

<script lang="ts">
  import type { PaletteSearchHit } from "../../bindings";
  import { m } from "../../paraglide/messages.js";
  import { registerLayer } from "../layers";
  import {
    detectPrefixSwitch,
    groupPaletteSearchHits,
    parseLineCol,
    type PaletteHeading,
    type PaletteMode,
    type SpecificPaletteMode,
  } from "../palette";
  import { untrack } from "svelte";
  import type { SearchSegment } from "../search";
  import { matchSegments, rankByFuzzy } from "./fold";
  import Icon from "./Icon.svelte";
  import type { IconId } from "./icons";
  import Kbd from "./Kbd.svelte";
  import Tag from "./Tag.svelte";
  import type { CommandItem, TagColor } from "./types";

  type Props = {
    commands: readonly CommandItem[];
    label: string;
    placeholder: string;
    emptyText: string;
    hints: readonly string[];
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Return true to keep the palette open. */
    onRun: (id: string) => boolean | void;
    /** Enables the five-mode universal palette (> ? @ # :). */
    universal?: UniversalPaletteConfig;
  };

  type RowItem = {
    key: string;
    group: string;
    groupIcon?: IconId;
    groupIconColor?: string;
    groupMeta?: string;
    icon?: IconId;
    iconColor?: string;
    label: string;
    highlightQuery?: string;
    segments?: readonly SearchSegment[];
    meta?: string;
    badge?: string;
    tagColor?: TagColor;
    shortcut?: readonly string[];
    run: () => void;
  };

  let {
    commands,
    label,
    placeholder,
    emptyText,
    hints,
    open,
    onOpenChange,
    onRun,
    universal,
  }: Props = $props();

  const paletteId = nextPaletteId();
  let query = $state("");
  let active = $state(0);
  let wasOpen = false;
  let dialogEl = $state<HTMLDialogElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);

  // Full-text `?` search state with sequence counter to discard stale replies.
  let searchSeq = 0;
  let searchPending = $state(false);
  let searchHits = $state.raw<readonly PaletteSearchHit[]>([]);
  let searchRanQuery = $state("");

  const mode = $derived<PaletteMode>(universal?.mode ?? ">");
  const tagFilter = $derived<string | null>(universal?.tagFilter ?? null);

  function closeNow() {
    onOpenChange(false);
  }

  function runCommand(command: CommandItem) {
    const stay = onRun(command.id);
    if (stay !== true) closeNow();
  }

  function setMode(nextMode: PaletteMode, nextTag: string | null = null) {
    if (!universal) return;
    universal.onModeChange(nextMode, nextTag);
    active = 0;
    queueMicrotask(() => inputEl?.focus());
  }

  function runFileSearch(raw: string, immediate: boolean) {
    if (!universal) return;
    const trimmed = raw.trim();
    if (!universal.hasSearchScope || trimmed.length === 0) {
      searchSeq += 1;
      searchPending = false;
      searchHits = [];
      searchRanQuery = "";
      return;
    }
    if (!immediate && trimmed.length < 2) {
      searchSeq += 1;
      searchPending = false;
      searchHits = [];
      searchRanQuery = "";
      return;
    }
    const seq = ++searchSeq;
    searchPending = true;
    void universal
      .onSearchFiles(trimmed)
      .then((hits) => {
        if (seq !== searchSeq) return;
        searchHits = hits;
        searchRanQuery = trimmed;
        searchPending = false;
        active = 0;
      })
      .catch(() => {
        if (seq !== searchSeq) return;
        searchHits = [];
        searchRanQuery = trimmed;
        searchPending = false;
      });
  }

  // Debounced 150ms `?` full-text search whenever mode === "?" and query changes.
  $effect(() => {
    if (!open || !universal || mode !== "?") {
      searchSeq += 1;
      searchPending = false;
      searchHits = [];
      searchRanQuery = "";
      return;
    }
    const current = query;
    const trimmed = current.trim();
    if (!universal.hasSearchScope || trimmed.length < 2) {
      searchSeq += 1;
      searchPending = false;
      searchHits = [];
      searchRanQuery = "";
      return;
    }
    // A reply for an older query that lands while this one waits out the
    // debounce must not replace the list, so it goes stale right now.
    searchSeq += 1;
    const timer = setTimeout(() => {
      runFileSearch(current, false);
    }, 150);
    return () => clearTimeout(timer);
  });

  // Track external mode switches (e.g. Ctrl+G while palette is open) without losing focus.
  let lastExternalMode = "";
  let lastExternalTag: string | null = null;
  $effect(() => {
    if (!open || !universal) return;
    const nextMode = universal.mode;
    const nextTag = universal.tagFilter;
    if (nextMode !== lastExternalMode || nextTag !== lastExternalTag) {
      if (lastExternalMode !== "" || lastExternalTag !== null) {
        if (nextMode !== "?" && nextMode !== lastExternalMode) {
          query = "";
        }
        active = 0;
        queueMicrotask(() => inputEl?.focus());
      }
      lastExternalMode = nextMode;
      lastExternalTag = nextTag;
    }
  });

  const leadIcon = $derived.by<IconId>(() => {
    if (!universal) return "search";
    switch (mode) {
      case ">":
        return "terminal";
      case "?":
        return "search";
      case "@":
        return "heading";
      case "#":
        return "tag";
      case ":":
        return "lineNum";
      default:
        return "sparkle";
    }
  });

  const modeChipLabel = $derived.by<string>(() => {
    if (!universal) return "";
    switch (mode) {
      case ">":
        return m.pal_chip_cmd();
      case "?":
        return m.pal_chip_find();
      case "@":
        return m.pal_chip_head();
      case "#":
        return m.pal_chip_tag();
      case ":":
        return m.pal_chip_line();
      default:
        return "";
    }
  });

  const activePlaceholder = $derived.by<string>(() => {
    if (!universal) return placeholder;
    switch (mode) {
      case ">":
        return m.pal_placeholder_cmd();
      case "?":
        return m.pal_placeholder_find();
      case "@":
        return m.pal_placeholder_head();
      case "#":
        return tagFilter
          ? m.pal_placeholder_tag_notes({ tag: tagFilter })
          : m.pal_placeholder_tag();
      case ":":
        return m.pal_placeholder_line({
          total: Math.max(1, universal.totalLines),
        });
      default:
        return m.pal_placeholder_all();
    }
  });

  const activeHints = $derived.by<readonly string[]>(() => {
    if (!universal) return hints;
    if (mode === "") return [...hints, m.pal_hint_modes()];
    return [...hints, m.pal_hint_back()];
  });

  function modeSwitchRows(u: UniversalPaletteConfig): RowItem[] {
    const entries: {
      prefix: SpecificPaletteMode;
      icon: IconId;
      label: string;
      desc: string;
      visible: boolean;
    }[] = [
      {
        prefix: ">",
        icon: "terminal",
        label: m.pal_chip_cmd(),
        desc: m.pal_mode_cmd_desc(),
        visible: true,
      },
      {
        prefix: "?",
        icon: "search",
        label: m.pal_chip_find(),
        desc: m.pal_mode_find_desc(),
        visible: true,
      },
      {
        prefix: "@",
        icon: "heading",
        label: m.pal_chip_head(),
        desc: m.pal_mode_head_desc(),
        visible: u.hasActiveNote,
      },
      {
        prefix: "#",
        icon: "tag",
        label: m.pal_chip_tag(),
        desc: m.pal_mode_tag_desc(),
        visible: true,
      },
      {
        prefix: ":",
        icon: "lineNum",
        label: m.pal_chip_line(),
        desc: m.pal_mode_line_desc(),
        visible: u.hasActiveNote,
      },
    ];
    return entries
      .filter((entry) => entry.visible)
      .map((entry) => ({
        key: `mode:${entry.prefix}`,
        group: m.pal_group_modes(),
        icon: entry.icon,
        label: entry.label,
        meta: entry.desc,
        badge: entry.prefix,
        run: () => {
          query = "";
          setMode(entry.prefix, null);
        },
      }));
  }

  function noteRow(
    u: UniversalPaletteConfig,
    note: PaletteNoteEntry,
    group: string,
    highlight: string,
  ): RowItem {
    return {
      key: `note:${group}:${note.id}`,
      group,
      icon: note.icon,
      iconColor: note.iconColor,
      label: note.label,
      highlightQuery: highlight,
      meta: note.dir,
      run: () => {
        closeNow();
        u.onOpenNote(note);
      },
    };
  }

  const rows = $derived.by<RowItem[]>(() => {
    // Classic single-mode fallback (preserves CommandPalette.test.ts contract).
    if (!universal) {
      const ranked = rankByFuzzy(commands, query, (command) =>
        [command.label, command.group ?? "", ...(command.shortcut ?? [])].join(
          " ",
        ),
      );
      return ranked.map((command) => ({
        key: command.id,
        group: command.group ?? "",
        icon: command.icon,
        label: command.label,
        highlightQuery: query,
        shortcut: command.shortcut,
        run: () => runCommand(command),
      }));
    }

    const u = universal;
    const trimmed = query.trim();

    if (mode === ">") {
      const ranked = rankByFuzzy(commands, query, (command) =>
        [command.label, command.group ?? "", ...(command.shortcut ?? [])].join(
          " ",
        ),
      );
      return ranked.map((command) => ({
        key: `cmd:${command.id}`,
        group: command.group ?? m.pal_group_commands(),
        icon: command.icon,
        label: command.label,
        highlightQuery: query,
        shortcut: command.shortcut,
        run: () => runCommand(command),
      }));
    }

    if (mode === "@") {
      if (!u.hasActiveNote) return [];
      const ranked = rankByFuzzy(u.headings, query, (h) => h.text);
      return ranked.map((heading, idx) => ({
        key: `head:${heading.line}:${idx}`,
        group: m.pal_group_headings(),
        icon: "heading" as IconId,
        badge: `H${heading.level}`,
        label: heading.text,
        highlightQuery: query,
        meta: `:${heading.line}`,
        run: () => {
          closeNow();
          u.onJumpHeading(heading);
        },
      }));
    }

    if (mode === ":") {
      if (!u.hasActiveNote) return [];
      const parsed = parseLineCol(query, u.totalLines);
      if (!parsed) return [];
      return [
        {
          key: `line:${parsed.line}:${parsed.col}`,
          group: m.pal_chip_line(),
          icon: "lineNum",
          label: m.pal_line_jump({ line: parsed.line, col: parsed.col }),
          meta: m.pal_line_jump_meta({ total: Math.max(1, u.totalLines) }),
          run: () => {
            closeNow();
            u.onJumpLine(parsed.line, parsed.col);
          },
        },
      ];
    }

    if (mode === "#") {
      if (tagFilter === null) {
        const ranked = rankByFuzzy(u.tags, query, (tag) => tag.name);
        return ranked.map((tag) => ({
          key: `tag:${tag.name}`,
          group: m.pal_group_tags(),
          icon: "tag",
          label: tag.name,
          tagColor: tag.color,
          meta: tagCount(tag.count),
          run: () => {
            query = "";
            setMode("#", tag.name);
          },
        }));
      }
      const taggedNotes = u.notesForTag(tagFilter);
      const ranked = rankByFuzzy(
        taggedNotes,
        query,
        (note) => `${note.label} ${note.dir}`,
      );
      const out = ranked.map((note) =>
        noteRow(u, note, m.pal_group_notes(), query),
      );
      const tagInfo = u.tags.find(
        (t) => t.name.toLowerCase() === tagFilter.toLowerCase(),
      );
      if (u.hasWorkspace && (tagInfo?.workspaceCount ?? 0) > 0) {
        out.push({
          key: `tag-start:${tagFilter}`,
          group: m.pal_group_actions(),
          icon: "home",
          label: m.pal_tag_show_start(),
          meta: `#${tagFilter}`,
          run: () => {
            closeNow();
            u.onShowTagOnStart(tagFilter);
          },
        });
      }
      return out;
    }

    if (mode === "?") {
      if (searchHits.length === 0) return [];
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      const noteLookup = new Map<string, PaletteNoteEntry>();
      for (const note of u.notes) {
        noteLookup.set(note.path.replaceAll("\\", "/").toLowerCase(), note);
      }
      const groups = groupPaletteSearchHits(
        searchHits,
        searchRanQuery || trimmed,
      );
      const out: RowItem[] = [];
      for (const group of groups) {
        const info = noteLookup.get(
          group.path.replaceAll("\\", "/").toLowerCase(),
        );
        for (let i = 0; i < group.hits.length; i += 1) {
          const hit = group.hits[i]!;
          out.push({
            key: `hit:${hit.path}:${hit.line}:${hit.col}:${i}`,
            group: group.name,
            groupIcon: info?.icon ?? "note",
            groupIconColor: info?.iconColor ?? "",
            groupMeta: group.dir,
            badge: `:${hit.line}`,
            label: hit.snippet,
            segments: hit.segments,
            run: () => {
              closeNow();
              u.onJumpSearchHit(hit.path, hit.line, hit.col);
            },
          });
        }
      }
      return out;
    }

    // Universal mode (`""`).
    if (trimmed.length === 0) {
      // Only notes the student opened (tabs and recents), never the rest of
      // the folder or the drafts list (AC-7).
      const recentNotes = u.notes.filter((note) => note.recent).slice(0, 6);
      const out: RowItem[] = recentNotes.map((note) =>
        noteRow(u, note, m.pal_group_recent(), ""),
      );
      out.push(...modeSwitchRows(u));
      return out;
    }

    const out: RowItem[] = [];
    const matchedNotes = rankByFuzzy(
      u.notes,
      query,
      (note) => `${note.label} ${note.dir}`,
    ).slice(0, 6);
    for (const note of matchedNotes) {
      out.push(noteRow(u, note, m.pal_group_notes(), query));
    }

    if (u.hasActiveNote) {
      const matchedHeadings = rankByFuzzy(
        u.headings,
        query,
        (h) => h.text,
      ).slice(0, 5);
      for (let i = 0; i < matchedHeadings.length; i += 1) {
        const heading = matchedHeadings[i]!;
        out.push({
          key: `u-head:${heading.line}:${i}`,
          group: m.pal_group_headings(),
          icon: "heading",
          badge: `H${heading.level}`,
          label: heading.text,
          highlightQuery: query,
          meta: `:${heading.line}`,
          run: () => {
            closeNow();
            u.onJumpHeading(heading);
          },
        });
      }
    }

    const matchedCommands = rankByFuzzy(commands, query, (command) =>
      [command.label, command.group ?? "", ...(command.shortcut ?? [])].join(
        " ",
      ),
    ).slice(0, 6);
    for (const command of matchedCommands) {
      out.push({
        key: `u-cmd:${command.id}`,
        group: m.pal_group_commands(),
        icon: command.icon,
        label: command.label,
        highlightQuery: query,
        shortcut: command.shortcut,
        run: () => runCommand(command),
      });
    }

    const matchedTags = rankByFuzzy(u.tags, query, (tag) => tag.name).slice(
      0,
      4,
    );
    for (const tag of matchedTags) {
      out.push({
        key: `u-tag:${tag.name}`,
        group: m.pal_group_tags(),
        icon: "tag",
        label: tag.name,
        tagColor: tag.color,
        meta: tagCount(tag.count),
        run: () => {
          query = "";
          setMode("#", tag.name);
        },
      });
    }

    // Quick `?` search action.
    out.push({
      key: `u-find:${trimmed}`,
      group: m.pal_group_actions(),
      icon: "search",
      label: m.pal_quick_find({ query: trimmed }),
      badge: "?",
      run: () => {
        const q = trimmed;
        query = q;
        setMode("?", null);
        runFileSearch(q, true);
      },
    });

    // Quick note creation action when a workspace folder is open.
    if (u.hasWorkspace) {
      out.push({
        key: `u-create:${trimmed}`,
        group: m.pal_group_actions(),
        icon: "plus",
        label: m.pal_quick_create({ title: trimmed }),
        meta: m.pal_quick_create_meta(),
        run: () => {
          closeNow();
          u.onCreateTitledNote(trimmed);
        },
      });
    }

    return out;
  });

  const activeIndex = $derived(
    rows.length === 0 ? 0 : Math.min(active, rows.length - 1),
  );

  function tagCount(count: number): string {
    return count === 1 ? m.pal_tag_count_one() : m.pal_tag_count({ count });
  }

  const emptyMessage = $derived.by<string>(() => {
    if (!universal) return emptyText;
    const trimmed = query.trim();
    switch (mode) {
      case ">":
        return emptyText;
      case "?":
        if (!universal.hasSearchScope) return m.pal_find_no_scope();
        if (trimmed.length === 0) return m.pal_find_min();
        // While the pause before a search runs, say it is searching rather
        // than flashing "no matches" for a query that has not run yet.
        if (
          searchPending ||
          (trimmed.length >= 2 && searchRanQuery !== trimmed)
        ) {
          return m.pal_find_searching();
        }
        if (trimmed.length < 2 && searchRanQuery !== trimmed) {
          return m.pal_find_min();
        }
        return m.pal_find_empty({ query: trimmed });
      case "@":
        return universal.hasActiveNote
          ? m.pal_head_empty()
          : m.pal_head_no_note();
      case "#":
        return tagFilter
          ? m.pal_tag_notes_empty({ tag: tagFilter })
          : m.pal_tag_empty();
      case ":":
        return universal.hasActiveNote
          ? m.pal_line_prompt({ total: Math.max(1, universal.totalLines) })
          : m.pal_line_no_note();
      default:
        return trimmed ? m.pal_empty_all({ query: trimmed }) : emptyText;
    }
  });

  function showGroup(index: number): boolean {
    const group = rows[index]?.group;
    if (!group) return false;
    return index === 0 || rows[index - 1]?.group !== group;
  }

  function onInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const value = input.value;
    if (universal) {
      const switched = detectPrefixSwitch(mode, value);
      if (switched) {
        query = switched.query;
        // `value={query}` is one way: "" to "" does not rewrite the field.
        input.value = switched.query;
        setMode(switched.mode, null);
        return;
      }
    }
    query = value;
    active = 0;
  }

  function onKey(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (rows.length === 0) return;
      active =
        event.key === "ArrowDown"
          ? (activeIndex + 1) % rows.length
          : (activeIndex - 1 + rows.length) % rows.length;
      return;
    }
    if (
      event.key === "Backspace" &&
      universal &&
      inputEl &&
      inputEl.selectionStart === 0 &&
      inputEl.selectionEnd === 0 &&
      mode !== ""
    ) {
      event.preventDefault();
      if (mode === "#" && tagFilter !== null) {
        setMode("#", null);
      } else {
        setMode("", null);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (
        universal &&
        mode === "?" &&
        query.trim().length > 0 &&
        searchRanQuery !== query.trim() &&
        !searchPending
      ) {
        runFileSearch(query, true);
        return;
      }
      const row = rows[activeIndex];
      if (row) row.run();
    }
  }

  function onCancel(event: Event) {
    event.preventDefault();
    onOpenChange(false);
  }

  $effect(() => {
    const dialog = dialogEl;
    if (!dialog) return;
    if (open && !wasOpen) {
      query = "";
      active = 0;
      // Read untracked: a mode change must not re-run this effect, because
      // its cleanup closes the dialog.
      untrack(() => {
        lastExternalMode = universal?.mode ?? "";
        lastExternalTag = universal?.tagFilter ?? null;
      });
      dialog.showModal();
      queueMicrotask(() => inputEl?.focus());
    } else if (!open && dialog.open) {
      dialog.close();
    }
    wasOpen = open;
    return () => {
      if (dialog.open) dialog.close();
    };
  });

  // Esc closes the palette through the layer registry (layers.ts).
  $effect(() => {
    if (!open) return;
    return registerLayer("palette", () => onOpenChange(false));
  });

  $effect(() => {
    if (!open || rows.length === 0) return;
    document
      .getElementById(`${paletteId}-opt-${activeIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  });
</script>

<dialog
  class="palette"
  aria-label={label}
  bind:this={dialogEl}
  oncancel={onCancel}
  onkeydown={onKey}
  onclick={(event) => {
    if (event.target === dialogEl) onOpenChange(false);
  }}
>
  <div class="palette-query">
    <span class="pal-ic" aria-hidden="true">
      <Icon id={leadIcon} />
    </span>
    {#if universal && mode !== ""}
      <button
        type="button"
        class="pal-chip"
        title={m.pal_chip_clear()}
        onclick={() => setMode("", null)}
      >
        <span class="pal-chip-prefix">{mode}</span>
        <span>{modeChipLabel}</span>
        <Icon id="close" size="sm" />
      </button>
    {/if}
    {#if universal && mode === "#" && tagFilter !== null}
      <button
        type="button"
        class="pal-chip pal-chip-tag"
        title={m.pal_chip_clear()}
        onclick={() => setMode("#", null)}
      >
        <span>#{tagFilter}</span>
        <Icon id="close" size="sm" />
      </button>
    {/if}
    <label class="visually-hidden" for="{paletteId}-query">{label}</label>
    <input
      id="{paletteId}-query"
      class="palette-input"
      type="text"
      role="combobox"
      autocomplete="off"
      placeholder={activePlaceholder}
      bind:this={inputEl}
      value={query}
      aria-autocomplete="list"
      aria-expanded="true"
      aria-controls="{paletteId}-list"
      aria-activedescendant={rows.length
        ? `${paletteId}-opt-${activeIndex}`
        : undefined}
      oninput={onInput}
    />
  </div>
  {#if rows.length === 0}
    <p class="palette-empty">{emptyMessage}</p>
  {:else}
    <div class="palette-list" id="{paletteId}-list" role="listbox">
      {#each rows as row, index (row.key)}
        {#if showGroup(index)}
          <div class="palette-group" role="presentation">
            {#if row.groupIcon}
              <span
                class={["pal-grp-ic", { colored: Boolean(row.groupIconColor) }]}
                style:--ic={row.groupIconColor
                  ? `var(--ic-${row.groupIconColor})`
                  : undefined}
                aria-hidden="true"
              >
                <Icon id={row.groupIcon} size="sm" />
              </span>
            {/if}
            <span>{row.group}</span>
            {#if row.groupMeta}
              <span class="pal-grp-meta">{row.groupMeta}</span>
            {/if}
          </div>
        {/if}
        <div
          id="{paletteId}-opt-{index}"
          class="palette-option"
          role="option"
          tabindex="-1"
          aria-selected={index === activeIndex}
          onpointerdown={(event) => {
            event.preventDefault();
            active = index;
          }}
          onclick={() => row.run()}
          onkeydown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            row.run();
          }}
        >
          {#if row.badge}
            <span class="pal-badge">{row.badge}</span>
          {/if}
          {#if row.icon && !row.tagColor}
            <span
              class={["pal-opt-ic", { colored: Boolean(row.iconColor) }]}
              style:--ic={row.iconColor
                ? `var(--ic-${row.iconColor})`
                : undefined}
              aria-hidden="true"
            >
              <Icon id={row.icon} />
            </span>
          {/if}
          {#if row.tagColor}
            <Tag label={row.label} color={row.tagColor} />
            <span class="pal-grow"></span>
          {:else if row.segments}
            <span class="one-line pal-label" title={row.label}
              >{#each row.segments as part, at (at)}{#if part.hit}<mark
                    >{part.text}</mark
                  >{:else}{part.text}{/if}{/each}</span
            >
          {:else}
            <span class="one-line pal-label" title={row.label}
              >{#each matchSegments(row.label, row.highlightQuery ?? "") as part, at (at)}{#if part.hit}<mark
                    >{part.text}</mark
                  >{:else}{part.text}{/if}{/each}</span
            >
          {/if}
          {#if row.meta}
            <span class="pal-meta one-line">{row.meta}</span>
          {/if}
          {#if row.shortcut?.length}
            <Kbd keys={row.shortcut} />
          {/if}
        </div>
      {/each}
    </div>
  {/if}
  {#if activeHints.length > 0}
    <div class="palette-foot">
      {#each activeHints as hint, index (index)}
        <span>{hint}</span>
      {/each}
    </div>
  {/if}
</dialog>
