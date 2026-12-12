<script lang="ts" module>
  let sidebarSeq = 0;

  function nextSearchId(): string {
    sidebarSeq += 1;
    return `sidebar-search-${sidebarSeq}`;
  }
</script>

<script lang="ts">
  import { tick } from "svelte";
  import { registerLayer } from "../layers";
  import Icon from "./Icon.svelte";
  import IconButton from "./IconButton.svelte";
  import Menu from "./Menu.svelte";
  import type { IconId } from "./icons";
  import type {
    SidebarHit,
    SidebarItem,
    SidebarRename,
    SidebarRoot,
    SidebarSearch,
  } from "./types";

  type Props = {
    navLabel: string;
    brandName: string;
    mark: string;
    /** The start page button of the head (AC-5). Pressed while the page shows. */
    startLabel: string;
    startPressed?: boolean;
    onStart: () => void;
    newLabel: string;
    newShortcut?: readonly string[];
    onNew: () => void;
    searchLabel: string;
    searchClearLabel?: string;
    searchDisabled?: boolean;
    searchValue?: string;
    onSearch: (query: string) => void;
    onSearchClear?: () => void;
    onSearchStep?: (delta: 1 | -1, keepFocus: boolean) => void;
    /** Not null while the search box holds text: hits replace the tree. */
    search?: SidebarSearch | null;
    onHit?: (hit: SidebarHit, pin?: boolean) => void;
    roots: readonly SidebarRoot[];
    items: readonly SidebarItem[];
    /** The body with no folder open: a sentence and an open folder button. */
    noFolder?: { text: string; openLabel: string; onOpen: () => void } | null;
    onOpen: (id: string) => void;
    /** Double click on a note row keeps its preview tab (AC-19). */
    onPin?: (id: string) => void;
    onToggle: (id: string) => void;
    onChoose?: (id: string) => void;
    /** F2 on a renamable row. */
    onRename?: (id: string) => void;
    /** The row being renamed in place, or null. */
    rename?: SidebarRename | null;
    expandLabel: string;
    collapseLabel: string;
    unsavedLabel: string;
    conflictLabel: string;
    emptyFolderLabel: string;
    settingsLabel: string;
    settingsPressed: boolean;
    onSettings: () => void;
    themeLabel: string;
    themeIcon: IconId;
    onTheme: () => void;
    /** Float-mode sidebar pin button (spec 0020). */
    pinned?: boolean;
    pinLabel?: string;
    pinTip?: string;
    onTogglePin?: () => void;
  };

  let {
    navLabel,
    brandName,
    mark,
    startLabel,
    startPressed = false,
    onStart,
    newLabel,
    newShortcut,
    onNew,
    searchLabel,
    searchClearLabel = "",
    searchDisabled = false,
    searchValue,
    onSearch,
    onSearchClear,
    onSearchStep,
    search = null,
    onHit,
    roots,
    items,
    noFolder = null,
    onOpen,
    onPin,
    onToggle,
    onChoose,
    onRename,
    rename = null,
    expandLabel,
    collapseLabel,
    unsavedLabel,
    conflictLabel,
    emptyFolderLabel,
    settingsLabel,
    settingsPressed,
    onSettings,
    themeLabel,
    themeIcon,
    onTheme,
    pinned = false,
    pinLabel = "",
    pinTip = "",
    onTogglePin,
  }: Props = $props();

  type Branch = { item: SidebarItem; kids: Branch[] };

  // Esc cancels an inline rename, below a menu or a dialog (AC-41). The input
  // leaves the row, so focus goes back to the row that was being renamed.
  $effect(() => {
    const cancel = rename?.onCancel;
    const id = rename?.id;
    if (!cancel || id === undefined) return;
    return registerLayer("rename", () => {
      cancel();
      void tick().then(() => focusRow(id));
    });
  });

  const activeSearchIndex = $derived(search?.activeIndex ?? -1);

  $effect(() => {
    const activeIndex = activeSearchIndex;
    if (activeIndex < 0 || !navEl) return;
    void tick().then(() => {
      const el = navEl?.querySelector<HTMLElement>(
        `.res[data-hit-index="${activeIndex}"]`,
      );
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ block: "nearest" });
      }
    });
  });

  function onSearchKey(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      if (searchValue) {
        event.preventDefault();
        event.stopPropagation();
        onSearchClear?.();
      } else {
        (event.currentTarget as HTMLInputElement).blur();
      }
      return;
    }
    if (
      event.key === "Enter" &&
      search &&
      !search.pending &&
      search.total > 0
    ) {
      event.preventDefault();
      onSearchStep?.(event.shiftKey ? -1 : 1, true);
    }
  }

  function focusRow(id: string) {
    const item = items.find((entry) => entry.id === id);
    if (item) remember(item.sectionId, id);
    for (const row of navEl?.querySelectorAll<HTMLElement>(".tree-row") ?? []) {
      if (row.dataset.id === id) {
        row.focus();
        return;
      }
    }
  }

  /** The rename input takes focus with its text selected. */
  function focusRename(node: HTMLInputElement) {
    node.focus();
    node.select();
  }

  function onRenameKey(event: KeyboardEvent) {
    // The row keys (arrows, Enter, Space, F2) must not reach the row.
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      rename?.onCommit();
    }
  }

  let navEl = $state<HTMLElement | null>(null);
  let activeByRoot = $state<Record<string, string>>({});
  let fadeTop = $state(false);
  let fadeBottom = $state(false);
  const searchId = nextSearchId();

  function rowsIn(root: SidebarRoot): SidebarItem[] {
    if (!root.expanded) return [];
    return items.filter((item) => item.sectionId === root.id);
  }

  /** The flat rows of one root as nested branches, by level. */
  function branches(root: SidebarRoot): Branch[] {
    const top: Branch[] = [];
    const stack: Branch[] = [];
    for (const item of rowsIn(root)) {
      const branch: Branch = { item, kids: [] };
      while (
        stack.length > 0 &&
        stack[stack.length - 1].item.level >= item.level
      )
        stack.pop();
      (stack.length > 0 ? stack[stack.length - 1].kids : top).push(branch);
      stack.push(branch);
    }
    return top;
  }

  function tabFor(root: SidebarRoot, item: SidebarItem): number {
    const rows = rowsIn(root);
    const current = activeByRoot[root.id];
    const chosen = rows.find((row) => row.id === current) ?? rows[0];
    return chosen?.id === item.id ? 0 : -1;
  }

  function remember(rootId: string, itemId: string) {
    activeByRoot = { ...activeByRoot, [rootId]: itemId };
  }

  function eventInsideMenu(event: Event): boolean {
    const target = event.target;
    return (
      target instanceof Element &&
      target.closest(".tree-menu, .tree-rename") !== null
    );
  }

  function choose(item: SidebarItem) {
    if (item.kind === "note") onOpen(item.id);
    else if (onChoose) onChoose(item.id);
    else onToggle(item.id);
  }

  /** Right click on a row opens its menu, as the menu button would. */
  function openRowMenu(event: MouseEvent) {
    const row = event.currentTarget;
    if (!(row instanceof HTMLElement)) return;
    const trigger = row.querySelector<HTMLButtonElement>(".tree-menu button");
    if (!trigger) return;
    event.preventDefault();
    if (trigger.getAttribute("aria-expanded") !== "true") trigger.click();
  }

  async function onRowKey(
    event: KeyboardEvent,
    root: SidebarRoot,
    item: SidebarItem,
  ) {
    const rows = rowsIn(root);
    const index = rows.findIndex((row) => row.id === item.id);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next =
        event.key === "ArrowDown"
          ? rows[Math.min(rows.length - 1, index + 1)]
          : rows[Math.max(0, index - 1)];
      if (!next) return;
      const row = event.currentTarget;
      if (!(row instanceof HTMLElement)) return;
      remember(root.id, next.id);
      await tick();
      const tree = row.closest("[role='tree']");
      tree
        ?.querySelector<HTMLElement>(`[data-id="${CSS.escape(next.id)}"]`)
        ?.focus();
      return;
    }
    if (
      event.key === "ArrowRight" &&
      item.kind === "folder" &&
      !item.expanded
    ) {
      event.preventDefault();
      onToggle(item.id);
      return;
    }
    if (event.key === "ArrowLeft" && item.kind === "folder" && item.expanded) {
      event.preventDefault();
      onToggle(item.id);
      return;
    }
    if (
      event.key === "ContextMenu" ||
      (event.shiftKey && event.key === "F10")
    ) {
      const row = event.currentTarget;
      const trigger =
        row instanceof HTMLElement
          ? row.querySelector<HTMLButtonElement>(".tree-menu button")
          : null;
      if (trigger) {
        event.preventDefault();
        trigger.click();
      }
      return;
    }
    if (event.key === "F2" && item.renamable && onRename) {
      event.preventDefault();
      onRename(item.id);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(item);
    }
  }

  /** The body fades at an edge only while it can scroll that way (AC-10). */
  function watchFade(node: HTMLElement) {
    const update = () => {
      fadeTop = node.scrollTop > 1;
      fadeBottom = node.scrollTop + node.clientHeight < node.scrollHeight - 1;
    };
    update();
    node.addEventListener("scroll", update, { passive: true });
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(node);
    const content = new MutationObserver(update);
    content.observe(node, { childList: true, subtree: true });
    return () => {
      node.removeEventListener("scroll", update);
      observer?.disconnect();
      content.disconnect();
    };
  }
