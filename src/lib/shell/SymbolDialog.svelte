<script lang="ts">
  import { tick, untrack } from "svelte";
  import { m } from "../../paraglide/messages.js";
  import Button from "../ui/Button.svelte";
  import Dialog from "../ui/Dialog.svelte";
  import Icon from "../ui/Icon.svelte";
  import type { Session } from "../state/session.svelte";
  import {
    SYMBOL_CATEGORIES,
    categorySymbols,
    codePointLabel,
    loadSymbols,
    recentSymbols,
    searchSymbols,
    type SymbolCategory,
    type SymbolEntry,
  } from "../symbols";

  // The symbol picker (spec 0013, AC-2 to AC-7). The search box keeps focus;
  // the arrows move the selection through the grid by aria-activedescendant.
  // Enter, a double click, or Wstaw inserts through the session, which also
  // closes the dialog and gives the editor its focus back.

  type Tab = "recent" | SymbolCategory;

  const TABS: readonly Tab[] = ["recent", ...SYMBOL_CATEGORIES];
  const COLUMNS = 7;
  const STEPS: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -COLUMNS,
    ArrowDown: COLUMNS,
  };

  let { session }: { session: Session } = $props();

  let entries = $state.raw<SymbolEntry[] | null>(null);
  let failed = $state(false);
  let query = $state("");
  let tab = $state<Tab>("greek");
  let selected = $state(0);
  // Up or down with text in the box moves into the results; from then on
  // left and right move there too, until the next typed key (AC-6).
  let inGrid = false;
  let inputEl = $state<HTMLInputElement | null>(null);
  let gridEl = $state<HTMLDivElement | null>(null);
  let wasOpen = false;
  let pointer = { x: Number.NaN, y: Number.NaN };

  const uid = Math.random().toString(36).slice(2, 8);
  const gridId = `sym-grid-${uid}`;
  const cellId = (index: number) => `sym-cell-${uid}-${index}`;

  const copy = $derived.by(() => {
    void session.locale;
    return {
      title: m.sym_title(),
      sub: m.sym_sub(),
      placeholder: m.sym_search_placeholder(),
      search: m.sym_search_label(),
      tabs: m.sym_tabs_label(),
      grid: m.sym_grid_label(),
      recentEmpty: m.sym_recent_empty(),
      detailEmpty: m.sym_detail_empty(),
      math: m.sym_detail_math(),
      text: m.sym_detail_text(),
      unicode: m.sym_detail_unicode(),
      latex: m.sym_detail_latex(),
      hint: m.sym_hint(),
      insert: m.sym_insert(),
      cancel: m.cancel(),
      close: m.dlg_close(),
      loadFailed: m.sym_load_failed(),
      cats: {
        recent: m.sym_cat_recent(),
        greek: m.sym_cat_greek(),
        ops: m.sym_cat_ops(),
        rel: m.sym_cat_rel(),
        arr: m.sym_cat_arr(),
        sets: m.sym_cat_sets(),
        misc: m.sym_cat_misc(),
      } satisfies Record<Tab, string>,
    };
  });

  const searching = $derived(query.trim() !== "");

  const noMatch = $derived.by(() => {
    void session.locale;
    return m.sym_empty({ query: query.trim() });
  });

  const items = $derived.by<SymbolEntry[]>(() => {
    if (!entries) return [];
    if (searching) return searchSymbols(entries, query);
    if (tab === "recent") return recentSymbols(entries, session.recentSymbols);
    return categorySymbols(entries, tab);
  });

  const current = $derived<SymbolEntry | null>(items[selected] ?? null);

  // Each open starts clean: no query, Ostatnie when it has symbols, else
  // Greckie (AC-3, D14).
  $effect(() => {
    const open = session.symbolsOpen;
    if (open && !wasOpen) untrack(() => reset());
    wasOpen = open;
  });

  function reset() {
    query = "";
    inGrid = false;
    tab = session.recentSymbols.length > 0 ? "recent" : "greek";
    selected = 0;
    if (!entries) void load();
  }

  async function load() {
    failed = false;
    try {
      entries = await loadSymbols();
      firstCell();
    } catch {
      failed = true;
    }
  }

  /** The visible list changed: its first cell is selected (AC-6). */
  function firstCell() {
    selected = 0;
    if (gridEl) gridEl.scrollTop = 0;
  }

  function chooseTab(next: Tab) {
    tab = next;
    query = "";
    inGrid = false;
    firstCell();
    inputEl?.focus();
  }

  function onSearch(event: Event & { currentTarget: HTMLInputElement }) {
    query = event.currentTarget.value;
    inGrid = false;
    firstCell();
  }

  function insert(entry: SymbolEntry | null) {
    if (entry) session.insertSymbol(entry);
  }

  async function move(step: number) {
    const last = items.length - 1;
    selected = Math.max(0, Math.min(last, selected + step));
    await tick();
    document
      .getElementById(cellId(selected))
      ?.scrollIntoView?.({ block: "nearest" });
  }

  function onKey(event: KeyboardEvent) {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    const target = event.target;
    // A tab keeps Enter and the arrows for itself.
    if (target instanceof HTMLButtonElement) return;
    if (event.key === "Enter") {
      event.preventDefault();
      insert(current);
      return;
    }
    const step = STEPS[event.key];
    if (step === undefined) return;
    // With text in the box, left and right move the caret until up or down
    // moved into the results (AC-6).
    const sideways = event.key === "ArrowLeft" || event.key === "ArrowRight";
    const typing = target instanceof HTMLInputElement && query !== "";
    if (sideways && typing && !inGrid) return;
    if (items.length === 0) return;
    if (!sideways) inGrid = true;
    event.preventDefault();
    void move(step);
  }

  /** A real pointer move selects; a cell that scrolls under a still pointer does not. */
  function hover(event: MouseEvent, index: number) {
    if (event.clientX === pointer.x && event.clientY === pointer.y) return;
    pointer = { x: event.clientX, y: event.clientY };
    selected = index;
  }

  /** A click on a cell leaves focus in the search box. */
  function keepFocus(event: MouseEvent) {
    const target = event.target;
    if (target instanceof Element && target.closest(".sym-cell")) {
      event.preventDefault();
    }
  }
