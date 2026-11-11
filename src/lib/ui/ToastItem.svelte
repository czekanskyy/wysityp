<script lang="ts">
  import Button from "./Button.svelte";
  import Icon from "./Icon.svelte";
  import IconButton from "./IconButton.svelte";
  import type { IconId } from "./icons";
  import {
    TOAST_FADE_MS,
    createToastTimer,
    toastLifetime,
    type Toast,
    type ToastType,
  } from "../toasts";

  let {
    toast,
    closeLabel,
    ondismiss,
  }: {
    toast: Toast;
    closeLabel: string;
    ondismiss: (id: number) => void;
  } = $props();

  const icons: Record<ToastType, IconId> = {
    ok: "check",
    warn: "warning",
    err: "error",
    info: "info",
  };

  // A toast is built once per id, so the first values are the ones it keeps.
  // svelte-ignore state_referenced_locally
  const lifetime = toastLifetime(toast.action !== undefined);
  let leaving = $state(false);
  let hovered = $state(false);
  let focused = $state(false);
  const held = $derived(hovered || focused);

  let fadeTimer: ReturnType<typeof setTimeout> | undefined;
  function leave() {
    if (leaving) return;
    leaving = true;
    fadeTimer = setTimeout(() => ondismiss(toast.id), TOAST_FADE_MS);
  }
  const timer = createToastTimer(lifetime, leave);

  $effect(() => {
    if (held) timer.pause();
    else timer.resume();
  });
  $effect(() => () => {
    timer.cancel();
    clearTimeout(fadeTimer);
  });

  function runAction() {
    toast.action?.run();
    timer.cancel();
    leave();
  }

  function close() {
    timer.cancel();
    leave();
  }
</script>

<div
  class={["toast", toast.type, { out: leaving }]}
  role={toast.type === "err" ? "alert" : "status"}
  onmouseenter={() => (hovered = true)}
  onmouseleave={() => (hovered = false)}
  onfocusin={() => (focused = true)}
  onfocusout={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null))
      focused = false;
  }}
>
  <span class="toast-ic"><Icon id={icons[toast.type]} size="sm" /></span>
  <span class="toast-msg">{toast.text}</span>
  {#if toast.action}
    <Button
      variant="secondary"
      size="sm"
      label={toast.action.label}
      onclick={runAction}
    />
  {/if}
  <IconButton label={closeLabel} icon="close" size="sm" onclick={close} />
  <span
    class="toast-bar"
    class:held
    aria-hidden="true"
    style:animation-duration="{lifetime}ms"
  ></span>
</div>