</script>

{#snippet row(root: SidebarRoot, item: SidebarItem)}
  <div
    class={[
      "tree-row",
      item.kind,
      { active: item.current, selected: item.selected },
    ]}
    role="treeitem"
    data-id={item.id}
    aria-level={item.level}
    aria-selected={item.current || item.selected ? "true" : "false"}
    aria-current={item.current ? "page" : undefined}
    aria-expanded={item.kind === "folder"
      ? item.expanded
        ? "true"
        : "false"
      : undefined}
    tabindex={tabFor(root, item)}
    style:--level={item.level}
    title={item.title ?? item.label}
    onclick={(event) => {
      if (eventInsideMenu(event)) return;
      remember(root.id, item.id);
      choose(item);
    }}
    ondblclick={(event) => {
      if (eventInsideMenu(event) || item.kind !== "note") return;
      onPin?.(item.id);
    }}
    oncontextmenu={openRowMenu}
    onkeydown={(event) => {
      if (eventInsideMenu(event)) return;
      void onRowKey(event, root, item);
    }}
  >
    <span class="tw">
      {#if item.kind === "folder"}
        <button
          type="button"
          class="twist-btn"
          tabindex="-1"
          aria-label={item.expanded ? collapseLabel : expandLabel}
          onclick={(event) => {
            event.stopPropagation();
            onToggle(item.id);
          }}
          onkeydown={(event) => event.stopPropagation()}
        >
          <Icon id="chevronRight" size="sm" />
        </button>
      {/if}
    </span>
    <span
      class={["kind", { colored: Boolean(item.iconColor) }]}
      style:--ic={item.iconColor ? `var(--ic-${item.iconColor})` : undefined}
    >
      <Icon
        id={item.icon ??
          (item.kind === "folder"
            ? item.expanded
              ? "openFolder"
              : "folder"
            : "note")}
        size="sm"
      />
    </span>
    {#if rename && rename.id === item.id}
      <span class="tree-rename">
        <input
          class="rename-input"
          type="text"
          aria-label={rename.label}
          aria-invalid={rename.error ? "true" : undefined}
          aria-describedby={rename.error ? `${searchId}-rename` : undefined}
          autocomplete="off"
          spellcheck="false"
          value={rename.value}
          {@attach focusRename}
          oninput={(event) => rename?.onInput(event.currentTarget.value)}
          onkeydown={onRenameKey}
          onblur={() => rename?.onCommit()}
        />
        {#if rename.error}
          <span class="rename-error" id="{searchId}-rename" role="alert">
            {rename.error}
          </span>
        {/if}
      </span>
    {:else}
      <span class="lbl">{item.label}</span>
    {/if}
    {#if item.unsaved}
      <span class="dirty" title={unsavedLabel}>
        <span class="visually-hidden">{unsavedLabel}</span>
      </span>
    {/if}
    {#if item.conflict}
      <span class="badge conflict" title={conflictLabel}>
        <Icon id="warning" size="sm" />
        <span class="visually-hidden">{conflictLabel}</span>
      </span>
    {/if}
    {#if item.count !== undefined}
      <span class="badge">{item.count}</span>
    {/if}
    {#if item.menu && item.menu.length > 0 && item.menuLabel}
      <span class="tree-menu">
        <Menu
          label={item.menuLabel}
          entries={item.menu}
          icon="more"
          tabindex={-1}
        />
      </span>
    {/if}
  </div>
{/snippet}

{#snippet branchList(root: SidebarRoot, list: Branch[])}
  {#each list as branch (branch.item.id)}
    {#if branch.item.kind === "folder"}
      <div class="grp" role="group">
        {@render row(root, branch.item)}
        {#if branch.item.expanded}
          <div class="kids" style:--level={branch.item.level}>
            {#if branch.kids.length > 0}
              {@render branchList(root, branch.kids)}
            {:else}
              <div
                class="empty-tree"
                style:padding-left="calc({branch.item.level} * 16px + 28px)"
              >
                {emptyFolderLabel}
              </div>
            {/if}
          </div>
        {/if}
      </div>
    {:else}
      {@render row(root, branch.item)}
    {/if}
  {/each}
{/snippet}

<nav class="sidebar" aria-label={navLabel} bind:this={navEl}>
  <div class="sb-head">
    <div class="brand">
      <span class="mark" aria-hidden="true">{mark}</span>
      <span class="name">{brandName}</span>
      <IconButton
        label={startLabel}
        icon="home"
        size="sm"
        pressed={startPressed}
        onclick={onStart}
      />
      <IconButton
        label={newLabel}
        shortcut={newShortcut}
        icon="plus"
        size="sm"
        onclick={onNew}
      />
      {#if onTogglePin}
        <button
          type="button"
          class="ibtn sm pin float-only"
          aria-label={pinLabel ?? ""}
          title={pinTip || pinLabel || ""}
          aria-pressed={pinned ? "true" : "false"}
          onclick={onTogglePin}
        >
          <Icon id={pinned ? "pin" : "pinOff"} size="sm" />
        </button>
      {/if}
    </div>
    <div class="sb-find" role="search">
      <div class="inbox">
        <span class="ic"><Icon id="search" size="sm" /></span>
        <label class="visually-hidden" for={searchId}>{searchLabel}</label>
        <input
          id={searchId}
          class="sidebar-search"
          type="text"
          role="searchbox"
          placeholder={searchLabel}
          title={searchLabel}
          autocomplete="off"
          spellcheck="false"
          disabled={searchDisabled}
          value={searchValue}
          onkeydown={onSearchKey}
          oninput={(event) => {
            if (searchDisabled) return;
            onSearch(event.currentTarget.value);
          }}
        />
        {#if !searchDisabled && searchValue}
          <button
            type="button"
            class="ibtn xs sb-clear"
            aria-label={searchClearLabel || searchLabel}
            title={searchClearLabel || searchLabel}
            onclick={() => onSearchClear?.()}
          >
            <Icon id="close" size="sm" />
          </button>
        {/if}
      </div>
    </div>
  </div>

  <div
    class={["sb-body", { "fade-top": fadeTop, "fade-bottom": fadeBottom }]}
    {@attach watchFade}
  >
    {#if search}
      <section class="sp-body" aria-busy={search.pending ? "true" : undefined}>
        <div class="sp-sum" aria-live="polite">
          {#if search.status}<span class="grow">{search.status}</span>{/if}
          {#if search.total > 0 && !search.pending}
            <button
              type="button"
              class="ibtn xs"
              aria-label={search.prevLabel}
              title={search.prevLabel}
              onclick={() => search.onPrev()}
            >
              <Icon id="chevronUp" size="sm" />
            </button>
            <button
              type="button"
              class="ibtn xs"
              aria-label={search.nextLabel}
              title={search.nextLabel}
              onclick={() => search.onNext()}
            >
              <Icon id="chevronDown" size="sm" />
            </button>
            <button
              type="button"
              class="ibtn xs"
              aria-label={search.toggleAllLabel}
              title={search.toggleAllLabel}
              onclick={() => search.onToggleAll()}
            >
              <Icon
                id={search.allCollapsed ? "chevronDown" : "chevronUp"}
                size="sm"
              />
            </button>
          {/if}
        </div>
        {#if search.groups.length > 0}
          <div class="sp-res" role="tree">
            {#each search.groups as group (group.path)}
              {@const open = !search.collapsed.includes(group.path)}
              <div
                class="sp-file"
                role="treeitem"
                aria-expanded={open}
                aria-selected="false"
              >
                <button
                  type="button"
                  class="fileh"
                  aria-expanded={open}
                  title={group.path}
                  onclick={() => search.onToggleGroup(group.path)}
                >
                  <span class={["tw", { closed: !open }]} aria-hidden="true">
                    <Icon id="chevronDown" size="sm" />
                  </span>
                  <span class="kind" aria-hidden="true">
                    <Icon id="note" size="sm" />
                  </span>
                  <span class="name">{group.name}</span>
                  {#if group.dir}
                    <span class="p">{group.dir}</span>
                  {/if}
                  <span class="cnt">{group.hits.length}</span>
                </button>
                {#if open}
                  <div class="sp-hits" role="group">
                    {#each group.hits as hit (hit.id)}
                      {@const active = hit.index === search.activeIndex}
                      <button
                        type="button"
                        class={["res", { cur: active }]}
                        data-hit-index={hit.index}
                        aria-current={active ? "true" : undefined}
                        title="{hit.path}:{hit.line}"
                        onclick={() => onHit?.(hit, false)}
                        ondblclick={() => onHit?.(hit, true)}
                      >
                        <span class="ln">{hit.line}</span>
                        <span class="tx">
                          {#each hit.segments as seg, segIndex (segIndex)}
                            {#if seg.hit}
                              <mark class={["hit", { cur: active }]}
                                >{seg.text}</mark
                              >
                            {:else}
                              {seg.text}
                            {/if}
                          {/each}
                        </span>
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </section>
    {:else}
      {#if noFolder}
        <section class="root">
          <div class="empty-tree">{noFolder.text}</div>
          <div class="no-folder-actions">
            <button
              type="button"
              class="btn secondary sm"
              onclick={noFolder.onOpen}
            >
              <Icon id="openFolder" size="sm" />
              <span class="one-line">{noFolder.openLabel}</span>
            </button>
          </div>
        </section>
      {/if}
      {#each roots as root (root.id)}
        <section class="root">
          <div class="root-row">
            <button
              type="button"
              class="root-btn"
              aria-expanded={root.expanded}
              title={root.title}
              onclick={() => root.onToggle()}
            >
              <span class="tw"><Icon id="chevronRight" size="sm" /></span>
              <span class="lbl">{root.name}</span>
              <span class="badge">{root.count}</span>
            </button>
            {#if (root.actions && root.actions.length > 0) || root.menu}
              <span class="root-act">
                {#each root.actions ?? [] as action (action.label)}
                  <button
                    type="button"
                    class="ibtn xs"
                    aria-label={action.label}
                    title={action.label}
                    disabled={action.disabled}
                    onclick={action.onclick}
                  >
                    <Icon id={action.icon} size="sm" />
                  </button>
                {/each}
                {#if root.menu}
                  <Menu
                    label={root.menu.label}
                    entries={root.menu.entries}
                    icon="more"
                  />
                {/if}
              </span>
            {/if}
          </div>
          {#if root.expanded}
            {@const list = branches(root)}
            <div class="tree" role="tree" aria-label={root.name}>
              {#if list.length > 0}
                {@render branchList(root, list)}
              {:else if root.empty}
                <div class="empty-tree">{root.empty}</div>
              {/if}
            </div>
          {/if}
        </section>
      {/each}
    {/if}
  </div>

  <div class="sb-foot">
    <IconButton
      label={settingsLabel}
      icon="settings"
      pressed={settingsPressed}
      onclick={onSettings}
    />
    <span class="grow"></span>
    <IconButton label={themeLabel} icon={themeIcon} onclick={onTheme} />
  </div>
</nav>
