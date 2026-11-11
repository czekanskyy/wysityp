<script lang="ts">
  import { tick } from "svelte";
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
    onClose?: () => void;
  } = $props();

  let open = $state(false);
  let placed = $state(false);
  let topPx = $state(0);
  let leftPx = $state(0);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let menuEl = $state<HTMLDivElement | null>(null);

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

  function place() {
    if (!triggerEl || !menuEl) return;
    const trigger = triggerEl.getBoundingClientRect();
    const menu = menuEl.getBoundingClientRect();
    const rtl = getComputedStyle(triggerEl).direction === "rtl";
    let left = rtl ? trigger.right - menu.width : trigger.left;
    const pastEnd = rtl ? left < 8 : left + menu.width > window.innerWidth - 8;
    if (pastEnd)
      left = rtl ? trigger.left : Math.max(8, trigger.right - menu.width);
    const spaceBelow = window.innerHeight - trigger.bottom;
    const placeAbove = spaceBelow < menu.height && trigger.top > menu.height;
    const top = placeAbove
      ? Math.max(8, trigger.top - menu.height)
      : trigger.bottom;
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
    if (restore && returnFocus) triggerEl?.focus();
    if (wasOpen) onClose?.();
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
    if (!open || !menuEl || !triggerEl) return;
    place();
    // placed flips visibility on the next flush. A hidden item cannot take focus.
    let alive = true;
    tick().then(() => {
      if (!alive || !menuEl?.isConnected) return;
      const first = menuEl.querySelector<HTMLButtonElement>(
        "button.menu-item:not(:disabled)",
      );
      if (first && !menuEl.contains(document.activeElement)) first.focus();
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
</script>

<span class="menu-wrap">
  <button
    type="button"
    class={icon ? "ibtn xs" : compact ? "menu-trigger" : "btn ghost"}
    aria-haspopup="menu"
    aria-expanded={open}
    aria-label={icon ? label : undefined}
    title={label}
    {tabindex}
    bind:this={triggerEl}
    onclick={toggle}
  >
    {#if icon}
      <Icon id={icon} size="sm" />
    {:else}
      <span class="one-line">{label}</span>
      <Icon id="chevronDown" size="sm" />
    {/if}
  </button>
  {#if open}
    <div
      class={["menu", { wide }]}
      role="menu"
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
  {/if}
</span>
