<script lang="ts">
  import { untrack } from "svelte";
  import type { NoteImageEntry } from "../../bindings";
  import { m } from "../../paraglide/messages.js";
  import {
    DEFAULT_IMAGE_WIDTH,
    IMAGE_WIDTH_PRESETS,
    formatByteSize,
    formatImageMarkup,
    isValidTypstWidth,
  } from "../images";
  import type { Session } from "../state/session.svelte";
  import Button from "../ui/Button.svelte";
  import Dialog from "../ui/Dialog.svelte";

  // Image insert dialog (spec 0016, AC-5, AC-8).
  // Lists existing raster images from Rust (`list_note_images`), picks new
  // files via native dialog (`pick_note_image`), previews thumbnails lazily via
  // `read_note_image` (revoking blob URLs on change/close), configures width
  // and optional caption, and inserts plain Typst markup in one undo step.

  const CUSTOM_VALUE = "__custom__";

  let { session }: { session: Session } = $props();

  let entries = $state.raw<NoteImageEntry[] | null>(null);
  let loading = $state(false);
  let picking = $state(false);
  let loadError = $state("");
  let selectedPath = $state("");
  let widthPreset = $state<string>(DEFAULT_IMAGE_WIDTH);
  let customWidth = $state("");
  let caption = $state("");
  let showValidation = $state(false);
  let previewUrl = $state("");
  let customInputEl = $state<HTMLInputElement | null>(null);

  let wasOpen = false;
  let listTurn = 0;
  let pickTurn = 0;
  let previewTurn = 0;

  const uid = Math.random().toString(36).slice(2, 8);
  const widthId = `img-width-${uid}`;
  const customWidthId = `img-custom-${uid}`;
  const widthErrId = `img-width-err-${uid}`;
  const captionId = `img-caption-${uid}`;

  const copy = $derived.by(() => {
    void session.locale;
    return {
      title: m.img_title(),
      sub: m.img_sub(),
      listLabel: m.img_list_label(),
      loading: m.img_loading(),
      empty: m.img_empty(),
      pickDisk: m.img_pick_disk(),
      badgeAssets: m.img_badge_assets(),
      widthLabel: m.img_width_label(),
      widthCustom: m.img_width_custom(),
      widthCustomLabel: m.img_width_custom_label(),
      widthCustomPlaceholder: m.img_width_custom_placeholder(),
      captionLabel: m.img_caption_label(),
      captionPlaceholder: m.img_caption_placeholder(),
      previewLabel: m.img_preview_label(),
      previewEmpty: m.img_preview_empty(),
      codeLabel: m.dlg_code_label(),
      errWidth: m.img_err_width(),
      errSelect: m.img_err_select(),
      needsNote: m.image_needs_note(),
      imageRefused: m.image_refused(),
      hint: m.img_hint(),
      insert: m.img_insert(),
      cancel: m.cancel(),
      close: m.dlg_close(),
      size: {
        b: (value: string) => m.settings_size_b({ value }),
        kb: (value: string) => m.settings_size_kb({ value }),
        mb: (value: string) => m.settings_size_mb({ value }),
      },
    };
  });

  const effectiveWidth = $derived(
    widthPreset === CUSTOM_VALUE ? customWidth.trim() : widthPreset,
  );

  const widthError = $derived.by(() => {
    if (widthPreset !== CUSTOM_VALUE) return "";
    if (!showValidation && customWidth.trim() === "") return "";
    return isValidTypstWidth(customWidth) ? "" : copy.errWidth;
  });

  const selectError = $derived(
    showValidation && selectedPath === "" ? copy.errSelect : "",
  );

  const codePreview = $derived(
    formatImageMarkup(
      selectedPath || "image.png",
      isValidTypstWidth(effectiveWidth) ? effectiveWidth : DEFAULT_IMAGE_WIDTH,
      caption,
    ),
  );

  function clearPreview() {
    previewTurn += 1;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = "";
    }
  }

  async function loadPreview(path: string) {
    clearPreview();
    if (!path || !session.canAttachImage) return;
    const turn = ++previewTurn;
    try {
      const res = await session.readNoteImage(path);
      if (turn !== previewTurn || !session.imageDialogOpen) return;
      const bytes = new Uint8Array(res.bytes);
      const blob = new Blob([bytes.buffer], {
        type: res.mime || "application/octet-stream",
      });
      const url = URL.createObjectURL(blob);
      if (turn !== previewTurn || !session.imageDialogOpen) {
        URL.revokeObjectURL(url);
        return;
      }
      previewUrl = url;
    } catch {
      // Leave preview empty if the thumbnail could not be decoded.
    }
  }

  function selectEntry(path: string) {
    selectedPath = path;
    void loadPreview(path);
  }

  function errorText(error: unknown): string {
    const raw = error instanceof Error ? error.message : String(error);
    if (!raw || raw.startsWith("image-refused:")) return copy.imageRefused;
    return `${copy.imageRefused} ${raw}`.trim();
  }

  function mergeEntries(
    base: readonly NoteImageEntry[],
    incoming: readonly NoteImageEntry[],
  ): NoteImageEntry[] {
    return [
      ...base.filter(
        (existing) =>
          !incoming.some(
            (item) => item.relative_path === existing.relative_path,
          ),
      ),
      ...incoming,
    ].sort((left, right) => {
      if (left.in_note_assets !== right.in_note_assets) {
        return left.in_note_assets ? -1 : 1;
      }
      return left.relative_path
        .toLowerCase()
        .localeCompare(right.relative_path.toLowerCase());
    });
  }

  async function loadList() {
    const turn = ++listTurn;
    loading = true;
    loadError = "";
    entries = null;
    try {
      const list = await session.listNoteImages();
      if (turn !== listTurn || !session.imageDialogOpen) return;
      const merged = mergeEntries(entries ?? [], list);
      entries = merged;
      if (merged.length > 0 && selectedPath === "") {
        selectEntry(merged[0]!.relative_path);
      }
    } catch (error) {
      if (turn !== listTurn || !session.imageDialogOpen) return;
      entries ??= [];
      loadError = errorText(error);
    } finally {
      if (turn === listTurn) loading = false;
    }
  }

  function reset() {
    listTurn += 1;
    pickTurn += 1;
    clearPreview();
    entries = null;
    loading = false;
    picking = false;
    loadError = "";
    selectedPath = "";
    widthPreset = DEFAULT_IMAGE_WIDTH;
    customWidth = "";
    caption = "";
    showValidation = false;
    if (session.canAttachImage) {
      void loadList();
    }
  }

  $effect(() => {
    const open = session.imageDialogOpen;
    if (open && !wasOpen) {
      untrack(() => reset());
    } else if (!open && wasOpen) {
      untrack(() => {
        listTurn += 1;
        pickTurn += 1;
        clearPreview();
      });
    }
    wasOpen = open;
  });

  $effect(() => () => {
    listTurn += 1;
    pickTurn += 1;
    clearPreview();
  });

  async function pickFromDisk() {
    if (!session.canAttachImage || picking) return;
    const turn = ++pickTurn;
    picking = true;
    loadError = "";
    try {
      const picked = await session.pickNoteImage();
      if (turn !== pickTurn || !session.imageDialogOpen || !picked) return;
      entries = mergeEntries(entries ?? [], [picked]);
      selectEntry(picked.relative_path);
    } catch (error) {
      if (turn !== pickTurn || !session.imageDialogOpen) return;
      loadError = errorText(error);
    } finally {
      if (turn === pickTurn) picking = false;
    }
  }

  function submit() {
    if (!session.canAttachImage || picking) return;
    if (selectedPath === "") {
      showValidation = true;
      return;
    }
    if (widthPreset === CUSTOM_VALUE && !isValidTypstWidth(customWidth)) {
      showValidation = true;
      customInputEl?.focus();
      return;
    }
    const markup = formatImageMarkup(selectedPath, effectiveWidth, caption);
    session.insertImage(markup);
  }

  function onInputKey(event: KeyboardEvent) {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  }
