<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { registerLayer } from "../layers";

  // The popover base (spec 0011, AC-33): a box that hangs from an anchor
  // button with an arrow. It follows the menu rules. Esc and a press outside
  // close it, arrow keys move between its controls, and focus goes back to
  // the opener. The caller owns `open` and sets it false in onClose.
  let {
    label,
    anchor,
    onClose,
    returnFocus = true,
    arrow = true,
    cls = "",
    children,
    foot,
  }: {
    label: string;
    anchor: HTMLElement | null;
    /** `restore` is true when the keyboard closed it, so focus goes back. */
    onClose: (restore: boolean) => void;
    returnFocus?: boolean;
    arrow?: boolean;
    cls?: string;
    children: Snippet;
    foot?: Snippet;
  } = $props();

  let popEl = $state<HTMLDivElement | null>(null);
  let topPx = $state(0);
  let leftPx = $state(0);
  let arrowPx = $state(0);
  let arrowShown = $state(true);
  let placed = $state(false);

  const FOCUSABLE =
    "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

  function cssZoom(element: HTMLElement): number {
    const zoom = (element as HTMLElement & { currentCSSZoom?: number })
      .currentCSSZoom;
    return typeof zoom === "number" && zoom > 0 ? zoom : 1;
  }

  function place() {
    if (!popEl || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = popEl.offsetWidth;
    const height = popEl.offsetHeight;
    const zoom = cssZoom(popEl);
    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    const boxW = width * zoom;
    const boxH = height * zoom;
    const centre = rect.left + rect.width / 2;
    const left = Math.max(12, Math.min(viewW - boxW - 12, centre - boxW / 2));
    let top = rect.bottom + 8;
    let below = true;
    if (top + boxH > viewH - 12 && rect.top - boxH - 8 > 12) {
      top = rect.top - boxH - 8;
      below = false;
    }
    top = Math.max(12, Math.min(top, viewH - boxH - 12));
    topPx = top / zoom;
    leftPx = left / zoom;
    arrowShown = arrow && below;
    arrowPx = Math.max(12, Math.min(width - 22, (centre - left) / zoom - 5));
    placed = true;
  }

  function close(restore: boolean) {
    if (restore && returnFocus) anchor?.focus();
    onClose(restore);
  }

  function onKey(event: KeyboardEvent) {
    if (!popEl) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.matches("input, textarea, select")
    ) {
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const items = [...popEl.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      event.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    }
  }

  function showInTopLayer(element: HTMLElement) {
    if (typeof element.showPopover !== "function") return;
    if (!element.hasAttribute("popover")) {
      element.setAttribute("popover", "manual");
    }
    if (!element.matches(":popover-open")) element.showPopover();
  }

  $effect(() => {
    if (!popEl || !anchor) return;
    const node = popEl;
    showInTopLayer(node);
    place();
    let alive = true;
    const opener = anchor;
    tick().then(() => {
      if (!alive || !popEl?.isConnected) return;
      const first =
        popEl.querySelector<HTMLElement>("[data-autofocus]") ??
        popEl.querySelector<HTMLElement>(FOCUSABLE);
      if (first && !popEl.contains(document.activeElement)) first.focus();
    });
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (popEl?.contains(target) || opener.contains(target)) return;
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
      if (
        typeof node.hidePopover === "function" &&
        node.matches(":popover-open")
      ) {
        node.hidePopover();
      }
    };
  });
</script>

<div
  class={["pop", cls]}
  role="dialog"
  aria-label={label}
  tabindex="-1"
  style:top="{topPx}px"
  style:left="{leftPx}px"
  style:visibility={placed ? "visible" : "hidden"}
  bind:this={popEl}
  onkeydown={onKey}
>
  {#if arrowShown}
    <span class="pop-arrow" style:left="{arrowPx}px" aria-hidden="true"></span>
  {/if}
  {@render children()}
  {#if foot}
    <div class="pop-foot">{@render foot()}</div>
  {/if}
</div>
