<script lang="ts">
  import { untrack } from "svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import Menu from "../ui/Menu.svelte";
  import type { MenuEntry } from "../ui/types";
  import { preserveReplacementCase } from "../spell";
  import {
    FIT_PAD,
    PAGE_H,
    PG_PAD,
    SPLIT_DEFAULT,
    closestPageIndex,
    computePageZoom,
    pageCountForHeight,
    pageIndexForScroll,
    splitBounds,
    splitRatioForKey,
  } from "../pageView";
  import { fileName } from "../tabs";
  import { FLOAT_HIDE_DELAY_MS, isNearRightEdge } from "../floatLayout";
  import EditorToolbar from "./EditorToolbar.svelte";
  import ErrorBox from "./ErrorBox.svelte";
  import PageViewBar from "./PageViewBar.svelte";
  import ProblemsPanel from "./ProblemsPanel.svelte";
  import SelectionToolbar from "./SelectionToolbar.svelte";
  import StatusBar from "./StatusBar.svelte";
  import TabStrip from "./TabStrip.svelte";
  import TopBar from "./TopBar.svelte";
  import type { Session } from "../state/session.svelte";

  let { session }: { session: Session } = $props();
  const copy = $derived(session.tabsCopy);
  const pvCopy = $derived(session.pageViewCopy);
  const spellCopy = $derived(session.spellMenuCopy);

  const spellMenuEntries = $derived.by<MenuEntry[]>(() => {
    const menu = session.spellMenu;
    if (!menu) return [];
    const items: MenuEntry[] = [];
    if (menu.loading) {
      items.push({
        label: spellCopy.loading,
        disabled: true,
        onclick: () => {},
      });
    } else if (menu.suggestions.length > 0) {
      for (const suggestion of menu.suggestions) {
        items.push({
          label: preserveReplacementCase(menu.word, suggestion),
          onclick: () => session.applySpellSuggestion(suggestion),
        });
      }
    } else {
      items.push({
        label: spellCopy.noSuggestions,
        disabled: true,
        onclick: () => {},
      });
    }
    items.push({ separator: true });
    items.push({
      label: spellCopy.addToDictionary,
      icon: "plus",
      onclick: () => void session.addSpellWord(menu.word),
    });
    items.push({
      label: spellCopy.ignoreInSession,
      icon: "close",
      onclick: () => session.ignoreSpellWord(menu.word),
    });
    return items;
  });

  let fading = $state(false);
  let seenTab: number | null = null;
  let stageEl = $state<HTMLDivElement | null>(null);
  let editorEl = $state<HTMLDivElement | null>(null);
  let railEl = $state<HTMLDivElement | null>(null);
  let editorHostEl = $state<HTMLDivElement | null>(null);
  let srcSlotEl = $state<HTMLDivElement | null>(null);
  let pageSlotEl = $state<HTMLDivElement | null>(null);
  let pageSheetEl = $state<HTMLDivElement | null>(null);
  let pgScrollEl = $state<HTMLDivElement | null>(null);
  let pgPagesEl = $state<HTMLDivElement | null>(null);
  let editorWidth = $state(0);
  let scrollWidth = $state(0);
  let scrollHeight = $state(0);
  let sheetHeight = $state(0);
  let currentPage = $state(1);
  let resizing = $state(false);
  let problemsDragging = $state(false);

  // Focus & scroll preservation across view switches and zoom changes.
  let pendingFocusRestore = false;
  let lastAppliedZoom = 0;
  let lastViewMode = "";
  let pendingScrollRel = 0;

  const viewAttr = $derived(
    session.viewMode === "rendered" ? "page" : session.viewMode,
  );
  const splitLimits = $derived(splitBounds(editorWidth));
  const splitNow = $derived(Math.round(session.splitRatio * 100));
  const splitMin = $derived(Math.round(splitLimits.min * 100));
  const splitMax = $derived(Math.round(splitLimits.max * 100));

  const activeZoomState = $derived(session.activePageView);
  const effectiveZoom = $derived(
    computePageZoom(activeZoomState, scrollWidth, scrollHeight),
  );
  const totalPages = $derived(
    session.viewMode === "rendered"
      ? pageCountForHeight(sheetHeight, effectiveZoom)
      : Math.max(1, session.pageUrls.length),
  );
  const shownPage = $derived(Math.min(totalPages, Math.max(1, currentPage)));
  const isSplitSlide = $derived(
    session.viewMode === "split" && activeZoomState.fit === "page",
  );
  const isPageFitOne = $derived(
    session.viewMode === "rendered" &&
      activeZoomState.fit === "page" &&
      totalPages === 1,
  );
  const slideGap = $derived(
    isSplitSlide && scrollHeight > 0
      ? Math.max(2 * FIT_PAD, scrollHeight - PAGE_H * effectiveZoom)
      : null,
  );
  const pageBreakOffsets = $derived(
    session.viewMode === "rendered" && totalPages > 1
      ? Array.from({ length: totalPages - 1 }, (_, index) => index + 1)
      : [],
  );

  function cssZoom(element: HTMLElement): number {
    const zoom = (element as HTMLElement & { currentCSSZoom?: number })
      .currentCSSZoom;
    return typeof zoom === "number" && zoom > 0 ? zoom : 1;
  }

  function currentEditorWidth(): number {
    if (editorEl) {
      const zoom = cssZoom(editorEl);
      const w =
        editorEl.clientWidth || editorEl.getBoundingClientRect().width / zoom;
      if (w > 0) return w;
    }
    return editorWidth > 0 ? editorWidth : 1000;
  }

  // Capture focus before Svelte hides the old host container on view switch.
  $effect.pre(() => {
    void session.viewMode;
    if (editorHostEl && editorHostEl.contains(document.activeElement)) {
      pendingFocusRestore = true;
    }
  });

  // Reparent the single persistent .editor-host node between .pane-src and .pg-sheet.
  function reparentEditor(node: HTMLDivElement): void {
    const target = session.viewMode === "rendered" ? pageSlotEl : srcSlotEl;
    if (!target) return;
    if (node.parentElement !== target) {
      const hadFocus =
        pendingFocusRestore || node.contains(document.activeElement);
      pendingFocusRestore = false;
      target.appendChild(node);
      untrack(() => {
        session.editor?.requestMeasure();
        if (hadFocus) session.editor?.focus();
      });
    } else {
      pendingFocusRestore = false;
    }
  }

  // Preserve relative vertical scroll position across zoom changes within the same view.
  $effect.pre(() => {
    const z = effectiveZoom;
    const mode = session.viewMode;
    const sc = pgScrollEl;
    if (lastViewMode !== "" && lastViewMode !== mode) {
      pendingScrollRel = 0;
      return;
    }
    if (sc && lastAppliedZoom > 0 && Math.abs(lastAppliedZoom - z) > 0.001) {
      pendingScrollRel =
        sc.scrollHeight > sc.clientHeight ? sc.scrollTop / sc.scrollHeight : 0;
    }
  });

  $effect(() => {
    const z = effectiveZoom;
    const mode = session.viewMode;
    const sc = pgScrollEl;
    const isPage = mode === "rendered";
    if (
      lastViewMode === mode &&
      sc &&
      lastAppliedZoom > 0 &&
      Math.abs(lastAppliedZoom - z) > 0.001
    ) {
      if (pendingScrollRel > 0) {
        sc.scrollTop = pendingScrollRel * sc.scrollHeight;
      }
      pendingScrollRel = 0;
      if (isPage) {
        untrack(() => session.editor?.requestMeasure());
      }
    } else if (lastViewMode !== mode) {
      pendingScrollRel = 0;
    }
    lastViewMode = mode;
    lastAppliedZoom = z;
  });

  function updatePageNumber() {
    const sc = pgScrollEl;
    if (!sc || session.viewMode === "source") return;
    if (session.viewMode === "rendered") {
      const top = pageSheetEl
        ? pageSheetEl.getBoundingClientRect().top -
          sc.getBoundingClientRect().top +
          sc.scrollTop
        : PG_PAD;
      currentPage = pageIndexForScroll(
        sc.scrollTop,
        sc.clientHeight,
        top,
        effectiveZoom,
        totalPages,
      );
      return;
    }
    if (!pgPagesEl) return;
    const sheets = [
      ...pgPagesEl.querySelectorAll<HTMLElement>(".pg-sheet-svg"),
    ];
    if (sheets.length === 0) {
      currentPage = 1;
      return;
    }
    const scRect = sc.getBoundingClientRect();
    const rects = sheets.map((sheet) => {
      const rect = sheet.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    });
    currentPage = closestPageIndex(rects, scRect.top + scRect.height / 2);
  }

  $effect(() => {
    const node = editorEl;
    if (!node) return;
    const updateWidth = () => {
      const w = node.clientWidth;
      if (w <= 0) return;
      editorWidth = w;
      untrack(() => {
        if (session.viewMode === "split") {
          session.setSplitRatio(session.splitRatio, w);
        }
      });
    };
    updateWidth();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(node);
    return () => observer.disconnect();
  });

  $effect(() => {
    if (session.viewMode !== "split" || editorWidth <= 0) return;
    untrack(() => session.setSplitRatio(session.splitRatio, editorWidth));
  });

  // Track .pg-scroll dimensions, scroll-based page counter, and Ctrl+Wheel zoom.
  $effect(() => {
    const sc = pgScrollEl;
    if (!sc) return;
    const updateSize = () => {
      scrollWidth = sc.clientWidth;
      scrollHeight = sc.clientHeight;
      updatePageNumber();
    };
    updateSize();
    let frame = 0;
    const onScroll = () => {
      if (session.selectionToolbar !== null) {
        session.dismissSelectionToolbar();
      }
      session.closeSpellMenu?.(false);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        updatePageNumber();
        if (session.viewMode === "rendered") {
          session.editor?.requestMeasure();
        }
      });
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      session.stepPageZoom(effectiveZoom, event.deltaY < 0 ? 1 : -1);
    };
    sc.addEventListener("scroll", onScroll, { passive: true });
    sc.addEventListener("wheel", onWheel, { passive: false });
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updateSize);
      observer.observe(sc);
    }
    return () => {
      cancelAnimationFrame(frame);
      sc.removeEventListener("scroll", onScroll);
      sc.removeEventListener("wheel", onWheel);
      observer?.disconnect();
    };
  });

  // Track .pg-sheet-live height in page view for total page count and break guides.
  $effect(() => {
    const sheet = pageSheetEl;
    if (!sheet) return;
    const updateSheet = () => {
      if (session.viewMode !== "rendered") return;
      sheetHeight = sheet.scrollHeight;
      updatePageNumber();
    };
    updateSheet();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateSheet);
    observer.observe(sheet);
    return () => observer.disconnect();
  });

  // Recompute page counter and sheet height after view, zoom, tab, or render updates.
  $effect(() => {
    void session.viewMode;
    void session.activeId;
    void session.pageUrls;
    void effectiveZoom;
    void totalPages;
    const frame = requestAnimationFrame(() => {
      if (session.viewMode === "rendered" && pageSheetEl) {
        sheetHeight = pageSheetEl.scrollHeight;
      }
      updatePageNumber();
    });
    return () => cancelAnimationFrame(frame);
  });

  $effect(() => {
    return () => {
      if (resizing) document.body.style.cursor = "";
    };
  });

  function startSplitResize(event: PointerEvent) {
    if (event.button !== 0 || !editorEl) return;
    const handle = event.currentTarget;
    if (!(handle instanceof HTMLElement)) return;
    event.preventDefault();
    const zoom = cssZoom(editorEl);
    const widthPx = currentEditorWidth();
    const startX = event.clientX;
    const startRatio = session.splitRatio;
    if (typeof handle.setPointerCapture === "function") {
      handle.setPointerCapture(event.pointerId);
    }
    resizing = true;
    document.body.style.cursor = "col-resize";
    const move = (next: PointerEvent) => {
      const delta = (next.clientX - startX) / zoom;
      session.setSplitRatio(startRatio + delta / widthPx, widthPx);
    };
    const stop = () => {
      resizing = false;
      document.body.style.cursor = "";
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  }

  function resetSplit() {
    session.setSplitRatio(SPLIT_DEFAULT, currentEditorWidth());
  }

  function resizeSplitByKey(event: KeyboardEvent) {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const widthPx = currentEditorWidth();
    const next = splitRatioForKey(event.key, session.splitRatio, widthPx);
    if (next === null) return;
    event.preventDefault();
    session.setSplitRatio(next, widthPx);
  }

  function onPageSheetClick(event: MouseEvent) {
    if (event.button !== 0 || session.viewMode !== "rendered" || !pageSheetEl) {
      return;
    }
    const content = pageSheetEl.querySelector<HTMLElement>(".cm-content");
    if (!content) return;
    const rect = content.getBoundingClientRect();
    if (event.clientY > rect.bottom) {
      session.editor?.focusAtEnd();
    }
  }

  $effect(() => {
    const id = session.activeId;
    if (seenTab === null) {
      seenTab = id;
      return;
    }
    if (id === seenTab) return;
    seenTab = id;
    fading = false;
    const frame = requestAnimationFrame(() => {
      fading = true;
    });
    return () => cancelAnimationFrame(frame);
  });

  // Float mode: reveal unpinned page view bar when pointer nears the right preview edge (spec 0020 AC-6).
  $effect(() => {
    if (
      session.uiStyle !== "float" ||
      !session.vtbAutohide ||
      session.viewMode === "source"
    ) {
      session.setFloatShow("vtb", false);
      return;
    }
    const ed = editorEl;
    const rail = railEl;
    if (!ed) return;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    const clearHide = () => {
      if (hideTimer !== null) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
    };
    const showVtb = (on: boolean) => {
      clearHide();
      if (on) {
        session.setFloatShow("vtb", true);
        return;
      }
      if (!session.floatShowVtb) return;
      hideTimer = setTimeout(() => {
        hideTimer = null;
        if (
          rail?.querySelector('[aria-haspopup][aria-expanded="true"]') !== null
        ) {
          showVtb(false);
          return;
        }
        session.setFloatShow("vtb", false);
      }, FLOAT_HIDE_DELAY_MS);
    };
    const onMove = (event: MouseEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (target && rail?.contains(target)) {
        showVtb(true);
        return;
      }
      const pane = ed.querySelector<HTMLElement>(".pane-page") ?? ed;
      const rect = pane.getBoundingClientRect();
      showVtb(isNearRightEdge(event.clientX, rect));
    };
    const onEnterRail = () => showVtb(true);
    const onLeave = () => showVtb(false);
    ed.addEventListener("mousemove", onMove);
    ed.addEventListener("mouseleave", onLeave);
    rail?.addEventListener("mouseenter", onEnterRail);
    rail?.addEventListener("mouseleave", onLeave);
    return () => {
      clearHide();
      session.setFloatShow("vtb", false);
      ed.removeEventListener("mousemove", onMove);
      ed.removeEventListener("mouseleave", onLeave);
      rail?.removeEventListener("mouseenter", onEnterRail);
      rail?.removeEventListener("mouseleave", onLeave);
    };
  });
</script>

<div class={["stage-body", { "tab-switch": fading }]} bind:this={stageEl}>
  <header class="top">
    <TabStrip {session} />

    {#if session.active}
      <TopBar {session} tab={session.active} />
    {/if}
    <EditorToolbar {session} />
  </header>

  <div class="mid">
    <div class="note-frame">
      {#if session.active?.conflict}
        <section class="banner" role="alert">
          <span class="ic"><Icon id="warning" /></span>
          <div>
            <b>{copy.conflictTitle}</b>
            {session.conflictText(fileName(session.active.key))}
            {#if session.active.reloadArmed}
              {session.labels.reloadWarning}
            {/if}
          </div>
          <div class="act">
            {#if session.active.reloadArmed}
              <Button
                variant="danger"
                size="sm"
                label={session.labels.reloadConfirm}
                onclick={() => void session.reloadFromDisk()}
              />
              <Button
                variant="ghost"
                size="sm"
                label={session.labels.cancel}
                onclick={() => session.cancelReload()}
              />
            {:else}
              <Button
                variant="secondary"
                size="sm"
                label={copy.reload}
                onclick={() => session.requestReload()}
              />
              <Button
                variant="primary"
                size="sm"
                label={copy.overwrite}
                onclick={() => void session.overwriteFromEditor()}
              />
            {/if}
          </div>
        </section>
      {:else if session.active?.saveFailed}
        <section class="banner danger" role="alert">
          <span class="ic"><Icon id="error" /></span>
          <div>
            <b>{copy.failedTitle}</b>
            {session.labels.saveFailedBody}
          </div>
          <div class="act">
            <Button
              variant="secondary"
              size="sm"
              label={copy.saveAs}
              onclick={() => void session.saveAs()}
            />
            <Button
              variant="primary"
              size="sm"
              label={copy.retry}
              onclick={() => void session.retrySave(session.active!.id)}
            />
            <Button
              variant="ghost"
              size="sm"
              label={session.labels.leaveWithoutSaving}
              onclick={() => session.leaveWithoutSaving()}
            />
          </div>
        </section>
      {:else if session.active && session.looseNotice}
        <section class="banner quiet">
          <span class="ic"><Icon id="info" /></span>
          <div>
            <b>{copy.looseNoticeTitle}</b>
            {session.looseText(session.active.key)}
          </div>
          <div class="act">
            <Button
              variant="ghost"
              size="sm"
              label={copy.looseOk}
              onclick={() => session.dismissLooseNotice()}
            />
          </div>
        </section>
      {/if}

      <div
        class={["editor", { resizing }]}
        data-view={viewAttr}
        data-page={session.pageColor}
        data-out={session.pageView.outside}
        data-round={session.pageView.round ? "1" : "0"}
        data-pages={totalPages > 1 ? "many" : "one"}
        data-slide={isSplitSlide ? "1" : "0"}
        data-fit-one={isPageFitOne ? "1" : undefined}
        style:--split="{session.splitRatio * 100}%"
        bind:this={editorEl}
      >
        <section
          class="pane pane-src"
          aria-label={session.labels.editor}
          inert={session.viewMode === "rendered"}
        >
          <h2 class="visually-hidden">{session.labels.editor}</h2>
          <div class="pane-src-host" bind:this={srcSlotEl}>
            <div
              class="editor-host"
              bind:this={editorHostEl}
              {@attach session.attachEditor}
              {@attach reparentEditor}
            ></div>
          </div>
        </section>
        <!-- A focusable separator is an interactive widget (ARIA window splitter). -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
        <div
          class={["ed-gutter", { drag: resizing }]}
          role="separator"
          tabindex={session.viewMode === "split" ? 0 : -1}
          aria-orientation="vertical"
          aria-label={pvCopy.splitResizeLabel}
          aria-valuenow={splitNow}
          aria-valuemin={splitMin}
          aria-valuemax={splitMax}
          title={pvCopy.splitResizeTitle}
          onpointerdown={startSplitResize}
          ondblclick={resetSplit}
          onkeydown={resizeSplitByKey}
        ></div>
        <section
          class="pane pane-page"
          style:--pz={effectiveZoom.toFixed(4)}
          aria-label={session.viewMode === "rendered"
            ? session.labels.editor
            : session.labels.preview}
          inert={session.viewMode === "source"}
        >
          <div
            class="pg-scroll"
            style:padding={slideGap !== null
              ? `${slideGap / 2}px ${FIT_PAD}px`
              : undefined}
            bind:this={pgScrollEl}
          >
            <div
              class="pg-pages"
              style:gap={slideGap !== null ? `${slideGap}px` : undefined}
              bind:this={pgPagesEl}
            >
              {#if session.viewMode === "split"}
                {#if session.pageUrls.length > 0}
                  {#each session.pageUrls as pageUrl, index (index)}
                    <div class="pg-sheet pg-sheet-svg">
                      <img src={pageUrl} alt="" />
                    </div>
                  {/each}
                {:else}
                  <div
                    class="pg-sheet pg-sheet-svg pg-sheet-empty"
                    aria-hidden="true"
                  ></div>
                {/if}
              {/if}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div
                class="pg-sheet pg-sheet-live"
                hidden={session.viewMode !== "rendered"}
                bind:this={pageSheetEl}
                onclick={onPageSheetClick}
              >
                <div class="pg-sheet-host" bind:this={pageSlotEl}></div>
                {#each pageBreakOffsets as n (n)}
                  <div
                    class="pg-break"
                    aria-hidden="true"
                    style:top="calc(1123px * var(--pz) * {n})"
                  ></div>
                {/each}
              </div>
            </div>
          </div>
        </section>
        <ErrorBox {session} />
      </div>
    </div>
    {#if session.viewMode !== "source"}
      {@const vtbPin = session.pinInfo("vtb")}
      <div
        class={["rail", { "vtb-show": session.floatShowVtb }]}
        bind:this={railEl}
      >
        <PageViewBar
          copy={pvCopy}
          fit={activeZoomState.fit}
          zoom={effectiveZoom}
          outside={session.pageView.outside}
          round={session.pageView.round}
          currentPage={shownPage}
          {totalPages}
          onFitWidth={() => session.setPageFit("width", effectiveZoom)}
          onFitPage={() => session.setPageFit("page", effectiveZoom)}
          onZoomIn={() => session.stepPageZoom(effectiveZoom, 1)}
          onZoomOut={() => session.stepPageZoom(effectiveZoom, -1)}
          onSelectZoom={(zoom) => session.setPageZoom(zoom)}
          onToggleOutside={() => session.togglePageOutside()}
          onToggleRound={() => session.togglePageRound()}
          onMenuClose={() => session.editor?.focus()}
          pinned={vtbPin.pinned}
          pinLabel={vtbPin.label}
          pinTip={vtbPin.tip}
          onTogglePin={() => void session.togglePanelPin("vtb")}
        />
      </div>
    {/if}
    {#if session.viewMode === "rendered" && session.selectionToolbar}
      <SelectionToolbar
        selection={session.selectionToolbar}
        copy={session.selectionToolbarCopy}
        shortcutFor={(id) => session.shortcutFor(id)}
        onFormat={(action) => session.runEditorFormat(action)}
        onEditSource={() => void session.editSelectionInSource()}
        onClose={() => session.dismissSelectionToolbar()}
      />
    {/if}
  </div>
  <div
    class={[
      "dock",
      { "pb-open": session.problemsOpen, dragging: problemsDragging },
    ]}
    style:--pb-h="{session.problemsHeight}px"
  >
    <ProblemsPanel
      {session}
      stageEl={session.uiStyle === "float"
        ? (stageEl?.closest<HTMLElement>(".shell") ?? stageEl)
        : stageEl}
      onDraggingChange={(next) => (problemsDragging = next)}
    />
    {#if session.statusBarOn}
      <StatusBar {session} />
    {/if}
  </div>
  <div class="edge-hint eh-top" aria-hidden="true"></div>
  <div class="dock-hint" aria-hidden="true"></div>
  {#if session.spellMenu}
    {#key session.spellMenu.id}
      <Menu
        label={spellCopy.label}
        entries={spellMenuEntries}
        at={session.spellMenu.at}
        menuClass="spell-menu"
        returnFocus={false}
        onClose={(restore) => session.closeSpellMenu(restore)}
      />
    {/key}
  {/if}
</div>
