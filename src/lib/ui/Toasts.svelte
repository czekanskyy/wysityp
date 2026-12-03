<script lang="ts">
  import ToastItem from "./ToastItem.svelte";
  import type { Toast } from "../toasts";

  let {
    toasts,
    closeLabel,
    ondismiss,
  }: {
    toasts: readonly Toast[];
    closeLabel: string;
    ondismiss: (id: number) => void;
  } = $props();

  const errors = $derived(toasts.filter((toast) => toast.type === "err"));
  const others = $derived(toasts.filter((toast) => toast.type !== "err"));
</script>

<!-- Some screen readers announce only what changes inside a live region that
     already exists, so the two regions stay mounted and only their lines
     come and go. The visible toasts carry no role of their own. -->
<div class="visually-hidden" role="alert">
  {#each errors as toast (toast.id)}<p>{toast.text}</p>{/each}
</div>
<div class="visually-hidden" role="status">
  {#each others as toast (toast.id)}<p>{toast.text}</p>{/each}
</div>
<div class="toasts">
  {#each toasts as toast (toast.id)}
    <ToastItem {toast} {closeLabel} {ondismiss} />
  {/each}
</div>
