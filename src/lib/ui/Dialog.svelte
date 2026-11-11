<script lang="ts">
  import type { Snippet } from "svelte";
  import { registerLayer } from "../layers";
  import Icon from "./Icon.svelte";
  import IconButton from "./IconButton.svelte";
  import type { IconId } from "./icons";

  // The shared dialog (spec 0011, AC-32): one head, a body, and one foot.
  // The head has a tinted icon, a title, an optional muted line, and a close
  // button. The close button shows only when `closeLabel` is set, so the
  // confirm dialog has none. The foot shows when there is a hint or actions.
  // It is a native `<dialog>`, so the page behind it is inert and Tab stays
  // inside. Esc closes it through the layer registry.
  type Props = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    icon: IconId;
    sub?: string;
    tone?: "danger";
    closeLabel?: string;
    hint?: string;
    role?: "dialog" | "alertdialog";
    cls?: string;
    children?: Snippet;
    actions?: Snippet;
  };

  let {
    open,
    onOpenChange,
    title,
    icon,
    sub,
    tone,
    closeLabel,
    hint,
    role = "dialog",
    cls = "",
    children,
    actions,
  }: Props = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let wasOpen = false;
  let opener: Element | null = null;

  const titleId = `dlg-title-${Math.random().toString(36).slice(2, 8)}`;

  function focusFirst(dialog: HTMLDialogElement) {
    const target =
      dialog.querySelector<HTMLElement>("[data-autofocus]") ??
      dialog.querySelector<HTMLElement>(
        "input:not(:disabled), textarea:not(:disabled), select:not(:disabled), button.primary:not(:disabled), button.danger:not(:disabled)",
      );
    // With nothing to aim at, the box itself takes focus, so a key press on
    // the button that opened the dialog cannot reach that button again.
    (target ?? dialog).focus();
  }

  function onCancel(event: Event) {
    event.preventDefault();
    onOpenChange(false);
  }

  $effect(() => {
    const dialog = dialogEl;
    if (!dialog) return;
    if (open && !wasOpen) {
      opener = document.activeElement;
      dialog.showModal();
      focusFirst(dialog);
    } else if (!open && dialog.open) {
      dialog.close();
      const back = opener;
      opener = null;
      if (back instanceof HTMLElement && back.isConnected) back.focus();
    }
    wasOpen = open;
  });

  $effect(() => {
    const dialog = dialogEl;
    if (!dialog || !open) return;
    const unregister = registerLayer("dialog", () => onOpenChange(false));
    return () => {
      unregister();
    };
  });

  $effect(() => {
    const dialog = dialogEl;
    return () => {
      if (dialog?.open) dialog.close();
    };
  });
</script>

<dialog
  class={["dlg", cls]}
  {role}
  aria-modal="true"
  aria-labelledby={titleId}
  tabindex="-1"
  bind:this={dialogEl}
  oncancel={onCancel}
  onclick={(event) => {
    if (event.target === dialogEl) onOpenChange(false);
  }}
>
  <div class="dlg-head">
    <span class={["dlg-ic", tone]} aria-hidden="true">
      <Icon id={icon} />
    </span>
    <div class="dlg-title">
      <h2 id={titleId}>{title}</h2>
      {#if sub}<p>{sub}</p>{/if}
    </div>
    {#if closeLabel}
      <IconButton
        label={closeLabel}
        icon="close"
        size="sm"
        tip={closeLabel}
        onclick={() => onOpenChange(false)}
      />
    {/if}
  </div>
  {#if children}
    <div class="dlg-body">{@render children()}</div>
  {/if}
  {#if hint || actions}
    <div class="dlg-foot">
      {#if hint}<span class="dlg-hint">{hint}</span>{/if}
      {@render actions?.()}
    </div>
  {/if}
</dialog>
