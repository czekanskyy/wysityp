<script lang="ts">
  import { m } from "../../paraglide/messages.js";
  import Icon from "../ui/Icon.svelte";
  import { countWords } from "../statusbar";
  import type { Session } from "../state/session.svelte";

  let { session }: { session: Session } = $props();

  /** A pause in typing before the words are counted again. */
  const WORDS_IDLE_MS = 300;

  const copy = $derived(session.statusCopy);
  const statusPin = $derived(session.pinInfo("status"));
  const save = $derived(session.statusSave);
  const tab = $derived(session.active);
  const counts = $derived(session.diagnosticCounts);
  const saveWord = $derived(copy[save]);
  const pbKeys = $derived(session.shortcutFor("toggle-problems"));
  const gotoKeys = $derived(session.shortcutFor("go-to-line"));
  const caretTip = $derived.by(() => {
    void session.locale;
    return gotoKeys.length > 0
      ? m.sb_caret_goto_tip({ shortcut: gotoKeys.join("+") })
      : m.action_go_to_line();
  });
  const problemsTitle = $derived.by(() => {
    const base = session.problemsOpen ? copy.pbCollapse : copy.pbExpand;
    return pbKeys.length > 0 ? `${base} (${pbKeys.join("+")})` : base;
  });

  let words = $state(0);
  let countedTab = -1;

  // The count follows the note text on a short idle delay. A switch to
  // another tab counts at once, so the number never shows the last note's.
  $effect(() => {
    const id = session.activeId;
    const text = tab?.text ?? "";
    const locale = session.locale;
    const wait = id === countedTab ? WORDS_IDLE_MS : 0;
    const timer = setTimeout(() => {
      countedTab = id;
      words = countWords(text, locale);
    }, wait);
    return () => clearTimeout(timer);
  });
</script>

<footer class="status" data-save={save}>
  <button
    type="button"
    class="save"
    title={copy.saveNow}
    onclick={() => void session.saveFromStatus()}
  >
    <span class="save-dot" aria-hidden="true"></span>
    <span role="status">{saveWord}</span>
  </button>
  {#if tab && tab.kind === "template"}
    <span class="path si">{session.statusPath}</span>
  {:else if tab}
    <button
      type="button"
      class="path"
      title={copy.copyPath}
      onclick={() => void session.copyPath(tab.id)}
    >
      {session.statusPath}
    </button>
  {/if}
  <span class="gap"></span>
  <button
    type="button"
    class="si si-btn"
    title={caretTip}
    disabled={!tab}
    onclick={() => session.openPaletteMode(":")}
  >
    {copy.caret(session.caret.line, session.caret.column)}
  </button>
  <span class="si">{copy.words(words)}</span>
  <span class="si">{copy.typst(session.settings?.typst_version ?? "")}</span>
  <button
    type="button"
    class="pb-btn"
    aria-expanded={session.problemsOpen}
    aria-controls="problems-panel"
    title={problemsTitle}
    onclick={() => session.toggleProblems()}
  >
    {#if counts.errors > 0}
      <span class="err-cnt">
        <Icon id="error" size="sm" />{copy.errors(counts.errors)}
      </span>
    {/if}
    {#if counts.warnings > 0}
      <span class="warn-cnt">
        <Icon id="warning" size="sm" />{copy.warnings(counts.warnings)}
      </span>
    {/if}
    {#if counts.errors === 0 && counts.warnings === 0}
      <span class="ok-cnt"><Icon id="check" size="sm" />{copy.clean}</span>
    {/if}
    <Icon id={session.problemsOpen ? "chevronDown" : "chevronUp"} size="sm" />
  </button>
  <button
    type="button"
    class="st-pin float-only"
    aria-label={statusPin.label}
    title={statusPin.tip}
    aria-pressed={statusPin.pinned ? "true" : "false"}
    onclick={() => void session.togglePanelPin("status")}
  >
    <Icon id={statusPin.pinned ? "pin" : "pinOff"} size="sm" />
  </button>
</footer>
