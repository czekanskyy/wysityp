<script lang="ts">
  import { hintParts, type SettingsCopy } from "../settingsLabels";
  import { isBadDictionaryWordError, validateDictionaryInput } from "../spell";
  import Button from "./Button.svelte";
  import IconButton from "./IconButton.svelte";

  let {
    copy,
    active,
    list,
    add,
    remove,
  }: {
    copy: SettingsCopy;
    /** The modal is open. Each opening reloads dictionary.txt (matching SettingsPackages). */
    active: boolean;
    list: () => Promise<string[]>;
    add: (word: string) => Promise<string[]>;
    remove: (word: string) => Promise<string[]>;
  } = $props();

  let words = $state.raw<string[] | null>(null);
  let draft = $state("");
  let failure = $state("");
  let busy = $state(false);
  let loadTurn = 0;

  function why(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  async function load() {
    const turn = ++loadTurn;
    try {
      const loaded = await list();
      if (turn !== loadTurn) return;
      words = loaded;
    } catch (reason) {
      if (turn !== loadTurn) return;
      words = [];
      failure = `${copy.dictLoadFailed}: ${why(reason)}`;
    }
  }

  async function submit() {
    if (busy) return;
    const trimmed = draft.trim();
    if (!validateDictionaryInput(trimmed)) {
      failure = copy.dictBadWord;
      return;
    }
    busy = true;
    failure = "";
    try {
      const next = await add(trimmed);
      loadTurn += 1;
      words = next;
      draft = "";
    } catch (reason) {
      failure = isBadDictionaryWordError(reason)
        ? copy.dictBadWord
        : `${copy.dictSaveFailed}: ${why(reason)}`;
    } finally {
      busy = false;
    }
  }

  async function removeWord(word: string) {
    if (busy) return;
    busy = true;
    failure = "";
    try {
      const next = await remove(word);
      loadTurn += 1;
      words = next;
    } catch (reason) {
      failure = `${copy.dictSaveFailed}: ${why(reason)}`;
    } finally {
      busy = false;
    }
  }

  function onInputKey(event: KeyboardEvent) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void submit();
  }

  $effect(() => {
    // The modal stays mounted while closed, so reload on every opening.
    if (!active) return;
    failure = "";
    void load();
  });
</script>

<section class="st-sec st-dict" aria-labelledby="st-dict-heading">
  <h3 id="st-dict-heading">{copy.dictHeading}</h3>
  <p class="st-note" id="st-dict-hint">
    {#each hintParts(copy.dictHint) as part, index (index)}{#if part.code}<code
          >{part.text}</code
        >{:else}{part.text}{/if}{/each}
  </p>
  <div class="st-dict-add">
    <input
      type="text"
      class="st-input st-dict-input"
      placeholder={copy.dictPlaceholder}
      aria-label={copy.dictPlaceholder}
      aria-describedby="st-dict-hint"
      value={draft}
      disabled={busy}
      oninput={(event) => {
        draft = event.currentTarget.value;
        if (failure) failure = "";
      }}
      onkeydown={onInputKey}
    />
    <Button
      variant="secondary"
      size="sm"
      label={copy.dictAdd}
      {busy}
      onclick={() => void submit()}
    />
  </div>
  {#if failure}<p class="st-error" role="alert">{failure}</p>{/if}
  {#if words && words.length > 0}
    <div class="cd st-dict-list" role="list" aria-label={copy.dictList}>
      {#each words as word (word)}
        <div class="r st-dict-row" role="listitem">
          <span class="st-dict-word">{word}</span>
          <IconButton
            icon="delete"
            size="sm"
            label={copy.dictRemove(word)}
            disabled={busy}
            onclick={() => void removeWord(word)}
          />
        </div>
      {/each}
    </div>
  {:else if words !== null}
    <p class="st-note">{copy.dictEmpty}</p>
  {/if}
</section>
