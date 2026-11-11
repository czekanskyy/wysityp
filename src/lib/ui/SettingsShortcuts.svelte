<script lang="ts">
  import {
    BINDABLE_ACTIONS,
    bindingsFor,
    type ActionGroup,
    type LabelKey,
  } from "../actions";
  import type { SettingsCopy } from "../settingsLabels";
  import {
    assignShortcut,
    changedCount,
    checkCombo,
    comboFromEvent,
    comboParts,
    restoreAll,
    restoreShortcut,
    type Assignment,
    type Bindings,
  } from "../shortcuts";
  import { foldPolish } from "./fold";
  import Icon from "./Icon.svelte";
  import IconButton from "./IconButton.svelte";
  import Kbd from "./Kbd.svelte";

  const GROUP_ORDER: readonly ActionGroup[] = [
    "file",
    "edit",
    "view",
    "format",
    "settings",
  ];

  const MODIFIER_KEYS = new Set([
    "Control",
    "Shift",
    "Alt",
    "AltGraph",
    "Meta",
    "OS",
  ]);

  let {
    copy,
    error,
    overrides,
    labels,
    groups,
    onKeys,
    onRecording,
  }: {
    copy: SettingsCopy;
    error: string;
    /** The `keys` setting as Rust returned it, unknown ids included. */
    overrides: Bindings;
    labels: Record<LabelKey, string>;
    groups: Record<ActionGroup, string>;
    /** Gets the full override map for `set_keys`. */
    onKeys: (next: Record<string, string>) => void;
    onRecording: (on: boolean) => void;
  } = $props();

  let filter = $state("");
  let recording = $state<string | null>(null);
  let notice = $state<{ text: string; refusal: boolean } | null>(null);
  let stopListening: (() => void) | null = null;

  const bindings = $derived(bindingsFor(overrides));
  const changed = $derived(changedCount(BINDABLE_ACTIONS, overrides));
  const labelOf = (id: string) => {
    const spec = BINDABLE_ACTIONS.find((entry) => entry.id === id);
    return spec ? labels[spec.labelKey] : id;
  };

  const sections = $derived.by(() => {
    const query = foldPolish(filter.trim());
    return GROUP_ORDER.map((group) => ({
      group,
      rows: BINDABLE_ACTIONS.filter((spec) => {
        if (spec.group !== group) return false;
        if (!query) return true;
        return (
          foldPolish(labels[spec.labelKey]).includes(query) ||
          foldPolish(bindings[spec.id] ?? "").includes(query)
        );
      }),
    })).filter((section) => section.rows.length > 0);
  });

  function apply(result: Assignment, combo: string) {
    notice = result.movedFrom
      ? {
          text: copy.keysMoved(combo, labelOf(result.movedFrom)),
          refusal: false,
        }
      : null;
    onKeys(result.keys);
  }

  function stop() {
    stopListening?.();
    stopListening = null;
    recording = null;
    // The Esc that ended the recording must not also close the modal, so
    // the flag drops after this key press is done.
    setTimeout(() => onRecording(false), 0);
  }

  function start(id: string) {
    if (recording) return;
    recording = id;
    notice = null;
    onRecording(true);

    const onKey = (event: KeyboardEvent) => {
      // Tab and Shift+Tab end the recording and move focus as usual.
      if (event.key === "Tab" && !event.ctrlKey && !event.altKey) {
        stop();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (MODIFIER_KEYS.has(event.key)) return;
      if (event.key === "Escape") {
        // Cancelling also clears a refusal the recording showed.
        notice = null;
        stop();
        return;
      }
      if (event.key === "Backspace" || event.key === "Delete") {
        stop();
        apply(assignShortcut(BINDABLE_ACTIONS, overrides, id, ""), "");
        return;
      }
      if (!event.ctrlKey && !event.altKey) {
        notice = { text: copy.keysNeedsModifier, refusal: true };
        return;
      }
      const combo = comboFromEvent(event);
      if (!combo) return;
      const check = checkCombo(combo);
      if (check === "reserved") {
        notice = { text: copy.keysReserved, refusal: true };
        return;
      }
      if (check !== "ok") return;
      stop();
      apply(assignShortcut(BINDABLE_ACTIONS, overrides, id, combo), combo);
    };
    const onDown = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (target?.closest(`[data-recorder="${id}"]`)) return;
      stop();
    };

    window.addEventListener("keydown", onKey, true);
    const timer = setTimeout(
      () => document.addEventListener("mousedown", onDown, true),
      0,
    );
    stopListening = () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onDown, true);
    };
  }

  function restore(id: string) {
    const spec = BINDABLE_ACTIONS.find((entry) => entry.id === id);
    apply(restoreShortcut(BINDABLE_ACTIONS, overrides, id), spec?.key ?? "");
  }

  function resetAll() {
    notice = null;
    onKeys(restoreAll(BINDABLE_ACTIONS, overrides));
  }

  $effect(() => () => {
    if (stopListening) stop();
  });
</script>

<h2>{copy.keys}</h2>
<p class="st-lead">{copy.keysLead}</p>
{#if error}<p class="st-error" role="alert">{error}</p>{/if}
<div class="row2">
  <label class="inbox st-filter">
    <Icon id="search" size="sm" />
    <input
      type="search"
      placeholder={copy.keysFilter}
      aria-label={copy.keysFilter}
      bind:value={filter}
    />
  </label>
  <span class="grow"></span>
  {#if changed > 0}
    <span class="st-count">{copy.keysChanged(changed)}</span>
    <button type="button" class="btn ghost sm" onclick={resetAll}>
      <span class="one-line">{copy.keysReset}</span>
    </button>
  {/if}
</div>
{#if notice}
  <p
    class={notice.refusal ? "st-error" : "st-warn"}
    role={notice.refusal ? "alert" : "status"}
  >
    {notice.text}
  </p>
{/if}
{#each sections as section (section.group)}
  <section class="st-sec" aria-labelledby="st-keys-{section.group}">
    <h3 id="st-keys-{section.group}">{groups[section.group]}</h3>
    <div class="cd">
      {#each section.rows as spec (spec.id)}
        {@const label = labels[spec.labelKey]}
        {@const combo = bindings[spec.id] ?? ""}
        {@const isChanged = Object.hasOwn(overrides, spec.id)}
        <div class="krow" class:changed={isChanged}>
          <span>{label}</span>
          <span class="row2 keys">
            {#if isChanged}
              <span class="def"
                >{copy.keysDefault(spec.key || copy.keysNone)}</span
              >
              <IconButton
                label={copy.keysUndo}
                icon="undo"
                size="sm"
                onclick={() => restore(spec.id)}
              />
            {/if}
            <button
              type="button"
              class="krec"
              data-recorder={spec.id}
              title={copy.keysChange}
              aria-label="{label}: {recording === spec.id
                ? copy.keysPress
                : combo || copy.keysNone}"
              onclick={() => start(spec.id)}
            >
              {#if recording === spec.id}
                <span class="kbd rec"><kbd>{copy.keysPress}</kbd></span>
              {:else if combo}
                <Kbd keys={comboParts(combo)} />
              {:else}
                <span class="kbd"><kbd>{copy.keysNone}</kbd></span>
              {/if}
            </button>
          </span>
        </div>
      {/each}
    </div>
  </section>
{:else}
  <p class="st-note">{copy.keysNoMatch}</p>
{/each}
