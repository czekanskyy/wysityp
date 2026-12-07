<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { registerLayer } from "../layers";
  import Icon from "./Icon.svelte";
  import Kbd from "./Kbd.svelte";
  import type { IconId } from "./icons";
  import type { MenuEntry, MenuHeader, MenuItem } from "./types";

  let {
    label,
    entries,
    compact = false,
    wide = false,
    returnFocus = true,
    icon,
    tabindex = 0,
    triggerClass,
    trigger,
    disabled = false,
    tip,
    at,
    menuClass,
    onClose,
  }: {
    label: string;
    entries: readonly MenuEntry[];
    compact?: boolean;
    wide?: boolean;
    returnFocus?: boolean;
    /** Draws the trigger as a small icon button with the label as its name. */
    icon?: IconId;
    tabindex?: number;
    /** Replaces the trigger's class (the toolbar's `.dd` and icon buttons). */
    triggerClass?: string;
    /** Replaces the trigger's content. */
    trigger?: Snippet;
    disabled?: boolean;
    /** The trigger's tooltip, when it differs from the label. */
    tip?: string;
    /**
     * Point mode: no trigger, and the menu opens at this window point while
     * it is set (a right click). The caller clears it in onClose. `null` is
     * point mode with no point yet; only an omitted prop draws the trigger.
     */
    at?: { x: number; y: number } | null;
    /** An extra class on the menu box (the toolbar's ⋯ menu scrolls). */
    menuClass?: string;
    onClose?: (restore: boolean) => void;
  } = $props();

  let open = $state(false);
  let placed = $state(false);
  let topPx = $state(0);
  let leftPx = $state(0);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let menuEl = $state<HTMLDivElement | null>(null);
  let hadLeadingDisabled = false;

  function isItem(entry: MenuEntry): entry is MenuItem {
    return entry.separator !== true && entry.header === undefined;
  }

  function isHeader(entry: MenuEntry): entry is MenuHeader {
    return entry.separator !== true && entry.header !== undefined;
  }

  // One icon column for the whole menu, so labels line up. A menu with no
  // icons and no checks keeps its labels flush left.
  const iconColumn = $derived(
    entries.some((entry) => isItem(entry) && entry.icon !== undefined),
  );
  const checkColumn = $derived(
    entries.some((entry) => isItem(entry) && entry.check !== undefined),
  );

  function canOpen(): boolean {
    return entries.some((entry) => isItem(entry) && !entry.disabled);
  }

  function cssZoom(element: HTMLElement): number {
    const zoom = (element as HTMLElement & { currentCSSZoom?: number })
      .currentCSSZoom;
    return typeof zoom === "number" && zoom > 0 ? zoom : 1;
  }

  // Point mode opens while the caller holds a point, and resets cleanly on null.
  $effect(() => {
    if (at) {
      open = true;
    } else if (at === null) {
      open = false;
      placed = false;
      hadLeadingDisabled = false;
    }
  });

  /**
   * A row menu sits under the sidebar body, which fades with a mask, and a
   * fixed box under a mask is cut at that box's edge (spec 0011, AC-13,
   * AC-33). The top layer is outside every ancestor's mask, clip and
   * transform, so the menu is always drawn whole.
   */
  function showInTopLayer(element: HTMLElement) {
    // A DOM without the Popover API (a test DOM) keeps the plain fixed box.
    // The attribute is set only where showPopover exists, because a popover
    // that is not open is display: none.
    if (typeof element.showPopover !== "function") return;
    if (!element.hasAttribute("popover")) {
      element.setAttribute("popover", "manual");
    }
    if (!element.matches(":popover-open")) element.showPopover();
  }

  function place() {
    if (!menuEl || (!triggerEl && !at)) return;
    const box = at
      ? { left: at.x, right: at.x, top: at.y, bottom: at.y }
      : triggerEl!.getBoundingClientRect();
    const menu = menuEl.getBoundingClientRect();
    const rtl = getComputedStyle(triggerEl ?? menuEl).direction === "rtl";
    let left = rtl ? box.right - menu.width : box.left;
    const pastEnd = rtl ? left < 8 : left + menu.width > window.innerWidth - 8;
    if (pastEnd) left = rtl ? box.left : Math.max(8, box.right - menu.width);
    left = Math.max(8, Math.min(window.innerWidth - menu.width - 8, left));
    const spaceBelow = window.innerHeight - box.bottom;
    const placeAbove = spaceBelow < menu.height && box.top > menu.height;
    const rawTop = placeAbove ? box.top - menu.height : box.bottom;
    const top = Math.max(
      8,
      Math.min(window.innerHeight - menu.height - 8, rawTop),
    );
    // UI size zooms the chrome, and a fixed box inside a zoomed parent has
    // its top and left zoomed too, so convert back from screen pixels.
    const zoom = cssZoom(menuEl);
    topPx = top / zoom;
    leftPx = left / zoom;
    placed = true;
  }

  function close(restore: boolean) {
    const wasOpen = open;
    open = false;
    placed = false;
    hadLeadingDisabled = false;
    if (restore && returnFocus) triggerEl?.focus();
    if (wasOpen) onClose?.(restore);
  }

  function toggle() {
    if (open) {
      close(true);
      return;
    }
    if (!canOpen()) return;
    open = true;
  }

  function run(entry: MenuItem) {
    if (entry.disabled) return;
    entry.onclick();
    close(true);
  }

  function onMenuKey(event: KeyboardEvent) {
    if (!menuEl) return;
    const items = [
      ...menuEl.querySelectorAll<HTMLButtonElement>(
        "button.menu-item:not(:disabled)",
      ),
    ];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length === 0) return;
      const next =
        event.key === "ArrowDown"
          ? items[(index + 1) % items.length]
          : items[(index - 1 + items.length) % items.length];
      next?.focus();
      return;
    }
    // Esc closes through the layer registry (spec 0011, AC-41).
    if (event.key === "Tab") {
      event.preventDefault();
      close(true);
    }
  }

  $effect(() => {
    if (!open || !menuEl || (!triggerEl && !at)) return;
    showInTopLayer(menuEl);
    place();
    // placed flips visibility on the next flush. A hidden item cannot take focus.
    let alive = true;
    tick().then(() => {
      if (!alive || !menuEl?.isConnected) return;
      const first = menuEl.querySelector<HTMLButtonElement>(
        "button.menu-item:not(:disabled)",
      );
      if (first && !menuEl.contains(document.activeElement)) first.focus();
      else if (!first && !menuEl.contains(document.activeElement)) {
        menuEl.focus();
      }
    });

    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (triggerEl?.contains(target) || menuEl?.contains(target)) return;
      close(false);
    };
    const onResize = () => place();
    document.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("resize", onResize);
    const unregister = registerLayer("menu", () => close(true));
    return () => {
      alive = false;
      unregister();
      document.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("resize", onResize);
    };
  });

  // Re-clamp placement when async entries arrive (e.g. spell suggestions) and
  // move focus onto the first enabled suggestion when leaving a loading state.
  $effect(() => {
    void entries;
    if (!open || !menuEl || (!triggerEl && !at)) return;
    const firstEntry = entries[0];
    const firstDisabled = Boolean(
      firstEntry && isItem(firstEntry) && firstEntry.disabled,
    );
    const firstEnabled = Boolean(
      firstEntry && isItem(firstEntry) && !firstEntry.disabled,
    );
    const leavingLoading = hadLeadingDisabled && firstEnabled;
    hadLeadingDisabled = firstDisabled;
    let alive = true;
    tick().then(() => {
      if (!alive || !menuEl?.isConnected || !open) return;
      place();
      if (leavingLoading) {
        const first = menuEl.querySelector<HTMLButtonElement>(
          "button.menu-item:not(:disabled)",
        );
        const active = document.activeElement;
        const onMenuOrFallback =
          !active ||
          active === document.body ||
          active === menuEl ||
          (menuEl.contains(active) && active !== first);
        if (first && onMenuOrFallback) first.focus();
      }
    });
    return () => {
      alive = false;
    };
  });
