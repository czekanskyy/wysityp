<script lang="ts">
  import { onMount } from "svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  import Icon from "../ui/Icon.svelte";
  import Menu from "../ui/Menu.svelte";
  import type { Session } from "../state/session.svelte";

  let { session }: { session: Session } = $props();

  const copy = $derived(session.startCopy);

  // The folder may have changed since the last visit, so read it again.
  onMount(() => {
    void session.refreshStart();
  });
</script>

<div class="home">
  <div class="home-in">
    <header>
      <div class="home-top">
        <p class="eyebrow">{copy.eyebrow}</p>
        {#if session.tabs.length > 0}
          <button
            type="button"
            class="btn secondary sm home-back"
            title={copy.backTitle}
            onclick={() => session.backToTabs()}
          >
            <Icon id="arrowLeft" size="sm" />
            <span class="one-line">{copy.back}</span>
            <span class="cnt">{session.tabs.length}</span>
          </button>
        {/if}
      </div>
      <h1>{copy.greeting}</h1>
      <div class="btns">
        <Button
          variant="primary"
          icon="plus"
          label={copy.newNote}
          shortcut={session.shortcutFor("new-note")}
          onclick={() => void session.requestNewNote()}
        />
        <Button
          variant="secondary"
          icon="openFolder"
          label={copy.openOther}
          onclick={() => void session.openFolder()}
        />
        <Button
          variant="ghost"
          icon="note"
          label={copy.openFile}
          onclick={() => void session.openLoose()}
        />
      </div>
    </header>

    {#if session.startTemplates.length > 0}
      <section aria-labelledby="home-templates">
        <div class="sec-h"><h2 id="home-templates">{copy.templates}</h2></div>
        <div class="grid3">
          {#each session.startTemplates as item (`${item.choice.kind}:${item.choice.stem}`)}
            <Card
              title={item.title}
              meta={item.meta}
              description={item.description}
              onclick={() => void session.startFromTemplate(item.choice)}
            />
          {/each}
        </div>
      </section>
    {/if}

    <section aria-labelledby="home-recent">
      <div class="sec-h">
        <h2 id="home-recent">
          {session.startTagFilter && copy.tagFiltered
            ? copy.tagFiltered(session.startTagFilter)
            : copy.recent}
        </h2>
      </div>
      <!-- A set filter keeps the row, so a tag that lost its last note can
      still be cleared with "All". -->
      {#if (session.startTags?.length ?? 0) > 0 || session.startTagFilter}
        <div class="home-tags" role="group" aria-label={copy.tagsLabel ?? ""}>
          <button
            type="button"
            class={["tag", "gray", { pressed: !session.startTagFilter }]}
            aria-pressed={!session.startTagFilter ? "true" : "false"}
            onclick={() => session.setStartTagFilter(null)}
          >
            <span class="tag-text one-line">{copy.tagAll}</span>
          </button>
          {#each session.startTags ?? [] as item (item.name)}
            {@const active = session.startTagFilter === item.name}
            <button
              type="button"
              class={["tag", item.color, { pressed: active }]}
              aria-pressed={active ? "true" : "false"}
              onclick={() =>
                session.setStartTagFilter(active ? null : item.name)}
            >
              <span class="tag-text one-line">{item.name}</span>
            </button>
          {/each}
        </div>
      {/if}
      {#if session.recentError && !session.startTagFilter}
        <p class="empty">{session.recentError}</p>
      {:else if session.startRecents.length > 0}
        <div class="grid2">
          {#each session.startRecents as item (item.path)}
            <Card
              title={item.name}
              meta={item.where}
              icon={item.icon ?? "note"}
              iconColor={item.iconColor}
              onclick={() => void session.openNote(item.path)}
            >
              {#snippet actions()}
                <Menu
                  label={copy.more}
                  icon="more"
                  entries={session.startCardMenu(item.path)}
                />
              {/snippet}
            </Card>
          {/each}
        </div>
      {:else if session.startTagFilter && copy.tagEmpty}
        <p class="empty">{copy.tagEmpty(session.startTagFilter)}</p>
      {:else if session.recentPending}
        <p class="empty">{copy.loading}</p>
      {:else}
        <p class="empty">{copy.recentEmpty}</p>
      {/if}
    </section>
  </div>
</div>
