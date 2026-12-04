<script lang="ts">
  import { registerLayer } from "../layers";
  import Button from "../ui/Button.svelte";
  import IconButton from "../ui/IconButton.svelte";
  import type { IconId } from "../ui/icons";
  import type { EditorSelectionRect } from "../editor";
  import type { FormatAction } from "../toolbarActions";

  export type SelectionToolbarCopy = {
    label: string;
    editSource: string;
    bold: string;
    italic: string;
    underline: string;
    highlight: string;
    code: string;
    inlineMath: string;
    link: string;
  };

  let {
    selection,
    copy,
    shortcutFor,
    onFormat,
    onEditSource,
    onClose,
  }: {
    selection: EditorSelectionRect;
    copy: SelectionToolbarCopy;
    shortcutFor: (actionId: string) => string[];
    onFormat: (action: FormatAction) => void;
    onEditSource: () => void;
    onClose: () => void;
  } = $props();

  let toolbarEl = $state<HTMLDivElement | null>(null);
  let leftPx = $state(0);
  let topPx = $state(0);
  let placed = $state(false);

  const buttons = $derived<
    readonly { action: FormatAction; icon: IconId; label: string }[]
  >([
    { action: "bold", icon: "bold", label: copy.bold },
    { action: "italic", icon: "italic", label: copy.italic },
    { action: "underline", icon: "underline", label: copy.underline },
    { action: "highlight", icon: "highlight", label: copy.highlight },
    { action: "code", icon: "code", label: copy.code },
    { action: "math-inline", icon: "inlineMath", label: copy.inlineMath },
    { action: "link", icon: "link", label: copy.link },
  ]);

  function cssZoom(element: HTMLElement): number {
    const zoom = (element as HTMLElement & { currentCSSZoom?: number })
      .currentCSSZoom;
    return typeof zoom === "number" && zoom > 0 ? zoom : 1;
  }

  function place() {
    if (!toolbarEl) return;
    const r = selection.rect;
    const tb = toolbarEl.getBoundingClientRect();
    const zoom = cssZoom(toolbarEl);
    const margin = 8;
    const centeredLeft = (r.left + r.right) / 2 - tb.width / 2;
    const clampedLeft = Math.max(
      margin,
      Math.min(window.innerWidth - tb.width - margin, centeredLeft),
    );
    const aboveTop = r.top - tb.height - margin;
    const chosenTop = aboveTop < margin ? r.bottom + margin : aboveTop;
    const clampedTop = Math.max(
      margin,
      Math.min(window.innerHeight - tb.height - margin, chosenTop),
    );
    leftPx = clampedLeft / zoom;
    topPx = clampedTop / zoom;
    placed = true;
  }

  function keepSelection(event: MouseEvent) {
    event.preventDefault();
  }

  $effect(() => {
    void selection;
    void copy;
    if (!toolbarEl) return;
    place();
  });

  $effect(() => {
    if (!toolbarEl) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (toolbarEl?.contains(target)) return;
      onClose();
    };
    const onResize = () => place();
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onResize);
    const unregister = registerLayer("menu", onClose);
    return () => {
      unregister();
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onResize);
    };
  });
</script>

<div
  class="float-tb"
  role="toolbar"
  aria-label={copy.label}
  tabindex="-1"
  style:left="{leftPx}px"
  style:top="{topPx}px"
  style:visibility={placed ? "visible" : "hidden"}
  bind:this={toolbarEl}
  onmousedown={keepSelection}
>
  {#each buttons as item (item.action)}
    <IconButton
      icon={item.icon}
      label={item.label}
      size="sm"
      shortcut={shortcutFor(`format:${item.action}`)}
      onclick={() => {
        onFormat(item.action);
        onClose();
      }}
    />
  {/each}
  <span class="float-sep" aria-hidden="true"></span>
  <Button
    variant="ghost"
    size="sm"
    icon="code"
    label={copy.editSource}
    onclick={onEditSource}
  />
</div>
