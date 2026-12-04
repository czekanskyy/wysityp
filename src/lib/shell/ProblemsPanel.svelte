<script lang="ts">
  import { untrack } from "svelte";
  import type { RenderDiagnostic } from "../../bindings";
  import {
    PROBLEMS_DEFAULT,
    PROBLEMS_MIN,
    problemsHeightForKey,
    problemsMaxHeight,
  } from "../pageView";
  import { byteOffsetToUtf16 } from "../render";
  import { diagnosticApplies } from "../spans";
  import { caretFromOffset } from "../statusbar";
  import type { Session } from "../state/session.svelte";
  import Icon from "../ui/Icon.svelte";
  import IconButton from "../ui/IconButton.svelte";

  type ProblemRow = {
    diagnostic: RenderDiagnostic;
    severity: "error" | "warning";
    location: string;
    tooltip: string;
  };

  type ProblemGroup = {
    tabId: number;
    title: string;
    path: string;
    rows: ProblemRow[];
  };

  let {
    session,
    stageEl = null,
    onDraggingChange,
  }: {
    session: Session;
    stageEl?: HTMLElement | null;
    onDraggingChange?: (dragging: boolean) => void;
  } = $props();

  let panelEl = $state<HTMLElement | null>(null);
  let stageHeight = $state(0);
  let dragging = $state(false);
  let collapsed = $state<number[]>([]);

  const copy = $derived(session.problemsCopy);
  const counts = $derived(session.diagnosticCounts);
  const totalCount = $derived(counts.errors + counts.warnings);
  const shortcut = $derived(session.shortcutFor("toggle-problems"));

  function cssZoom(element: HTMLElement | null): number {
    if (!element) return 1;
    const zoom = (element as HTMLElement & { currentCSSZoom?: number })
      .currentCSSZoom;
    return typeof zoom === "number" && zoom > 0 ? zoom : 1;
  }

  function currentStageHeight(): number {
    if (stageEl && stageEl.clientHeight > 0) return stageEl.clientHeight;
    if (stageHeight > 0) return stageHeight;
    return typeof window !== "undefined" ? window.innerHeight : 720;
  }

  const maxHeight = $derived.by(() => {
    void session.uiSize;
    return problemsMaxHeight(currentStageHeight(), cssZoom(panelEl));
  });

  const groups = $derived.by<ProblemGroup[]>(() => {
    const out: ProblemGroup[] = [];
    for (const tab of session.tabs) {
      const entry = session.tabDiagnostics[tab.id];
      const list =
        entry !== undefined
          ? entry.diagnostics
          : tab.id === session.activeId
            ? session.diagnostics
            : [];
      if (list.length === 0) continue;
      const sentSource = entry?.sentSource ?? tab.text;
      const notePath = tab.kind === "template" ? "" : tab.key;
      const rows: ProblemRow[] = list.map((diagnostic) => {
        const inMain = diagnosticApplies(diagnostic.file, notePath);
        let location = diagnostic.file;
        if (inMain) {
          const offset = byteOffsetToUtf16(sentSource, diagnostic.start);
          const place = caretFromOffset(sentSource, offset);
          location = copy.caret(place.line, place.column);
        }
        const tooltip =
          diagnostic.hints.length > 0
            ? [diagnostic.message, ...diagnostic.hints].join("\n")
            : diagnostic.message;
        return {
          diagnostic,
          severity: diagnostic.severity === "error" ? "error" : "warning",
          location,
          tooltip,
        };
      });
      out.push({
        tabId: tab.id,
        title: session.tabLabel(tab),
        path: tab.kind === "template" ? "" : tab.key,
        rows,
      });
    }
    return out;
  });

  $effect(() => {
    void session.uiSize;
    const node = stageEl;
    if (!node) return;
    const updateHeight = () => {
      const h = node.clientHeight;
      if (h <= 0) return;
      stageHeight = h;
      untrack(() => {
        const z = cssZoom(panelEl);
        if (session.problemsHeight > problemsMaxHeight(h, z)) {
          session.setProblemsHeight(session.problemsHeight, h, z);
        }
      });
    };
    updateHeight();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateHeight);
    observer.observe(node);
    return () => observer.disconnect();
  });

  $effect(() => {
    return () => {
      if (dragging) document.body.style.cursor = "";
    };
  });

  function toggleGroup(tabId: number) {
    collapsed = collapsed.includes(tabId)
      ? collapsed.filter((id) => id !== tabId)
      : [...collapsed, tabId];
  }

  function startResize(event: PointerEvent) {
    if (event.button !== 0 || !panelEl) return;
    const handle = event.currentTarget;
    if (!(handle instanceof HTMLElement)) return;
    event.preventDefault();
    const zoom = cssZoom(panelEl);
    const startY = event.clientY;
    const startHeight = session.problemsHeight;
    const stageH = currentStageHeight();
    if (typeof handle.setPointerCapture === "function") {
      handle.setPointerCapture(event.pointerId);
    }
    dragging = true;
    onDraggingChange?.(true);
    document.body.style.cursor = "row-resize";
    const move = (next: PointerEvent) => {
      const delta = (startY - next.clientY) / zoom;
      session.setProblemsHeight(startHeight + delta, stageH, zoom);
    };
    const stop = () => {
      dragging = false;
      onDraggingChange?.(false);
      document.body.style.cursor = "";
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  }

  function resetHeight() {
    session.setProblemsHeight(
      PROBLEMS_DEFAULT,
      currentStageHeight(),
      cssZoom(panelEl),
    );
  }

  function resizeByKey(event: KeyboardEvent) {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const stageH = currentStageHeight();
    const zoom = cssZoom(panelEl);
    const next = problemsHeightForKey(
      event.key,
      session.problemsHeight,
      stageH,
      zoom,
    );
    if (next === null) return;
    event.preventDefault();
    session.setProblemsHeight(next, stageH, zoom);
  }
</script>

<section
  id="problems-panel"
  class="problems"
  aria-label={copy.title}
  inert={!session.problemsOpen}
  aria-hidden={!session.problemsOpen ? "true" : undefined}
  bind:this={panelEl}
>
  <!-- A focusable separator is an interactive widget (ARIA window splitter). -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class={["pb-resize", { drag: dragging }]}
    role="separator"
    tabindex={session.problemsOpen ? 0 : -1}
    aria-orientation="horizontal"
    aria-label={copy.resizeLabel}
    aria-valuenow={session.problemsHeight}
    aria-valuemin={PROBLEMS_MIN}
    aria-valuemax={maxHeight}
    title={copy.resizeTitle}
    onpointerdown={startResize}
    ondblclick={resetHeight}
    onkeydown={resizeByKey}
  ></div>

  <div class="pb-h">
    <span class="t">{copy.title}</span>
    <span
      class={[
        "cnt",
        {
          on: counts.errors > 0,
          warn: counts.errors === 0 && counts.warnings > 0,
        },
      ]}>{totalCount}</span
    >
    <span class="sc">{copy.scope(session.tabs.length)}</span>
    <span class="grow"></span>
    <IconButton
      icon="close"
      size="sm"
      label={copy.close}
      {shortcut}
      onclick={() => session.toggleProblems()}
    />
  </div>

  <div class="pb-list" role="tree" aria-label={copy.title}>
    {#if groups.length > 0}
      {#each groups as group (group.tabId)}
        {@const closed = collapsed.includes(group.tabId)}
        <div class={["pb-grp", { closed }]}>
          <button
            type="button"
            class="pb-file"
            role="treeitem"
            aria-expanded={!closed}
            aria-selected="false"
            onclick={() => toggleGroup(group.tabId)}
          >
            <Icon id="chevronDown" size="sm" />
            <Icon id="note" size="sm" />
            <span class="nm">{group.title}</span>
            {#if group.path}
              <span class="p">{group.path}</span>
            {/if}
            <span class="pb-n">{group.rows.length}</span>
          </button>
          {#if !closed}
            {#each group.rows as row, index (index)}
              <button
                type="button"
                class={["pb-row", row.severity]}
                role="treeitem"
                aria-selected="false"
                title={row.tooltip}
                onclick={() =>
                  void session.jumpToTabDiagnostic(group.tabId, row.diagnostic)}
              >
                <Icon
                  id={row.severity === "error" ? "error" : "warning"}
                  size="sm"
                />
                <span class="pb-msg">{row.diagnostic.message}</span>
                <span class="loc">{row.location}</span>
              </button>
            {/each}
          {/if}
        </div>
      {/each}
    {:else}
      <div class="pb-none">
        <Icon id="check" size="sm" />
        <span>{session.tabs.length > 0 ? copy.emptyOpen : copy.emptyNone}</span>
      </div>
    {/if}
  </div>
</section>
