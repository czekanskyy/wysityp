<script lang="ts">
  import type { SettingsCopy } from "../settingsLabels";
  import Icon from "./Icon.svelte";
  import Kbd from "./Kbd.svelte";

  let {
    copy,
    error,
    typstVersion,
    shortcutKeys,
    loadVersion,
    onShortcuts,
  }: {
    copy: SettingsCopy;
    error: string;
    /** The Typst engine version, as Rust was built with it. */
    typstVersion: string;
    /** The shortcut that opens the sheet now, as `Kbd` pieces. Empty when none. */
    shortcutKeys: readonly string[];
    /** The app version, read from Tauri. */
    loadVersion: () => Promise<string>;
    /** Closes the modal and opens the shortcut sheet. */
    onShortcuts: () => void;
  } = $props();

  let version = $state("");

  $effect(() => {
    // A version that cannot be read leaves the plain app name.
    void loadVersion().then(
      (value) => (version = value),
      () => (version = ""),
    );
  });
</script>

<h2>{copy.about}</h2>
{#if error}<p class="st-error" role="alert">{error}</p>{/if}
<section class="st-sec" aria-label={copy.about}>
  <div class="cd">
    <div class="r">
      <div class="t">
        <b>{version ? copy.aboutApp(version) : copy.appName}</b>
        <small>{copy.aboutAppHint(typstVersion)}</small>
      </div>
    </div>
    <div class="r">
      <div class="t">
        <b>{copy.aboutLicence}</b>
        <small>{copy.aboutLicenceHint}</small>
      </div>
    </div>
    <div class="r">
      <div class="t">
        <b>{copy.aboutUpdates}</b>
        <small>{copy.aboutUpdatesHint}</small>
      </div>
    </div>
  </div>
</section>
<section class="st-sec" aria-labelledby="st-about-shortcuts">
  <h3 id="st-about-shortcuts">{copy.aboutShortcuts}</h3>
  <div class="st-set">
    <span class="lab">{copy.aboutSheet}</span>
    <div class="row2">
      <button
        type="button"
        class="btn secondary sm"
        title={copy.aboutSheetButton}
        onclick={onShortcuts}
      >
        <Icon id="keyboard" size="sm" /><span class="one-line"
          >{copy.aboutSheetButton}</span
        ><Kbd keys={shortcutKeys} />
      </button>
    </div>
  </div>
</section>
