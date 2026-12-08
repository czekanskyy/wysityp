<script lang="ts">
  import Icon from "../ui/Icon.svelte";
  import IconButton from "../ui/IconButton.svelte";
  import Menu from "../ui/Menu.svelte";
  import type { MenuEntry } from "../ui/types";
  import { ZOOM_PRESETS, type PageFit, type PageOutside } from "../pageView";

  export type PageViewBarCopy = {
    toolbarLabel: string;
    fitWidth: string;
    fitPage: string;
    zoomIn: string;
    zoomOut: string;
    zoomMenu: string;
    outside: string;
    round: string;
    pageOf: (current: number, total: number) => string;
  };

  let {
    copy,
    fit,
    zoom,
    outside,
    round,
    currentPage,
    totalPages,
    onFitWidth,
    onFitPage,
    onZoomIn,
    onZoomOut,
    onSelectZoom,
    onToggleOutside,
    onToggleRound,
    onMenuClose,
    pinned = false,
    pinLabel = "",
    pinTip = "",
    onTogglePin,
  }: {
    copy: PageViewBarCopy;
    fit: PageFit;
    zoom: number;
    outside: PageOutside;
    round: boolean;
    currentPage: number;
    totalPages: number;
    onFitWidth: () => void;
    onFitPage: () => void;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onSelectZoom: (zoom: number) => void;
    onToggleOutside: () => void;
    onToggleRound: () => void;
    onMenuClose?: () => void;
    pinned?: boolean;
    pinLabel?: string;
    pinTip?: string;
    onTogglePin?: () => void;
  } = $props();

  const zoomPercent = $derived(Math.round(zoom * 100));
  const pageOfText = $derived(copy.pageOf(currentPage, totalPages));

  const zoomEntries = $derived<MenuEntry[]>([
    { header: copy.zoomMenu },
    ...ZOOM_PRESETS.map((preset): MenuEntry => ({
      label: `${preset}%`,
      check: fit === null && zoomPercent === preset,
      onclick: () => onSelectZoom(preset / 100),
    })),
    { separator: true },
    {
      icon: "fitWidth",
      label: copy.fitWidth,
      check: fit === "width",
      onclick: onFitWidth,
    },
    {
      icon: "fitPage",
      label: copy.fitPage,
      check: fit === "page",
      onclick: onFitPage,
    },
  ]);

  function keepFocus(event: MouseEvent) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("button")) event.preventDefault();
  }
</script>

<div
  class="vtb"
  role="toolbar"
  aria-orientation="vertical"
  aria-label={copy.toolbarLabel}
  tabindex="-1"
  onmousedown={keepFocus}
>
  <IconButton
    icon="fitWidth"
    label={copy.fitWidth}
    size="sm"
    pressed={fit === "width"}
    onclick={onFitWidth}
  />
  <IconButton
    icon="fitPage"
    label={copy.fitPage}
    size="sm"
    pressed={fit === "page"}
    onclick={onFitPage}
  />
  <span class="vtb-sep" aria-hidden="true"></span>
  <IconButton icon="plus" label={copy.zoomIn} size="sm" onclick={onZoomIn} />
  <Menu
    label={copy.zoomMenu}
    entries={zoomEntries}
    triggerClass="vtb-pct"
    tip={copy.zoomMenu}
    returnFocus={false}
    onClose={onMenuClose}
  >
    {#snippet trigger()}
      {zoomPercent}%
    {/snippet}
  </Menu>
  <IconButton icon="minus" label={copy.zoomOut} size="sm" onclick={onZoomOut} />
  <span class="vtb-sep" aria-hidden="true"></span>
  <IconButton
    icon="surround"
    label={copy.outside}
    size="sm"
    pressed={outside === "page"}
    onclick={onToggleOutside}
  />
  <IconButton
    icon="corner"
    label={copy.round}
    size="sm"
    pressed={round}
    onclick={onToggleRound}
  />
  <span class="vtb-pg" title={pageOfText} aria-label={pageOfText}>
    <span class="n" aria-hidden="true">{currentPage}</span>
    <span class="d" aria-hidden="true">{totalPages}</span>
  </span>
  {#if onTogglePin}
    <span class="vtb-sep float-only" aria-hidden="true"></span>
    <button
      type="button"
      class="ibtn sm pin float-only"
      aria-label={pinLabel}
      title={pinTip || pinLabel}
      aria-pressed={pinned ? "true" : "false"}
      onclick={onTogglePin}
    >
      <Icon id={pinned ? "pin" : "pinOff"} size="sm" />
    </button>
  {/if}
</div>