</script>

<Dialog
  open={session.symbolsOpen}
  title={copy.title}
  sub={copy.sub}
  icon="symbol"
  cls="sym"
  closeLabel={copy.close}
  hint={copy.hint}
  onOpenChange={(next) => {
    if (!next) session.closeSymbols();
  }}
>
  {#if session.symbolsOpen}
    <!-- The keys bubble here from the search box and the grid. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="sym-wrap" onkeydown={onKey}>
      <div class="sym-top">
        <label class="sym-find">
          <Icon id="search" size="sm" />
          <input
            bind:this={inputEl}
            class="sym-search"
            type="text"
            role="combobox"
            data-autofocus
            autocomplete="off"
            spellcheck="false"
            placeholder={copy.placeholder}
            aria-label={copy.search}
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={gridId}
            aria-activedescendant={current ? cellId(selected) : undefined}
            value={query}
            oninput={onSearch}
          />
        </label>
      </div>
      <!-- Toggle buttons, not a tablist: a query presses none of them. -->
      <div class="sym-tabs" role="group" aria-label={copy.tabs}>
        {#each TABS as id (id)}
          <button
            type="button"
            aria-pressed={!searching && tab === id ? "true" : "false"}
            onclick={() => chooseTab(id)}
          >
            {copy.cats[id]}
          </button>
        {/each}
      </div>
      <div class="sym-body">
        <div
          class="sym-grid"
          id={gridId}
          role="listbox"
          aria-label={copy.grid}
          tabindex="-1"
          bind:this={gridEl}
          onmousedown={keepFocus}
        >
          {#each items as entry, index (entry.name)}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <div
              class="sym-cell"
              id={cellId(index)}
              role="option"
              tabindex="-1"
              aria-selected={index === selected ? "true" : "false"}
              title={entry.name}
              onmousemove={(event) => hover(event, index)}
              onclick={() => (selected = index)}
              ondblclick={() => insert(entry)}
            >
              <span class="g">{entry.glyph}</span>
              <span class="n">{entry.name}</span>
            </div>
          {:else}
            {#if failed}
              <p class="sym-empty">{copy.loadFailed}</p>
            {:else if !entries}
              <!-- Still loading: the grid stays empty for a moment. -->
            {:else if searching}
              <p class="sym-empty">{noMatch}</p>
            {:else if tab === "recent"}
              <p class="sym-empty">{copy.recentEmpty}</p>
            {/if}
          {/each}
        </div>
        <div class="sym-det">
          {#if current}
            <div class="big" aria-hidden="true">{current.glyph}</div>
            <div class="nm">{current.name}</div>
            <dl>
              <dt>{copy.math}</dt>
              <dd>{`$${current.name}$`}</dd>
              <dt>{copy.text}</dt>
              <dd>{current.glyph}</dd>
              <dt>{copy.unicode}</dt>
              <dd>{codePointLabel(current.glyph)}</dd>
              {#if current.latex}
                <dt>{copy.latex}</dt>
                <dd>{`\\${current.latex}`}</dd>
              {/if}
            </dl>
          {:else}
            <p class="sym-det-empty">{copy.detailEmpty}</p>
          {/if}
        </div>
      </div>
    </div>
  {/if}
  {#snippet actions()}
    <Button
      variant="secondary"
      label={copy.cancel}
      onclick={() => session.closeSymbols()}
    />
    <Button
      variant="primary"
      label={copy.insert}
      disabled={!current}
      onclick={() => insert(current)}
    />
  {/snippet}
</Dialog>
