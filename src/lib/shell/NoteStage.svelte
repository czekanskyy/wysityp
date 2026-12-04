<script lang="ts">
  import { untrack } from "svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import { SPLIT_DEFAULT, splitBounds, splitRatioForKey } from "../pageView";
  import { fileName } from "../tabs";
  import EditorToolbar from "./EditorToolbar.svelte";
  import StatusBar from "./StatusBar.svelte";
  import TabStrip from "./TabStrip.svelte";
  import TopBar from "./TopBar.svelte";
  import type { Session } from "../state/session.svelte";

  let { session }: { session: Session } = $props();
  const copy = $derived(session.tabsCopy);
  const pvCopy = $derived(session.pageViewCopy);

  let fading = $state(false);
  let seenTab: number | null = null;
  let editorEl = $state<HTMLDivElement | null>(null);
  let editorWidth = $state(0);
  let resizing = $state(false);

  const viewAttr = $derived(
    session.viewMode === "rendered" ? "page" : session.viewMode,
  );
  const splitLimits = $derived(splitBounds(editorWidth));
  const splitNow = $derived(Math.round(session.splitRatio * 100));
  const splitMin = $derived(Math.round(splitLimits.min * 100));
  const splitMax = $derived(Math.round(splitLimits.max * 100));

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
</script>

<div class={["stage-body", { "tab-switch": fading }]}>
  <TabStrip {session} />

  {#if session.active}
    <TopBar {session} tab={session.active} />
  {/if}
  <EditorToolbar {session} />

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

  <div class="mid">
    <div
      class={["editor", { resizing }]}
      data-view={viewAttr}
      data-page={session.pageColor}
      style:--split="{session.splitRatio * 100}%"
      bind:this={editorEl}
    >
      <section
        class="pane pane-src editor-pane"
        class:page-mode={session.viewMode === "rendered"}
        aria-label={session.labels.editor}
      >
        <h2 class:visually-hidden={session.viewMode === "rendered"}>
          {session.labels.editor}
        </h2>
        <div class="editor-host" {@attach session.attachEditor}></div>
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
        class="pane preview-pane"
        aria-label={session.labels.preview}
        inert={session.viewMode !== "split"}
      >
        <div class="pages">
          {#each session.pageUrls as pageUrl, index (index)}
            <div class="page"><img src={pageUrl} alt="" /></div>
          {/each}
        </div>
        <div class="diagnostics" aria-label={session.labels.diagnostics}>
          <h3>{session.labels.diagnostics}</h3>
          {#if session.diagnostics.length === 0}
            <p class="muted">{session.labels.noDiagnostics}</p>
          {:else}
            <ul>
              {#each session.diagnostics as diagnostic, index (index)}
                <li>
                  <button
                    type="button"
                    class={[
                      "diagnostic",
                      { error: diagnostic.severity === "error" },
                    ]}
                    onclick={() => session.jumpToDiagnostic(diagnostic)}
                  >
                    <strong>{diagnostic.severity}</strong>
                    <span>{diagnostic.file}:{diagnostic.start}</span>
                    <span>{diagnostic.message}</span>
                    {#each diagnostic.hints as hint (hint)}
                      <span class="hint">{hint}</span>
                    {/each}
                  </button>
                </li>
              {/each}
            </ul>
            {#if session.hasError && session.pageUrls.length > 0}
              <p class="muted">{session.labels.lastGoodKept}</p>
            {/if}
          {/if}
        </div>
      </section>
    </div>
  </div>
  {#if session.statusBarOn}
    <StatusBar {session} />
  {/if}
</div>
