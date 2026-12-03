<script lang="ts">
  import Button from "./Button.svelte";
  import Dialog from "./Dialog.svelte";

  // The confirm dialog (spec 0011, AC-32): 26 rem wide, a title, a text, an
  // optional alternative button on the left, Anuluj, and OK. The danger
  // variant has a danger icon and a danger OK, and opens with focus on
  // Anuluj. It has no close button. It closes with Anuluj or Esc, and both
  // call `oncancel`.
  let {
    open,
    title,
    text,
    okLabel,
    cancelLabel,
    altLabel,
    danger = false,
    onconfirm,
    oncancel,
    onalt,
  }: {
    open: boolean;
    title: string;
    text: string;
    okLabel: string;
    cancelLabel: string;
    altLabel?: string;
    danger?: boolean;
    onconfirm: () => void;
    oncancel: () => void;
    onalt?: () => void;
  } = $props();
</script>

<Dialog
  {open}
  {title}
  icon={danger ? "warning" : "info"}
  tone={danger ? "danger" : undefined}
  role="alertdialog"
  cls="confirm"
  onOpenChange={(next) => {
    if (!next) oncancel();
  }}
>
  <p>{text}</p>
  {#snippet actions()}
    {#if altLabel}
      <span class="dlg-alt">
        <Button variant="ghost" label={altLabel} onclick={() => onalt?.()} />
      </span>
    {/if}
    <!-- A danger confirm opens on Anuluj, so a held or repeated Enter from
         the menu that opened it cannot confirm a delete nobody read. -->
    <Button
      variant="secondary"
      label={cancelLabel}
      autofocus={danger}
      onclick={oncancel}
    />
    <Button
      variant={danger ? "danger" : "primary"}
      label={okLabel}
      onclick={onconfirm}
    />
  {/snippet}
</Dialog>
