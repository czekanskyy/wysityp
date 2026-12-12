<script lang="ts">
  import { m } from "../../paraglide/messages.js";
  import {
    canonicalTagName,
    globalTagCountOf,
    lookupTags,
    nextUnusedTagColor,
    scopedTagCounts,
    sortedDefinedTags,
    TAG_COLOR_IDS,
    tagColorOf,
  } from "../metadata";
  import type { Session } from "../state/session.svelte";
  import ConfirmDialog from "../ui/ConfirmDialog.svelte";
  import Dialog from "../ui/Dialog.svelte";
  import { commandMatches } from "../ui/fold";
  import Icon from "../ui/Icon.svelte";
  import Tag from "../ui/Tag.svelte";
  import type { TagColor } from "../ui/types";
  import { untrack } from "svelte";

  let { session }: { session: Session } = $props();

  let query = $state("");
  let newColor = $state<TagColor>("blue");
  let recolorTag = $state<string | null>(null);
  let pendingDeleteTag = $state<string | null>(null);

  const target = $derived(session.tagDialogTarget);
  const open = $derived(target !== null);
  const readOnly = $derived(session.metadata.read_only);
  const noteTags = $derived(
    target ? lookupTags(session.metadata, target.path) : [],
  );
  const allTags = $derived(sortedDefinedTags(session.metadata, session.locale));
  const scopeCounts = $derived(
    scopedTagCounts(session.metadata, session.accessibleNotePaths),
  );
  const trimmedQuery = $derived(query.trim());
  const exactExisting = $derived(
    trimmedQuery ? canonicalTagName(session.metadata, trimmedQuery) : null,
  );
  const canCreate = $derived(
    !readOnly &&
      trimmedQuery.length >= 1 &&
      trimmedQuery.length <= 40 &&
      exactExisting === null,
  );
  const filteredTags = $derived(
    trimmedQuery
      ? allTags.filter((name) => commandMatches(name, trimmedQuery))
      : allTags,
  );
  const pendingDeleteCount = $derived(
    pendingDeleteTag ? globalTagCountOf(session.metadata, pendingDeleteTag) : 0,
  );

  // Reset local state whenever the dialog opens for a note. Only the
  // target is tracked: a metadata refresh while the dialog is open must
  // not wipe what the student is typing or a pending confirmation.
  const targetPath = $derived(target?.path ?? null);
  $effect(() => {
    if (targetPath === null) return;
    untrack(() => {
      query = "";
      recolorTag = null;
      pendingDeleteTag = null;
      newColor = nextUnusedTagColor(session.metadata.tag_defs);
    });
  });

  // Tag changes send the whole list, so run them one after another and
  // compute each list from the latest metadata: two quick clicks then
  // never drop the first change.
  let tagWrites: Promise<unknown> = Promise.resolve();
  function queueTagWrite(nextTags: () => string[] | null): Promise<void> {
    const run = tagWrites.then(async () => {
      if (!target || readOnly) return;
      const next = nextTags();
      if (next) await session.setNoteTags(target.path, next);
    });
    tagWrites = run.catch(() => {});
    return run;
  }

  function tagColorLabel(color: TagColor): string {
    void session.locale;
    switch (color) {
      case "gray":
        return m.tag_color_gray();
      case "blue":
        return m.tag_color_blue();
      case "green":
        return m.tag_color_green();
      case "amber":
        return m.tag_color_amber();
      case "red":
        return m.tag_color_red();
      case "violet":
        return m.tag_color_violet();
      case "teal":
        return m.tag_color_teal();
    }
  }

  function hasTag(name: string): boolean {
    const lower = name.toLowerCase();
    return noteTags.some((item) => item.toLowerCase() === lower);
  }

  async function toggleTag(name: string) {
    if (!target || readOnly) return;
    const lower = name.toLowerCase();
    await queueTagWrite(() =>
      hasTag(name)
        ? noteTags.filter((item) => item.toLowerCase() !== lower)
        : [...noteTags, name],
    );
  }

  async function removeTag(name: string) {
    if (!target || readOnly) return;
    const lower = name.toLowerCase();
    await queueTagWrite(() =>
      noteTags.filter((item) => item.toLowerCase() !== lower),
    );
  }

  async function createTag() {
    if (!target || !canCreate) return;
    const name = trimmedQuery;
    const color = newColor;
    const ok = await session.createAndAssignTag(target.path, name, color);
    if (ok) {
      query = "";
      newColor = nextUnusedTagColor(session.metadata.tag_defs);
    }
  }

  async function changeTagColor(name: string, color: TagColor) {
    if (readOnly) return;
    await session.upsertTagDef(name, color);
    recolorTag = null;
  }

  function requestDeleteTag(name: string) {
    if (readOnly) return;
    const count = globalTagCountOf(session.metadata, name);
    if (count === 0) {
      void session.deleteTagDef(name);
    } else {
      pendingDeleteTag = name;
    }
  }

  async function confirmDeleteTag() {
    const name = pendingDeleteTag;
    pendingDeleteTag = null;
    if (!name) return;
    await session.deleteTagDef(name);
  }

  function onInputKey(event: KeyboardEvent) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (canCreate) {
      void createTag();
    } else if (exactExisting && !readOnly) {
      void toggleTag(exactExisting);
      query = "";
    }
  }
</script>

