<script lang="ts">
  import { fileName } from "../tabs";
  import Icon from "../ui/Icon.svelte";
  import Kbd from "../ui/Kbd.svelte";
  import type { Session } from "../state/session.svelte";

  let { session }: { session: Session } = $props();

  const copy = $derived(session.welcomeCopy);
</script>

<div class="welcome">
  {#if session.tabs.length > 0}
    <button
      type="button"
      class="btn secondary sm welcome-back"
      title={copy.backTitle}
      onclick={() => session.backToTabs()}
    >
      <Icon id="arrowLeft" size="sm" />
      <span class="one-line">{copy.back}</span>
      <span class="cnt">{session.tabs.length}</span>
    </button>
  {/if}
  <div class="welcome-in">
    <div class="brand">
      <span class="mark" aria-hidden="true">W</span>
      <div>
        <h1>{copy.appName}</h1>
        <p class="sub">{copy.line}</p>
      </div>
    </div>

    <div class="act-list">
      <button
        type="button"
        class="act-row"
        onclick={() => void session.requestNewNote()}
      >
        <Icon id="plus" />
        <span class="l">{copy.newNote}</span>
        <Kbd keys={session.shortcutFor("new-note")} />
      </button>
      <button
        type="button"
        class="act-row"
        onclick={() => void session.openLoose()}
      >
        <Icon id="note" />
        <span class="l">{copy.openNote}</span>
        <Kbd keys={session.shortcutFor("open-note")} />
      </button>
      <button
        type="button"
        class="act-row"
        onclick={() => void session.openFolder()}
      >
        <Icon id="openFolder" />
        <span class="l">{copy.openFolder}</span>
        <Kbd keys={session.shortcutFor("open-folder")} />
      </button>
    </div>

    <section class="welcome-recent" aria-labelledby="welcome-recent-heading">
      <p class="eyebrow" id="welcome-recent-heading">{copy.recent}</p>
      {#if session.recentError && session.recentFolders.length === 0}
        <p class="muted">{session.recentError}</p>
      {:else if session.recentPending && session.recentFolders.length === 0}
        <p class="muted">{copy.loading}</p>
      {:else if session.recentFolders.length === 0 && session.welcomeItems.length === 0}
        <p class="muted">{copy.empty}</p>
      {:else}
        <ul>
          {#each session.recentFolders as folder (folder.path)}
            <li>
              <button
                type="button"
                class="recent-row"
                onclick={() =>
                  void session.openRecentFolder(folder.index, folder.name)}
              >
                <Icon id="folder" />
                <span class="n one-line">{folder.name}</span>
                <span class="p one-line">{folder.path}</span>
              </button>
            </li>
          {/each}
          {#each session.welcomeItems as path (path)}
            <li>
              <button
                type="button"
                class="recent-row"
                onclick={() => void session.openNote(path)}
              >
                <Icon id="note" />
                <span class="n one-line">{fileName(path)}</span>
                <span class="p one-line">{path}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <p class="welcome-foot">
      {#each session.welcomeKeys as part, index (index)}
        {#if "keys" in part}
          <Kbd keys={part.keys} />
        {:else}
          {part.text}
        {/if}
      {/each}
    </p>
  </div>
</div>
