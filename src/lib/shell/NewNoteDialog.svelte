<script lang="ts">
  import Button from "../ui/Button.svelte";
  import Dialog from "../ui/Dialog.svelte";
  import type { Session } from "../state/session.svelte";

  let { session }: { session: Session } = $props();
</script>

<Dialog
  open={session.newNoteOpen}
  title={session.labels.newNote}
  icon="note"
  closeLabel={session.labels.dialogClose}
  hint={session.labels.newNoteHint}
  onOpenChange={(next) => {
    if (!next) session.closeNewNote();
  }}
>
  {#if session.newNoteOpen}
    {#if !session.templateFolderReady}
      <p class="muted">{session.labels.templateFolderUnavailable}</p>
    {/if}
    <ul class="new-choices">
      {#each session.choices as choice, index (`${choice.kind}:${choice.stem}`)}
        <li class="new-choice">
          <button
            type="button"
            class={{ selected: index === session.highlight }}
            aria-current={index === session.highlight ? "true" : undefined}
            onclick={() => {
              session.highlight = index;
              void session.confirmNewNote();
            }}
          >
            {choice.label}
          </button>
          {#if choice.secondary}
            <button
              type="button"
              class="ghost"
              onclick={() => void session.secondaryChoice(index)}
            >
              {choice.secondary}
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#snippet actions()}
    <Button
      variant="secondary"
      label={session.labels.cancel}
      onclick={() => session.closeNewNote()}
    />
  {/snippet}
</Dialog>
