<script lang="ts">
  import { m } from "../../paraglide/messages.js";
  import { formatLinkMarkup, isValidLinkUrl } from "../links";
  import type { Session } from "../state/session.svelte";
  import Button from "../ui/Button.svelte";
  import Dialog from "../ui/Dialog.svelte";

  // Link insert and edit dialog (spec 0016, AC-1 to AC-3).
  // Validates URLs with strict parity to Rust `media::allowed_link`, mounts
  // `[role="alert"]` only when invalid, shows a live Typst preview, and
  // submits in one undo step returning focus to the editor.

  let { session }: { session: Session } = $props();

  let url = $derived(
    session.linkDialogOpen ? (session.linkContext?.initialUrl ?? "") : "",
  );
  let text = $derived(
    session.linkDialogOpen ? (session.linkContext?.initialText ?? "") : "",
  );
  let showError = $derived(
    session.linkDialogOpen && session.linkContext ? false : false,
  );
  let urlInputEl = $state<HTMLInputElement | null>(null);

  const uid = Math.random().toString(36).slice(2, 8);
  const urlId = `link-url-${uid}`;
  const textId = `link-text-${uid}`;
  const errId = `link-err-${uid}`;

  const isEdit = $derived(session.linkContext?.mode === "edit");

  const copy = $derived.by(() => {
    void session.locale;
    return {
      titleInsert: m.link_title_insert(),
      titleEdit: m.link_title_edit(),
      sub: m.link_sub(),
      urlLabel: m.link_url_label(),
      urlPlaceholder: m.link_url_placeholder(),
      textLabel: m.link_text_label(),
      textPlaceholder: m.link_text_placeholder(),
      codeLabel: m.link_code_label(),
      hint: m.link_hint(),
      insert: m.link_insert(),
      save: m.link_save(),
      errEmpty: m.link_err_empty(),
      errInvalid: m.link_err_invalid(),
      cancel: m.cancel(),
      close: m.dlg_close(),
    };
  });

  const error = $derived.by(() => {
    if (!showError) return "";
    if (url.trim() === "") return copy.errEmpty;
    if (!isValidLinkUrl(url)) return copy.errInvalid;
    return "";
  });

  const preview = $derived(formatLinkMarkup(url.trim() || "https://", text));

  function submit() {
    if (!isValidLinkUrl(url)) {
      showError = true;
      urlInputEl?.focus();
      return;
    }
    session.applyLink(url.trim(), text);
  }

  function onInputKey(event: KeyboardEvent) {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  }
</script>

<Dialog
  open={session.linkDialogOpen}
  title={isEdit ? copy.titleEdit : copy.titleInsert}
  sub={copy.sub}
  icon="link"
  cls="ins-link"
  closeLabel={copy.close}
  hint={copy.hint}
  onOpenChange={(next) => {
    if (!next) session.closeLinkDialog();
  }}
>
  {#if session.linkDialogOpen}
    <div class="dlg-field">
      <label for={urlId}>{copy.urlLabel}</label>
      <input
        bind:this={urlInputEl}
        id={urlId}
        class="dlg-input"
        type="text"
        data-autofocus
        autocomplete="off"
        spellcheck="false"
        placeholder={copy.urlPlaceholder}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? errId : undefined}
        value={url}
        oninput={(event) => {
          url = event.currentTarget.value;
        }}
        onkeydown={onInputKey}
      />
      {#if error}
        <p class="dlg-err" role="alert" id={errId}>{error}</p>
      {/if}
    </div>
    <div class="dlg-field">
      <label for={textId}>{copy.textLabel}</label>
      <input
        id={textId}
        class="dlg-input"
        type="text"
        autocomplete="off"
        placeholder={copy.textPlaceholder}
        value={text}
        oninput={(event) => {
          text = event.currentTarget.value;
        }}
        onkeydown={onInputKey}
      />
    </div>
    <div class="dlg-field">
      <span class="dlg-field-label">{copy.codeLabel}</span>
      <pre class="codebox">{preview}</pre>
    </div>
  {/if}
  {#snippet actions()}
    <Button
      variant="secondary"
      label={copy.cancel}
      onclick={() => session.closeLinkDialog()}
    />
    <Button
      variant="primary"
      label={isEdit ? copy.save : copy.insert}
      onclick={submit}
    />
  {/snippet}
</Dialog>
