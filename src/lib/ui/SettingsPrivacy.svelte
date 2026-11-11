<script lang="ts">
  import type { SettingsCopy } from "../settingsLabels";
  import Button from "./Button.svelte";
  import Tag from "./Tag.svelte";

  let {
    copy,
    error,
    onPackages,
  }: {
    copy: SettingsCopy;
    error: string;
    /** Opens the Pakiety Typst section, the one place the app uses the network. */
    onPackages: () => void;
  } = $props();
</script>

<h2>{copy.privacy}</h2>
<p class="st-lead">{copy.privacyLead}</p>
{#if error}<p class="st-error" role="alert">{error}</p>{/if}
<section class="st-sec" aria-label={copy.privacy}>
  <div class="cd">
    <div class="r">
      <div class="t">
        <b>{copy.privacyTelemetry}</b>
        <small>{copy.privacyTelemetryHint}</small>
      </div>
      <Tag label={copy.privacyTelemetryTag} color="green" />
    </div>
    <div class="r">
      <div class="t">
        <b>{copy.privacyNetwork}</b>
        <small>{copy.privacyNetworkHint}</small>
      </div>
      <Button
        variant="ghost"
        size="sm"
        label={copy.privacyNetworkButton}
        onclick={onPackages}
      />
    </div>
    <div class="r">
      <div class="t">
        <b>{copy.privacyNotes}</b>
        <small>{copy.privacyNotesHint}</small>
      </div>
    </div>
  </div>
</section>