</script>

<Dialog
  open={session.imageDialogOpen}
  title={copy.title}
  sub={copy.sub}
  icon="image"
  cls="ins-img"
  closeLabel={copy.close}
  hint={copy.hint}
  onOpenChange={(next) => {
    if (!next) session.closeImageDialog();
  }}
>
  {#if session.imageDialogOpen}
    {#if !session.canAttachImage}
      <p class="img-needs-note">{copy.needsNote}</p>
    {:else}
      <div class="img-top">
        <span class="dlg-field-label">{copy.listLabel}</span>
        <Button
          variant="secondary"
          size="sm"
          label={copy.pickDisk}
          busy={picking}
          disabled={!session.canAttachImage || picking}
          onclick={() => void pickFromDisk()}
        />
      </div>

      {#if loadError}
        <p class="dlg-err" role="alert">{loadError}</p>
      {/if}

      <div class="img-list" role="listbox" aria-label={copy.listLabel}>
        {#if loading}
          <p class="img-empty">{copy.loading}</p>
        {:else if entries && entries.length > 0}
          {#each entries as entry (entry.relative_path)}
            <button
              type="button"
              class={["img-row", { sel: entry.relative_path === selectedPath }]}
              role="option"
              aria-selected={entry.relative_path === selectedPath
                ? "true"
                : "false"}
              onclick={() => selectEntry(entry.relative_path)}
              ondblclick={() => {
                selectEntry(entry.relative_path);
                submit();
              }}
            >
              <span class="img-path one-line">{entry.relative_path}</span>
              {#if entry.in_note_assets}
                <span class="img-badge">{copy.badgeAssets}</span>
              {/if}
              <span class="img-size">
                {formatByteSize(entry.byte_len, copy.size)}
              </span>
            </button>
          {/each}
        {:else}
          <p class="img-empty">{copy.empty}</p>
        {/if}
      </div>

      {#if selectError}
        <p class="dlg-err" role="alert">{selectError}</p>
      {/if}

      <div class="img-prev" aria-label={copy.previewLabel}>
        {#if previewUrl}
          <img src={previewUrl} alt={selectedPath} />
        {:else}
          <span class="img-prev-empty">{copy.previewEmpty}</span>
        {/if}
      </div>

      <div class="img-opts">
        <div class="dlg-field">
          <label for={widthId}>{copy.widthLabel}</label>
          <select
            id={widthId}
            class="dlg-input"
            value={widthPreset}
            onchange={(event) => {
              widthPreset = event.currentTarget.value;
            }}
          >
            {#each IMAGE_WIDTH_PRESETS as preset (preset)}
              <option value={preset}>{preset}</option>
            {/each}
            <option value={CUSTOM_VALUE}>{copy.widthCustom}</option>
          </select>
        </div>

        {#if widthPreset === CUSTOM_VALUE}
          <div class="dlg-field">
            <label for={customWidthId}>{copy.widthCustomLabel}</label>
            <input
              bind:this={customInputEl}
              id={customWidthId}
              class="dlg-input"
              type="text"
              autocomplete="off"
              spellcheck="false"
              placeholder={copy.widthCustomPlaceholder}
              aria-invalid={widthError ? "true" : undefined}
              aria-describedby={widthError ? widthErrId : undefined}
              value={customWidth}
              oninput={(event) => {
                customWidth = event.currentTarget.value;
              }}
              onkeydown={onInputKey}
            />
            {#if widthError}
              <p class="dlg-err" role="alert" id={widthErrId}>{widthError}</p>
            {/if}
          </div>
        {/if}

        <div class="dlg-field">
          <label for={captionId}>{copy.captionLabel}</label>
          <input
            id={captionId}
            class="dlg-input"
            type="text"
            autocomplete="off"
            placeholder={copy.captionPlaceholder}
            value={caption}
            oninput={(event) => {
              caption = event.currentTarget.value;
            }}
            onkeydown={onInputKey}
          />
        </div>
      </div>

      <div class="dlg-field">
        <span class="dlg-field-label">{copy.codeLabel}</span>
        <pre class="codebox">{codePreview}</pre>
      </div>
    {/if}
  {/if}
  {#snippet actions()}
    <Button
      variant="secondary"
      label={copy.cancel}
      onclick={() => session.closeImageDialog()}
    />
    <Button
      variant="primary"
      label={copy.insert}
      disabled={!session.canAttachImage || picking}
      onclick={submit}
    />
  {/snippet}
</Dialog>
