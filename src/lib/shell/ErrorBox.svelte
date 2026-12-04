<script lang="ts">
  import { byteOffsetToUtf16 } from "../render";
  import { diagnosticApplies } from "../spans";
  import { caretFromOffset } from "../statusbar";
  import type { Session } from "../state/session.svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";

  let { session }: { session: Session } = $props();

  const copy = $derived(session.errorBoxCopy);

  const info = $derived.by(() => {
    if (session.problemsOpen) return null;
    const tab = session.active;
    if (!tab) return null;
    const entry = session.tabDiagnostics[tab.id];
    const list = entry !== undefined ? entry.diagnostics : session.diagnostics;
    const errors = list.filter((item) => item.severity === "error");
    const first = errors[0];
    if (!first) return null;

    const sentSource = entry?.sentSource ?? tab.text;
    const notePath = tab.kind === "template" ? "" : tab.key;
    let location = first.file;
    if (diagnosticApplies(first.file, notePath)) {
      const offset = byteOffsetToUtf16(sentSource, first.start);
      const place = caretFromOffset(sentSource, offset);
      location = copy.location(place.line, place.column);
    }

    return {
      tabId: tab.id,
      diagnostic: first,
      location,
      more: errors.length > 1 ? ` (+${errors.length - 1})` : "",
    };
  });
</script>

{#if info}
  <div class="diag-box" role="status">
    <span class="ic"><Icon id="error" size="sm" /></span>
    <div class="diag-body">
      <b>{info.location}{info.more}</b> – {info.diagnostic.message}
      <div class="muted diag-sub">{copy.reassurance}</div>
    </div>
    <div class="acts">
      <Button
        variant="secondary"
        size="sm"
        label={copy.go}
        onclick={() =>
          void session.jumpToTabDiagnostic(info.tabId, info.diagnostic)}
      />
    </div>
  </div>
{/if}