<!-- Strings here are read once per mount, so a language switch mounts the
     dialog again; typed text and pending writes live in the script above. -->
{#key session.locale}
  <Dialog
    {open}
    onOpenChange={(next) => {
      if (!next) session.closeTagDialog();
    }}
    title={target ? `${m.tag_dlg_title()} — ${target.name}` : m.tag_dlg_title()}
    sub={m.tag_dlg_sub()}
    icon="tag"
    closeLabel={session.labels.dialogClose}
    cls="tag-dlg"
  >
    {#if readOnly}
      <p class="tg-ro" role="status">{m.tag_dlg_readonly()}</p>
    {/if}

    <div class="tg-section">
      <div class="tg-label">{m.tag_dlg_active_label()}</div>
      {#if noteTags.length > 0}
        <div class="tg-active">
          {#each noteTags as name (name)}
            {#if readOnly}
              <Tag label={name} color={tagColorOf(session.metadata, name)} />
            {:else}
              <Tag
                label={name}
                color={tagColorOf(session.metadata, name)}
                onremove={() => void removeTag(name)}
                removeLabel={m.tag_remove({ name })}
              />
            {/if}
          {/each}
        </div>
      {:else}
        <p class="tg-muted">{m.tag_dlg_none_assigned()}</p>
      {/if}
    </div>

    <div class="tg-create-box">
      <label class="visually-hidden" for="tag-dlg-input">
        {m.tag_dlg_input_label()}
      </label>
      <input
        id="tag-dlg-input"
        class="input"
        type="text"
        data-autofocus
        autocomplete="off"
        spellcheck="false"
        placeholder={m.tag_dlg_input_placeholder()}
        bind:value={query}
        onkeydown={onInputKey}
      />
      {#if canCreate}
        <div class="tg-new-row">
          <div
            class="tg-swatches"
            role="radiogroup"
            aria-label={m.tag_dlg_color_label()}
          >
            {#each TAG_COLOR_IDS as color (color)}
              <button
                type="button"
                class={["tg-sw", { on: newColor === color }]}
                role="radio"
                aria-checked={newColor === color ? "true" : "false"}
                aria-label={tagColorLabel(color)}
                title={tagColorLabel(color)}
                style:background="var(--tag-{color}-fg)"
                onclick={() => (newColor = color)}
              ></button>
            {/each}
          </div>
          <button
            type="button"
            class="btn primary sm"
            onclick={() => void createTag()}
          >
            <Icon id="plus" size="sm" />
            <span class="one-line"
              >{m.tag_dlg_create({ name: trimmedQuery })}</span
            >
          </button>
        </div>
      {/if}
    </div>

    <div class="tg-section">
      <div class="tg-label">{m.tag_dlg_list_label()}</div>
      {#if filteredTags.length > 0}
        <div class="tg-list" role="list">
          {#each filteredTags as name (name)}
            {@const checked = hasTag(name)}
            {@const color = tagColorOf(session.metadata, name)}
            {@const count = scopeCounts.get(name) ?? 0}
            <div class="tg-row-wrap" role="listitem">
              <div class="tg-row">
                <button
                  type="button"
                  class={["tg-toggle", { checked }]}
                  role="checkbox"
                  aria-checked={checked ? "true" : "false"}
                  disabled={readOnly}
                  onclick={() => void toggleTag(name)}
                >
                  <span class="tg-check" aria-hidden="true">
                    {#if checked}
                      <Icon id="check" size="sm" />
                    {/if}
                  </span>
                  <Tag label={name} {color} />
                </button>
                <span class="tg-cnt">{count}</span>
                <button
                  type="button"
                  class="tg-dot"
                  aria-label={m.tag_dlg_color_change({ name })}
                  title={m.tag_dlg_color_change({ name })}
                  aria-expanded={recolorTag === name ? "true" : "false"}
                  disabled={readOnly}
                  style:background="var(--tag-{color}-fg)"
                  onclick={() =>
                    (recolorTag = recolorTag === name ? null : name)}
                ></button>
                <button
                  type="button"
                  class="ibtn xs tg-del"
                  aria-label={m.tag_dlg_delete({ name })}
                  title={m.tag_dlg_delete({ name })}
                  disabled={readOnly}
                  onclick={() => requestDeleteTag(name)}
                >
                  <Icon id="delete" size="sm" />
                </button>
              </div>
              {#if recolorTag === name}
                <div
                  class="tg-recolor"
                  role="radiogroup"
                  aria-label={m.tag_dlg_color_change({ name })}
                >
                  {#each TAG_COLOR_IDS as nextColor (nextColor)}
                    <button
                      type="button"
                      class={["tg-sw", { on: color === nextColor }]}
                      role="radio"
                      aria-checked={color === nextColor ? "true" : "false"}
                      aria-label={tagColorLabel(nextColor)}
                      title={tagColorLabel(nextColor)}
                      style:background="var(--tag-{nextColor}-fg)"
                      onclick={() => void changeTagColor(name, nextColor)}
                    ></button>
                  {/each}
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {:else}
        <p class="tg-muted">{m.tag_dlg_empty()}</p>
      {/if}
    </div>
  </Dialog>

  <ConfirmDialog
    open={pendingDeleteTag !== null}
    danger
    title={pendingDeleteTag
      ? m.tag_dlg_delete_title({ name: pendingDeleteTag })
      : ""}
    text={pendingDeleteCount === 1
      ? m.tag_dlg_delete_body_one()
      : m.tag_dlg_delete_body({ count: pendingDeleteCount })}
    okLabel={m.tag_dlg_delete_confirm()}
    cancelLabel={session.labels.cancel}
    onconfirm={() => void confirmDeleteTag()}
    oncancel={() => {
      pendingDeleteTag = null;
    }}
  />
{/key}
