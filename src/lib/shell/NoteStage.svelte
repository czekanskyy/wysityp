<script lang="ts">
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import { fileName } from "../tabs";
  import EditorToolbar from "./EditorToolbar.svelte";
  import StatusBar from "./StatusBar.svelte";
  import TabStrip from "./TabStrip.svelte";
  import TopBar from "./TopBar.svelte";
  import type { Session } from "../state/session.svelte";

  let { session }: { session: Session } = $props();
  const copy = $derived(session.tabsCopy);

  let fading = $state(false);
  let seenTab: number | null = null;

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

  <div class={["panes", session.viewMode]}>
    <section
      class="pane editor-pane"
      class:page-mode={session.viewMode === "rendered"}
      data-page={session.pageColor}
      aria-label={session.labels.editor}
    >
      <h2 class:visually-hidden={session.viewMode === "rendered"}>
        {session.labels.editor}
      </h2>
      <div class="editor-host" {@attach session.attachEditor}></div>
    </section>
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
  {#if session.statusBarOn}
    <StatusBar {session} />
  {/if}
</div>
