<script lang="ts">
  import { m } from "../../paraglide/messages.js";
  import { lookupTags, tagColorOf } from "../metadata";
  import Icon from "../ui/Icon.svelte";
  import Tag from "../ui/Tag.svelte";
  import { crumbParts, type TabModel } from "../tabs";
  import type { Session } from "../state/session.svelte";

  let { session, tab }: { session: Session; tab: TabModel } = $props();

  const copy = $derived(session.tabsCopy);
  const parts = $derived(crumbParts(tab, session.rootName));
  const taggable = $derived(tab.kind !== "template");
  const noteTags = $derived(
    taggable && session.metadata ? lookupTags(session.metadata, tab.key) : [],
  );
  const readOnly = $derived(session.metadata?.read_only ?? false);
</script>

<div class="topbar">
  <nav class="crumbs" aria-label={copy.crumbs}>
    {#each parts as part, index (index)}
      {#if part.kind === "root"}
        <button type="button" onclick={() => session.revealFolder("")}>
          {part.label}
        </button>
      {:else if part.kind === "folder"}
        <button type="button" onclick={() => session.revealFolder(part.path)}>
          {part.label}
        </button>
      {:else if part.kind === "drafts"}
        <button type="button" onclick={() => session.revealTab(tab.id)}>
          {copy.drafts}
        </button>
      {:else if part.kind === "loose"}
        <span class="loose" title={copy.looseTitle}>
          <Icon id="warning" size="sm" />{copy.loose}
        </span>
      {:else}
        <span title={part.path}>{part.label}</span>
      {/if}
      <span aria-hidden="true">/</span>
    {/each}
    <span class="cur" aria-current="page">{session.tabLabel(tab)}</span>
  </nav>
  <div class="top-end">
    {#if taggable}
      <div class="top-tags">
        {#each noteTags as name (name)}
          <span class="wt-tag" title={m.tag_filter_tip({ name })}>
            {#if readOnly}
              <Tag
                label={name}
                color={tagColorOf(session.metadata, name)}
                onclick={() => session.openPaletteMode("#", name)}
              />
            {:else}
              <Tag
                label={name}
                color={tagColorOf(session.metadata, name)}
                onclick={() => session.openPaletteMode("#", name)}
                onremove={() => void session.removeNoteTag(tab.key, name)}
                removeLabel={m.tag_remove({ name })}
              />
            {/if}
          </span>
        {/each}
        <button
          type="button"
          class="tag-add"
          title={m.tag_add_tip()}
          onclick={() => session.openTagDialog(tab.key, session.tabLabel(tab))}
        >
          {m.tag_add_btn()}
        </button>
      </div>
    {/if}
    <button
      type="button"
      class="btn ghost sm"
      title={copy.pdf}
      disabled={tab.kind === "template" || session.exporting}
      onclick={() => void session.exportPdf()}
    >
      <Icon id="pdf" size="sm" />PDF
    </button>
  </div>
</div>
