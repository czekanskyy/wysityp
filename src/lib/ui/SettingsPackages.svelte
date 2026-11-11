<script lang="ts">
  import type { PackageInfo } from "../../bindings";
  import { packageLabel } from "../packages";
  import type { SettingsCopy } from "../settingsLabels";
  import Button from "./Button.svelte";

  let {
    copy,
    active,
    locale,
    online,
    error,
    confirming,
    onOnline,
    onConfirming,
    list,
    clear,
  }: {
    copy: SettingsCopy;
    /** The modal is open. Each opening reads the cache folder again. */
    active: boolean;
    locale: "pl" | "en";
    online: boolean;
    error: string;
    /** The clear question is open. The modal owns this, so Esc can answer it. */
    confirming: boolean;
    onOnline: (next: boolean) => void;
    onConfirming: (on: boolean) => void;
    list: () => Promise<PackageInfo[]>;
    /** Empties the cache and gives back the bytes freed. */
    clear: () => Promise<number>;
  } = $props();

  let packages = $state.raw<PackageInfo[] | null>(null);
  let failure = $state("");
  let cleared = $state("");
  let busy = $state(false);
  let cancelEl = $state<HTMLButtonElement | null>(null);

  function why(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  async function load() {
    try {
      packages = await list();
    } catch (reason) {
      packages = [];
      failure = `${copy.packagesListFailed}: ${why(reason)}`;
    }
  }

  async function confirmClear() {
    onConfirming(false);
    busy = true;
    failure = "";
    cleared = "";
    try {
      const freed = await clear();
      cleared = copy.packagesCleared(copy.size(freed, locale));
    } catch (reason) {
      failure = `${copy.packagesClearFailed}: ${why(reason)}`;
    } finally {
      busy = false;
      await load();
    }
  }

  function ask() {
    cleared = "";
    failure = "";
    onConfirming(true);
  }

  $effect(() => {
    // The modal stays mounted while it is closed, so a mount is not enough.
    if (!active) return;
    cleared = "";
    failure = "";
    void load();
  });

  $effect(() => {
    // The safe answer gets the focus, so a stray Enter does not delete.
    if (confirming) queueMicrotask(() => cancelEl?.focus());
  });
</script>

<h2>{copy.packages}</h2>
<p class="st-lead">{copy.packagesLead}</p>
{#if error}<p class="st-error" role="alert">{error}</p>{/if}
<section class="st-sec" aria-label={copy.packages}>
  <div class="cd">
    <div class="r">
      <div class="t">
        <b>{copy.packagesOnline}</b>
        <small id="st-packages-online-hint">{copy.packagesOnlineHint}</small>
      </div>
      <button
        type="button"
        class="sw"
        role="switch"
        aria-checked={online}
        aria-label={copy.packagesOnline}
        aria-describedby="st-packages-online-hint"
        onclick={() => onOnline(!online)}
      ></button>
    </div>
  </div>
</section>
<section class="st-sec" aria-labelledby="st-packages-downloaded">
  <h3 id="st-packages-downloaded">{copy.packagesDownloaded}</h3>
  {#if packages === null}
    <p class="st-note" role="status">{copy.packagesLoading}</p>
  {:else if packages.length}
    <ul class="pk" aria-label={copy.packagesList}>
      {#each packages as info (packageLabel(info))}
        <li title={copy.size(info.bytes, locale)}>
          {packageLabel(info)}<span class="sr-only">
            ({copy.size(info.bytes, locale)})</span
          >
        </li>
      {/each}
    </ul>
  {:else}
    <p class="st-note">{copy.packagesEmpty}</p>
  {/if}
  {#if failure}<p class="st-error" role="alert">{failure}</p>{/if}
  {#if cleared}<p class="st-note" role="status">{cleared}</p>{/if}
  {#if confirming}
    <div
      class="pk-confirm"
      role="alertdialog"
      aria-labelledby="st-packages-clear-title"
      aria-describedby="st-packages-clear-text"
    >
      <b id="st-packages-clear-title">{copy.packagesClearTitle}</b>
      <p id="st-packages-clear-text">{copy.packagesClearText}</p>
      <div class="acts">
        <Button
          variant="danger"
          size="sm"
          label={copy.packagesClearOk}
          onclick={() => void confirmClear()}
        />
        <button
          type="button"
          class="btn ghost sm"
          title={copy.cancel}
          bind:this={cancelEl}
          onclick={() => onConfirming(false)}
        >
          <span class="one-line">{copy.cancel}</span>
        </button>
      </div>
    </div>
  {/if}
  <div class="row2 pk-foot">
    <span class="st-note">{copy.packagesFolder}</span>
    <span class="grow"></span>
    <Button
      variant="secondary"
      size="sm"
      icon="delete"
      label={copy.packagesClear}
      disabled={!packages?.length || confirming}
      {busy}
      onclick={ask}
    />
  </div>
</section>