</script>

{#snippet menuBox()}
  <div
    class={["menu", menuClass, { wide }]}
    role="menu"
    aria-label={label}
    tabindex="-1"
    style:top="{topPx}px"
    style:left="{leftPx}px"
    style:visibility={placed ? "visible" : "hidden"}
    bind:this={menuEl}
    onkeydown={onMenuKey}
  >
    {#each entries as entry, index (index)}
      {#if isItem(entry)}
        <button
          type="button"
          class="menu-item"
          class:danger={entry.danger}
          role={entry.check === undefined ? "menuitem" : "menuitemcheckbox"}
          aria-checked={entry.check === undefined
            ? undefined
            : entry.check
              ? "true"
              : "false"}
          title={entry.label}
          disabled={entry.disabled}
          aria-disabled={entry.disabled ? "true" : undefined}
          onclick={() => run(entry)}
        >
          {#if checkColumn}
            <span class="menu-check" aria-hidden="true">
              {#if entry.check}<Icon id="check" size="sm" />{/if}
            </span>
          {/if}
          {#if iconColumn}
            <span class="menu-ic" aria-hidden="true">
              {#if entry.icon}<Icon id={entry.icon} size="sm" />{/if}
            </span>
          {/if}
          <span class="one-line">{entry.label}</span>
          {#if entry.shortcut?.length}
            <Kbd keys={entry.shortcut} />
          {/if}
        </button>
      {:else if isHeader(entry)}
        <div class="menu-head" role="presentation">{entry.header}</div>
      {:else}
        <div class="menu-sep" role="separator"></div>
      {/if}
    {/each}
  </div>
{/snippet}

{#if at === undefined}
  <span class="menu-wrap">
    <button
      type="button"
      class={triggerClass ??
        (icon ? "ibtn xs" : compact ? "menu-trigger" : "btn ghost")}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={icon || trigger ? label : undefined}
      title={tip ?? label}
      {disabled}
      {tabindex}
      bind:this={triggerEl}
      onclick={toggle}
    >
      {#if trigger}
        {@render trigger()}
      {:else if icon}
        <Icon id={icon} size="sm" />
      {:else}
        <span class="one-line">{label}</span>
        <Icon id="chevronDown" size="sm" />
      {/if}
    </button>
    {#if open}
      {@render menuBox()}
    {/if}
  </span>
{:else if open}
  {@render menuBox()}
{/if}
