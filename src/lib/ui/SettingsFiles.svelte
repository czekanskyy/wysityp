<script lang="ts">
  import type { SettingsFileText } from "../../bindings";
  import { draftsProblem } from "../draftsFolder";
  import type { SettingsCopy } from "../settingsLabels";

  let {
    copy,
    draftsDir,
    error,
    viewing,
    onViewing,
    change,
    read,
  }: {
    copy: SettingsCopy;
    /** The drafts folder in use, as Rust resolved it. */
    draftsDir: string;
    error: string;
    /** The settings file text is shown. The modal owns this, so Esc hides it. */
    viewing: boolean;
    onViewing: (on: boolean) => void;
    /** Moves the drafts to a folder the student picks. Null when cancelled. */
    change: () => Promise<number | null>;
    read: () => Promise<SettingsFileText>;
  } = $props();

  let busy = $state(false);
  let done = $state("");
  let failure = $state("");
  let file = $state.raw<SettingsFileText | null>(null);
  let readFailure = $state("");

  function why(reason: unknown): string {
    return reason instanceof Error ? reason.message : String(reason);
  }

  function problemText(message: string): string {
    const problem = draftsProblem(message);
    switch (problem.kind) {
      case "taken":
        return copy.filesDraftsTaken(problem.name);
      case "failed":
        return `${copy.filesDraftsFailed}: ${problem.reason}`;
      case "stranded":
        return copy.filesDraftsStranded(problem.paths);
      case "refused":
        return copy.filesDraftsRefused;
      case "hasNotes":
        return copy.filesDraftsHasNotes(problem.name);
      case "tooWide":
        return copy.filesDraftsTooWide;
      case "link":
        return copy.filesDraftsLink(problem.path);
      case "unsaved":
        return copy.filesDraftsUnsaved;
      default:
        return `${copy.filesDraftsOther}: ${problem.reason}`;
    }
  }

  async function changeFolder() {
    busy = true;
    done = "";
    failure = "";
    try {
      const moved = await change();
      if (moved !== null) done = copy.filesDraftsMoved(moved);
    } catch (reason) {
      failure = problemText(why(reason));
    } finally {
      busy = false;
    }
  }

  async function load() {
    readFailure = "";
    try {
      file = await read();
    } catch (reason) {
      readFailure = `${copy.filesReadFailed}: ${why(reason)}`;
    }
  }

  function toggle() {
    // Each opening reads the file again, so the text is never stale.
    if (!viewing) void load();
    onViewing(!viewing);
  }

  $effect(() => {
    void load();
  });
</script>

<h2>{copy.files}</h2>
<p class="st-lead">{copy.filesLead}</p>
{#if error}<p class="st-error" role="alert">{error}</p>{/if}
<section class="st-sec" aria-label={copy.files}>
  <div class="st-set">
    <span class="lab">{copy.filesDrafts}</span>
    <div class="row2 st-pathrow">
      <code class="st-path">{draftsDir}</code>
      <button
        type="button"
        class="btn secondary sm"
        title={copy.filesDraftsChangeLabel}
        aria-label={copy.filesDraftsChangeLabel}
        aria-busy={busy ? "true" : undefined}
        disabled={busy}
        onclick={() => void changeFolder()}
      >
        <span class="one-line">{copy.filesDraftsChange}</span>
      </button>
    </div>
    <p class="hint">{copy.filesDraftsHint}</p>
  </div>
  {#if failure}<p class="st-error" role="alert">{failure}</p>{/if}
  {#if done}<p class="st-note" role="status">{done}</p>{/if}
  <div class="st-set">
    <span class="lab">{copy.filesSettings}</span>
    <div class="row2 st-pathrow">
      {#if file}
        <code class="st-path">{file.path}</code>
      {:else if !readFailure}
        <span class="st-note" role="status">{copy.filesLoading}</span>
      {/if}
      <button
        type="button"
        class="btn ghost sm"
        title={viewing ? copy.filesHide : copy.filesShow}
        aria-expanded={viewing}
        aria-controls="st-settings-file"
        onclick={toggle}
      >
        <span class="one-line">{viewing ? copy.filesHide : copy.filesShow}</span
        >
      </button>
    </div>
  </div>
  {#if readFailure}<p class="st-error" role="alert">{readFailure}</p>{/if}
  {#if viewing}
    <div class="st-file" id="st-settings-file">
      <p class="st-note">{copy.filesViewerNote}</p>
      {#if file && !file.exists}
        <p class="st-note">{copy.filesMissing}</p>
      {:else if file}
        <!-- A focusable region, so the keyboard can scroll a long file. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <pre
          class="st-codebox"
          tabindex="0"
          role="region"
          aria-label={copy.filesViewerLabel}>{file.text}</pre>
      {/if}
    </div>
  {/if}
</section>
