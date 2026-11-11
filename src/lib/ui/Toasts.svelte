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
</script>

<div class="toasts">
  {#each toasts as toast (toast.id)}
    <ToastItem {toast} {closeLabel} {ondismiss} />
  {/each}
</div>
