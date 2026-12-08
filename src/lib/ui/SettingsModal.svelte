<script lang="ts">
  import {
    ACCENTS,
    type AppAccent,
    type AppTheme,
    type PreviewLook,
    type SettingsView,
    type UiSize,
  } from "../appearance";
  import { RENDER_FONT_CHOICES, SOURCE_FONT_CHOICES } from "../fonts";
  import type {
    PackageInfo,
    SettingChange,
    SettingsFileText,
  } from "../../bindings";
  import type { ActionGroup, LabelKey } from "../actions";
  import {
    LINE_HEIGHT_RANGE,
    PDF_MARGIN_RANGE,
    PDF_PAPERS,
    RENDER_SIZE_RANGE,
    SOURCE_SIZE_RANGE,
    type StepRange,
    atMax,
    atMin,
    formatDecimal,
    formatLineHeight,
    formatSeconds,
    stepValue,
  } from "../editorSettings";
  import type { AppLocale } from "../locale";
  import { registerLayer } from "../layers";
  import { AUTOSAVE_DELAYS, type NoteView } from "../noteSafety";
  import { hintParts, type SettingsCopy } from "../settingsLabels";
  import Icon from "./Icon.svelte";
  import type { IconId } from "./icons";
  import SegmentedControl from "./SegmentedControl.svelte";
  import SettingsAbout from "./SettingsAbout.svelte";
  import SettingsDictionary from "./SettingsDictionary.svelte";
  import SettingsFiles from "./SettingsFiles.svelte";
  import SettingsPreview from "./SettingsPreview.svelte";
  import SettingsPackages from "./SettingsPackages.svelte";
  import SettingsPrivacy from "./SettingsPrivacy.svelte";
  import SettingsShortcuts from "./SettingsShortcuts.svelte";
  import Stepper from "./Stepper.svelte";
  import type { NotePageColor, SegmentOptions } from "./types";

  type SectionId =
    | "general"
    | "appearance"
    | "keys"
    | "editor"
    | "page"
    | "pdf"
    | "packages"
    | "files"
    | "privacy"
    | "about";
  type NavGroup = {
    label: string;
    items: { id: SectionId; label: string; icon: IconId }[];
  };

  const PAGE_IDS: readonly NotePageColor[] = [
    "white",
    "beige",
    "graphite",
    "oled",
  ];

  let {
    open,
    restore,
    copy,
    view,
    look,
    error,
    onClose,
    onFocusFallback,
    onLocale,
    onTheme,
    onAccent,
    onUiSize,
    onPageColor,
    onPageFollow,
    onRestoreTabs,
    onFonts,
    onSetting,
    onStartView,
    keys,
    actionLabels,
    actionGroups,
    onKeys,
    onRecording,
    onListPackages,
    onClearPackages,
    onListDictionary,
    onAddDictionaryWord,
    onRemoveDictionaryWord,
    onChangeDraftsDir,
    onReadSettingsFile,
    shortcutKeys,
    onAppVersion,
    onShowShortcuts,
  }: {
    open: boolean;
    restore: HTMLElement | null;
    copy: SettingsCopy;
    view: SettingsView;
    look: PreviewLook;
    error: string;
    onClose: () => void;
    onFocusFallback: () => void;
    onLocale: (next: AppLocale) => void;
    onTheme: (next: AppTheme) => void;
    onAccent: (next: AppAccent) => void;
    onUiSize: (next: UiSize) => void;
    onPageColor: (next: NotePageColor) => void;
    onPageFollow: (next: boolean) => void;
    onRestoreTabs: (next: boolean) => void;
    onFonts: (source: string, render: string) => void;
    onSetting: (change: SettingChange) => void;
    onStartView: (next: NoteView) => void;
    keys: Record<string, string>;
    actionLabels: Record<LabelKey, string>;
    actionGroups: Record<ActionGroup, string>;
    onKeys: (next: Record<string, string>) => void;
    onRecording: (on: boolean) => void;
    onListPackages: () => Promise<PackageInfo[]>;
    onClearPackages: () => Promise<number>;
    onListDictionary: () => Promise<string[]>;
    onAddDictionaryWord: (word: string) => Promise<string[]>;
    onRemoveDictionaryWord: (word: string) => Promise<string[]>;
    onChangeDraftsDir: () => Promise<number | null>;
    onReadSettingsFile: () => Promise<SettingsFileText>;
    shortcutKeys: readonly string[];
    onAppVersion: () => Promise<string>;
    onShowShortcuts: () => void;
  } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let navEl = $state<HTMLElement | null>(null);
  let mainEl = $state<HTMLElement | null>(null);
  let section = $state<SectionId>("general");
  let recording = false;
  let clearAsk = $state(false);
  let fileShown = $state(false);
  let wasOpen = false;
  // The last input before the modal opened. When it was not the keyboard,
  // the section that gets focus shows no ring until a key is pressed.
  let lastInputKey = true;
  let quiet = $state(false);

  const nav = $derived<NavGroup[]>([
    {
      label: copy.groupApp,
      items: [
        { id: "general", label: copy.general, icon: "settings" },
        { id: "appearance", label: copy.appearance, icon: "palette" },
        { id: "keys", label: copy.keys, icon: "keyboard" },
      ],
    },
    {
      label: copy.groupWriting,
      items: [
        { id: "editor", label: copy.editor, icon: "code" },
        { id: "page", label: copy.page, icon: "type" },
      ],
    },
    {
      label: copy.groupFiles,
      items: [
        { id: "pdf", label: copy.pdf, icon: "pdf" },
        { id: "packages", label: copy.packages, icon: "package" },
        { id: "files", label: copy.files, icon: "folder" },
      ],
    },
    {
      label: copy.groupOther,
      items: [
        { id: "privacy", label: copy.privacy, icon: "shield" },
        { id: "about", label: copy.about, icon: "info" },
      ],
    },
  ]);

  const localeOptions = $derived([
    { value: "pl", label: copy.languagePl },
    { value: "en", label: copy.languageEn },
  ] as SegmentOptions);

  const themeOptions = $derived([
    { value: "system", label: copy.themeSystem, icon: "monitor" },
    { value: "light", label: copy.themeLight, icon: "light" },
    { value: "dark", label: copy.themeDark, icon: "dark" },
  ] as SegmentOptions);

  const sizeOptions = $derived([
    { value: "s", label: copy.uiSizes.s },
    { value: "m", label: copy.uiSizes.m },
    { value: "l", label: copy.uiSizes.l },
  ] as SegmentOptions);

  const toolbarOptions = $derived([
    { value: "compact", label: copy.toolbarCompact },
    { value: "full", label: copy.toolbarFull },
  ] as SegmentOptions);

  const viewOptions = $derived([
    { value: "source", label: copy.views.source },
    { value: "split", label: copy.views.split },
    { value: "rendered", label: copy.views.rendered },
  ] as SegmentOptions);

  const alignOptions = $derived([
    { value: "left", label: copy.alignLeft },
    { value: "justify", label: copy.alignJustify },
  ] as SegmentOptions);

  function listed(choices: readonly string[], value: string): boolean {
    return choices.some((choice) => choice === value);
  }

  function fontChoices(choices: readonly string[], current: string): string[] {
    return listed(choices, current) ? [...choices] : [...choices, current];
  }

  let sourceDraft = $derived(
    listed(SOURCE_FONT_CHOICES, view.sourceFont) ? "" : view.sourceFont,
  );
  let renderDraft = $derived(
    listed(RENDER_FONT_CHOICES, view.renderFont) ? "" : view.renderFont,
  );

  function commitCustom(kind: "source" | "render") {
    const draft = (kind === "source" ? sourceDraft : renderDraft).trim();
    const current = kind === "source" ? view.sourceFont : view.renderFont;
    if (!draft || draft === current) {
      const choices =
        kind === "source" ? SOURCE_FONT_CHOICES : RENDER_FONT_CHOICES;
      const shown = listed(choices, current) ? "" : current;
      if (kind === "source") sourceDraft = shown;
      else renderDraft = shown;
      return;
    }
    if (kind === "source") onFonts(draft, view.renderFont);
    else onFonts(view.sourceFont, draft);
  }

  function onCustomKey(kind: "source" | "render", event: KeyboardEvent) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    commitCustom(kind);
  }

  /** Arrow keys walk a radio group, as in a native radio set. */
  function step<T>(event: KeyboardEvent, values: readonly T[], current: T) {
    const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
    const back = event.key === "ArrowLeft" || event.key === "ArrowUp";
    if (!forward && !back && event.key !== "Home" && event.key !== "End") {
      return undefined;
    }
    event.preventDefault();
    event.stopPropagation();
    let index = Math.max(0, values.indexOf(current));
    if (event.key === "Home") index = 0;
    else if (event.key === "End") index = values.length - 1;
    else if (forward) index = (index + 1) % values.length;
    else index = (index - 1 + values.length) % values.length;
    const group = event.currentTarget as HTMLElement;
    queueMicrotask(() =>
      group.querySelectorAll<HTMLElement>('[role="radio"]')[index]?.focus(),
    );
    return values[index];
  }

  function onAccentKey(event: KeyboardEvent) {
    const next = step(event, ACCENTS, view.accent);
    if (next !== undefined && next !== view.accent) onAccent(next);
  }

  const UI_STYLES = ["fixed", "float"] as const;

  function onUiStyleKey(event: KeyboardEvent) {
    const next = step(event, UI_STYLES, view.uiStyle);
    if (next !== undefined && next !== view.uiStyle) {
      onSetting({ key: "ui_style", value: next });
    }
  }

  function onPageKey(event: KeyboardEvent) {
    const next = step(event, PAGE_IDS, view.shownPage);
    if (next !== undefined) choosePage(next);
  }

  function choosePage(next: NotePageColor) {
    // A swatch picks a colour by hand, so it turns matching off first.
    if (view.pageFollow) onPageFollow(false);
    if (next !== view.pageColor) onPageColor(next);
  }

  type StepKey = "source_size" | "render_size" | "line_height" | "pdf_margin";

  // The value each stepper last asked for. Rust answers a moment later, so a
  // second click before then steps from this value, not from the old one.
  const requested: Partial<Record<StepKey, number>> = {};

  function shown(): Record<StepKey, number> {
    return {
      source_size: view.prefs.sourceSize,
      render_size: view.prefs.renderSize,
      line_height: view.prefs.lineHeight,
      pdf_margin: view.pdf.marginCm,
    };
  }

  function stepSetting(key: StepKey, range: StepRange, direction: 1 | -1) {
    const from = requested[key] ?? shown()[key];
    const value = stepValue(from, direction, range);
    if (value === from) return;
    requested[key] = value;
    onSetting({ key, value });
  }

  const stepSourceSize = (direction: 1 | -1) =>
    stepSetting("source_size", SOURCE_SIZE_RANGE, direction);
  const stepRenderSize = (direction: 1 | -1) =>
    stepSetting("render_size", RENDER_SIZE_RANGE, direction);
  const stepLineHeight = (direction: 1 | -1) =>
    stepSetting("line_height", LINE_HEIGHT_RANGE, direction);
  const stepPdfMargin = (direction: 1 | -1) =>
    stepSetting("pdf_margin", PDF_MARGIN_RANGE, direction);

  $effect(() => {
    // Once the saved value is the one asked for, or a write failed, the
    // shown value is the truth again.
    const failed = error !== "";
    const now = shown();
    for (const key of Object.keys(requested) as StepKey[]) {
      if (failed || now[key] === requested[key]) delete requested[key];
    }
  });

  function chooseSection(next: SectionId) {
    section = next;
    clearAsk = false;
    fileShown = false;
    mainEl?.scrollTo({ top: 0 });
  }

  // One Esc step: the inner states first, then the modal itself. The layer
  // registry (layers.ts) calls it, and so does the native cancel event.
  function escape() {
    // Esc while a shortcut is being recorded only stops the recording.
    if (recording) return;
    // Esc while the cache question is open only answers it with no.
    if (clearAsk) {
      clearAsk = false;
      return;
    }
    // Esc while the settings file is shown only hides it.
    if (fileShown) {
      fileShown = false;
      return;
    }
    onClose();
  }

  function onCancel(event: Event) {
    event.preventDefault();
    escape();
  }

  $effect(() => {
    if (!open) return;
    return registerLayer("settings", escape);
  });

  // A press that starts in the box (a drag out to the scrim) or that ends a
  // shortcut recording must not close the modal with the click after it.
  let keepOpenOnClick = false;

  function onDialogDown(event: MouseEvent) {
    keepOpenOnClick = event.target !== dialogEl || recording;
  }

  function onDialogClick(event: MouseEvent) {
    const keep = keepOpenOnClick;
    keepOpenOnClick = false;
    // Only the scrim around the box reports the dialog itself as target.
    if (event.target === dialogEl && !keep) onClose();
  }

  function focusCurrent() {
    navEl?.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
  }

  $effect(() => {
    const byKey = () => (lastInputKey = true);
    const byPointer = () => (lastInputKey = false);
    window.addEventListener("keydown", byKey, true);
    window.addEventListener("pointerdown", byPointer, true);
    return () => {
      window.removeEventListener("keydown", byKey, true);
      window.removeEventListener("pointerdown", byPointer, true);
    };
  });

  $effect(() => {
    const dialog = dialogEl;
    if (!dialog) return;
    if (open && !wasOpen) {
      quiet = !lastInputKey;
      if (!dialog.open) dialog.showModal();
      queueMicrotask(focusCurrent);
    } else if (!open && dialog.open) {
      dialog.close();
      clearAsk = false;
      fileShown = false;
      if (restore?.isConnected) restore.focus();
      else onFocusFallback();
    }
    wasOpen = open;
  });
</script>

{#snippet hint(text: string, id?: string)}
  <p class="hint" {id}>
    {#each hintParts(text) as part, index (index)}{#if part.code}<code
          >{part.text}</code
        >{:else}{part.text}{/if}{/each}
  </p>
{/snippet}

{#snippet switchButton(
  checked: boolean,
  label: string,
  onchange: (next: boolean) => void,
  describedBy?: string,
)}
  <button
    type="button"
    class="sw"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    aria-describedby={describedBy}
    onclick={() => onchange(!checked)}
  ></button>
{/snippet}

<dialog
  class="settings-modal"
  aria-label={copy.title}
  bind:this={dialogEl}
  class:quiet
  oncancel={onCancel}
  onkeydown={() => (quiet = false)}
  onmousedown={onDialogDown}
  onclick={onDialogClick}
>
  <div class="settings">
    <nav class="st-nav" aria-label={copy.navLabel} bind:this={navEl}>
      <button
        type="button"
        class="back"
        title={copy.closeTitle}
        onclick={onClose}
      >
        <Icon id="close" size="sm" />{copy.close}<span
          class="esc"
          aria-hidden="true">{copy.closeKey}</span
        >
      </button>
      {#each nav as group (group.label)}
        <div class="grp" aria-hidden="true">{group.label}</div>
        <ul aria-label={group.label}>
          {#each group.items as item (item.id)}
            <li>
              <button
                type="button"
                aria-current={section === item.id ? "page" : undefined}
                onclick={() => chooseSection(item.id)}
              >
                <Icon id={item.icon} size="sm" />{item.label}
              </button>
            </li>
          {/each}
        </ul>
      {/each}
    </nav>

    <div class="st-main" bind:this={mainEl}>
      {#if section === "general"}
        <h2>{copy.general}</h2>
        <p class="st-lead">{copy.generalLead}</p>
        {#if error}<p class="st-error" role="alert">{error}</p>{/if}
        <section class="st-sec" aria-labelledby="st-language">
          <h3 id="st-language">{copy.languageHeading}</h3>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.localeLabel}</span>
            <div class="row2">
              <SegmentedControl
                label={copy.localeLabel}
                options={localeOptions}
                value={view.locale}
                describedBy="st-locale-hint"
                onchange={(next) => {
                  if (next === "pl" || next === "en") onLocale(next);
                  return false;
                }}
              />
            </div>
            {@render hint(copy.localeHint, "st-locale-hint")}
          </div>
        </section>
        <section class="st-sec" aria-labelledby="st-tabs">
          <h3 id="st-tabs">{copy.tabsHeading}</h3>
          <div class="cd">
            <div class="r">
              <div class="t">
                <b>{copy.restoreTabs}</b>
                <small id="st-restore-hint">{copy.restoreTabsHint}</small>
              </div>
              {@render switchButton(
                view.restoreTabs,
                copy.restoreTabs,
                onRestoreTabs,
                "st-restore-hint",
              )}
            </div>
            <div class="r">
              <div class="t">
                <b>{copy.previewTabs}</b>
                <small id="st-preview-hint">{copy.previewTabsHint}</small>
              </div>
              {@render switchButton(
                view.previewTabs,
                copy.previewTabs,
                (next) => onSetting({ key: "preview_tabs", value: next }),
                "st-preview-hint",
              )}
            </div>
          </div>
        </section>
      {:else if section === "appearance"}
        <h2>{copy.appearance}</h2>
        <p class="st-lead">{copy.appearanceLead}</p>
        {#if error}<p class="st-error" role="alert">{error}</p>{/if}
        <section class="st-sec" aria-labelledby="st-theme">
          <h3 id="st-theme">{copy.themeHeading}</h3>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.themeLabel}</span>
            <div class="row2">
              <SegmentedControl
                label={copy.themeLabel}
                options={themeOptions}
                value={view.theme}
                describedBy="st-theme-hint"
                onchange={(next) => {
                  if (next === "system" || next === "light" || next === "dark")
                    onTheme(next);
                  return false;
                }}
              />
            </div>
            {@render hint(copy.themeHint(view.systemDark), "st-theme-hint")}
          </div>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.accentLabel}</span>
            <div class="row2">
              <div
                class="dots"
                role="radiogroup"
                aria-label={copy.accentLabel}
                tabindex="-1"
                onkeydown={onAccentKey}
              >
                {#each ACCENTS as accent (accent)}
                  <button
                    type="button"
                    class="dot dot-{accent}"
                    role="radio"
                    aria-checked={view.accent === accent}
                    aria-label={copy.accents[accent]}
                    title={copy.accents[accent]}
                    tabindex={view.accent === accent ? 0 : -1}
                    onclick={() => {
                      if (view.accent !== accent) onAccent(accent);
                    }}
                  ></button>
                {/each}
              </div>
            </div>
          </div>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.uiSizeLabel}</span>
            <div class="row2">
              <SegmentedControl
                label={copy.uiSizeLabel}
                options={sizeOptions}
                value={view.uiSize}
                describedBy="st-size-hint"
                onchange={(next) => {
                  if (next === "s" || next === "m" || next === "l")
                    onUiSize(next);
                  return false;
                }}
              />
            </div>
            {@render hint(copy.uiSizeHint, "st-size-hint")}
          </div>
        </section>
        <section class="st-sec" aria-labelledby="st-page-color">
          <h3 id="st-page-color">{copy.pageColorHeading}</h3>
          <div
            class={["pcs", { dim: view.pageFollow }]}
            role="radiogroup"
            aria-labelledby="st-page-color"
            aria-describedby="st-page-note"
            tabindex="-1"
            onkeydown={onPageKey}
          >
            {#each PAGE_IDS as page (page)}
              <button
                type="button"
                class="pc"
                role="radio"
                aria-checked={view.shownPage === page}
                tabindex={view.shownPage === page ? 0 : -1}
                onclick={() => choosePage(page)}
              >
                <span class="sheet" data-page={page} aria-hidden="true"
                  >Aa<span class="ln" style:width="80%"></span><span
                    class="ln"
                    style:width="60%"
                  ></span></span
                >{copy.pages[page]}
              </button>
            {/each}
          </div>
          <div class="cd">
            <div class="r">
              <div class="t">
                <b>{copy.pageFollow}</b>
                <small id="st-follow-hint">{copy.pageFollowHint}</small>
              </div>
              {@render switchButton(
                view.pageFollow,
                copy.pageFollow,
                onPageFollow,
                "st-follow-hint",
              )}
            </div>
          </div>
          <p class="st-note" id="st-page-note">
            {#each hintParts(copy.pageNote) as part, index (index)}{#if part.code}<code
                  >{part.text}</code
                >{:else}{part.text}{/if}{/each}
          </p>
        </section>
        <section class="st-sec" aria-labelledby="st-ui-style">
          <h3 id="st-ui-style">{copy.uiStyleHeading}</h3>
          <div
            class="uis"
            role="radiogroup"
            aria-labelledby="st-ui-style"
            tabindex="-1"
            onkeydown={onUiStyleKey}
          >
            <button
              type="button"
              class="ui-opt"
              role="radio"
              aria-checked={view.uiStyle === "fixed"}
              tabindex={view.uiStyle === "fixed" ? 0 : -1}
              onclick={() => {
                if (view.uiStyle !== "fixed") {
                  onSetting({ key: "ui_style", value: "fixed" });
                }
              }}
            >
              <span class="ui-pv fixed" aria-hidden="true"
                ><i class="t"></i><i class="sd"></i><i class="pg"></i><i
                  class="vb"
                ></i><i class="st"></i></span
              >
              <span class="nm">{copy.uiStyleFixed}</span>
              <small>{copy.uiStyleFixedSub}</small>
            </button>
            <button
              type="button"
              class="ui-opt"
              role="radio"
              aria-checked={view.uiStyle === "float"}
              tabindex={view.uiStyle === "float" ? 0 : -1}
              onclick={() => {
                if (view.uiStyle !== "float") {
                  onSetting({ key: "ui_style", value: "float" });
                }
              }}
            >
              <span class="ui-pv float" aria-hidden="true"
                ><i class="t"></i><i class="sd"></i><i class="pg"></i><i
                  class="vb"
                ></i><i class="st"></i></span
              >
              <span class="nm">{copy.uiStyleFloat}</span>
              <small>{copy.uiStyleFloatSub}</small>
            </button>
          </div>
          {#if view.uiStyle === "float"}
            <p class="st-note">{copy.autohideLead}</p>
            <div class="cd">
              <div class="r">
                <div class="t">
                  <b>{copy.topAutohide}</b>
                  <small id="st-top-auto-hint">{copy.topAutohideHint}</small>
                </div>
                {@render switchButton(
                  view.topAutohide,
                  copy.topAutohide,
                  (next) => onSetting({ key: "top_autohide", value: next }),
                  "st-top-auto-hint",
                )}
              </div>
              <div class="r">
                <div class="t">
                  <b>{copy.sbAutohide}</b>
                  <small id="st-sb-auto-hint">{copy.sbAutohideHint}</small>
                </div>
                {@render switchButton(
                  view.sbAutohide,
                  copy.sbAutohide,
                  (next) => onSetting({ key: "sb_autohide", value: next }),
                  "st-sb-auto-hint",
                )}
              </div>
              <div class="r">
                <div class="t">
                  <b>{copy.statusAutohide}</b>
                  <small id="st-status-auto-hint"
                    >{copy.statusAutohideHint}</small
                  >
                </div>
                {@render switchButton(
                  view.statusAutohide,
                  copy.statusAutohide,
                  (next) => onSetting({ key: "status_autohide", value: next }),
                  "st-status-auto-hint",
                )}
              </div>
              <div class="r">
                <div class="t">
                  <b>{copy.vtbAutohide}</b>
                  <small id="st-vtb-auto-hint">{copy.vtbAutohideHint}</small>
                </div>
                {@render switchButton(
                  view.vtbAutohide,
                  copy.vtbAutohide,
                  (next) => onSetting({ key: "vtb_autohide", value: next }),
                  "st-vtb-auto-hint",
                )}
              </div>
            </div>
          {/if}
        </section>
        <section class="st-sec" aria-labelledby="st-layout">
          <h3 id="st-layout">{copy.layoutHeading}</h3>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.toolbar}</span>
            <div class="row2">
              <SegmentedControl
                label={copy.toolbar}
                options={toolbarOptions}
                value={view.toolbar}
                describedBy="st-toolbar-hint"
                onchange={(next) => {
                  if (next === "compact" || next === "full")
                    onSetting({ key: "toolbar", value: next });
                  return false;
                }}
              />
            </div>
            {@render hint(copy.toolbarHint, "st-toolbar-hint")}
          </div>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.statusBar}</span>
            <div class="row2">
              {@render switchButton(view.statusBar, copy.statusBar, (next) =>
                onSetting({ key: "status_bar", value: next }),
              )}
            </div>
          </div>
        </section>
      {:else if section === "keys"}
        <SettingsShortcuts
          {copy}
          {error}
          overrides={keys}
          labels={actionLabels}
          groups={actionGroups}
          {onKeys}
          onRecording={(on) => {
            recording = on;
            onRecording(on);
          }}
        />
      {:else if section === "editor"}
        <h2>{copy.editor}</h2>
        <p class="st-lead">{copy.editorLead}</p>
        {#if error}<p class="st-error" role="alert">{error}</p>{/if}
        <section class="st-sec" aria-labelledby="st-font">
          <h3 id="st-font">{copy.fontHeading}</h3>
          <div class="st-set">
            <label class="lab" for="st-source-font"
              >{copy.sourceFontLabel}</label
            >
            <div class="row2">
              <select
                id="st-source-font"
                class="st-select"
                value={view.sourceFont}
                aria-describedby="st-source-hint"
                onchange={(event) =>
                  onFonts(event.currentTarget.value, view.renderFont)}
              >
                {#each fontChoices(SOURCE_FONT_CHOICES, view.sourceFont) as choice (choice)}
                  <option value={choice}>{choice}</option>
                {/each}
              </select>
              <input
                class="st-input"
                aria-label="{copy.sourceFontLabel}: {copy.fontOther}"
                placeholder={copy.fontOther}
                title={copy.fontOtherHint}
                value={sourceDraft}
                oninput={(event) => {
                  sourceDraft = event.currentTarget.value;
                }}
                onblur={() => commitCustom("source")}
                onkeydown={(event) => onCustomKey("source", event)}
              />
            </div>
            {@render hint(copy.sourceFontHint, "st-source-hint")}
          </div>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.sourceSizeLabel}</span>
            <div class="row2">
              <Stepper
                label={copy.sourceSizeLabel}
                text={copy.px(view.prefs.sourceSize)}
                lessLabel={copy.stepLess}
                moreLabel={copy.stepMore}
                atMin={atMin(view.prefs.sourceSize, SOURCE_SIZE_RANGE)}
                atMax={atMax(view.prefs.sourceSize, SOURCE_SIZE_RANGE)}
                onstep={stepSourceSize}
              />
            </div>
          </div>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.ligaturesLabel}</span>
            <div class="row2">
              {@render switchButton(
                view.prefs.ligatures,
                copy.ligaturesLabel,
                (next) => onSetting({ key: "ligatures", value: next }),
                "st-ligatures-hint",
              )}
            </div>
            {@render hint(copy.ligaturesHint, "st-ligatures-hint")}
          </div>
        </section>
        <section class="st-sec" aria-labelledby="st-typing">
          <h3 id="st-typing">{copy.typingHeading}</h3>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.startViewLabel}</span>
            <div class="row2">
              <SegmentedControl
                label={copy.startViewLabel}
                options={viewOptions}
                value={view.startView}
                onchange={(next) => {
                  if (
                    next === "source" ||
                    next === "split" ||
                    next === "rendered"
                  )
                    onStartView(next);
                  return false;
                }}
              />
            </div>
          </div>
          <div class="cd">
            <div class="r">
              <div class="t"><b>{copy.lineNumbers}</b></div>
              {@render switchButton(
                view.prefs.lineNumbers,
                copy.lineNumbers,
                (next) => onSetting({ key: "line_numbers", value: next }),
              )}
            </div>
            <div class="r">
              <div class="t"><b>{copy.wrap}</b></div>
              {@render switchButton(view.prefs.wrap, copy.wrap, (next) =>
                onSetting({ key: "wrap", value: next }),
              )}
            </div>
            <div class="r">
              <div class="t">
                <b>{copy.autopair}</b>
                <small id="st-autopair-hint">
                  {#each hintParts(copy.autopairHint) as part, index (index)}{#if part.code}<code
                        >{part.text}</code
                      >{:else}{part.text}{/if}{/each}
                </small>
              </div>
              {@render switchButton(
                view.prefs.autopair,
                copy.autopair,
                (next) => onSetting({ key: "autopair", value: next }),
                "st-autopair-hint",
              )}
            </div>
            <div class="r">
              <div class="t">
                <b>{copy.listContinue}</b>
                <small id="st-list-hint">
                  {#each hintParts(copy.listContinueHint) as part, index (index)}{#if part.code}<code
                        >{part.text}</code
                      >{:else}{part.text}{/if}{/each}
                </small>
              </div>
              {@render switchButton(
                view.prefs.listContinue,
                copy.listContinue,
                (next) => onSetting({ key: "list_continue", value: next }),
                "st-list-hint",
              )}
            </div>
            <div class="r">
              <div class="t">
                <b>{copy.autocomplete}</b>
                <small id="st-autocomplete-hint">
                  {#each hintParts(copy.autocompleteHint) as part, index (index)}{#if part.code}<code
                        >{part.text}</code
                      >{:else}{part.text}{/if}{/each}
                </small>
              </div>
              {@render switchButton(
                view.prefs.autocomplete,
                copy.autocomplete,
                (next) => onSetting({ key: "autocomplete", value: next }),
                "st-autocomplete-hint",
              )}
            </div>
            <div class="r">
              <div class="t">
                <b>{copy.spellcheck}</b>
                <small id="st-spellcheck-hint">
                  {#each hintParts(copy.spellcheckHint) as part, index (index)}{#if part.code}<code
                        >{part.text}</code
                      >{:else}{part.text}{/if}{/each}
                </small>
              </div>
              {@render switchButton(
                view.prefs.spellcheck,
                copy.spellcheck,
                (next) => onSetting({ key: "spellcheck", value: next }),
                "st-spellcheck-hint",
              )}
            </div>
          </div>
        </section>
        <SettingsDictionary
          {copy}
          active={open}
          list={onListDictionary}
          add={onAddDictionaryWord}
          remove={onRemoveDictionaryWord}
        />
        <section class="st-sec" aria-labelledby="st-saving">
          <h3 id="st-saving">{copy.savingHeading}</h3>
          <div class="cd">
            <div class="r">
              <div class="t">
                <b>{copy.autosave}</b>
                <small id="st-autosave-hint">{copy.autosaveHint}</small>
              </div>
              {@render switchButton(
                view.autosave,
                copy.autosave,
                (next) => onSetting({ key: "autosave", value: next }),
                "st-autosave-hint",
              )}
            </div>
            <div class="r">
              <div class="t">
                <b id="st-delay-label">{copy.autosaveDelay}</b>
              </div>
              <select
                class="st-select"
                aria-labelledby="st-delay-label"
                value={String(view.autosaveDelay)}
                disabled={!view.autosave}
                onchange={(event) =>
                  onSetting({
                    key: "autosave_delay",
                    value: Number(event.currentTarget.value),
                  })}
              >
                {#each AUTOSAVE_DELAYS as seconds (seconds)}
                  <option value={String(seconds)}
                    >{copy.autosaveAfter(
                      formatSeconds(seconds, view.locale),
                    )}</option
                  >
                {/each}
              </select>
            </div>
          </div>
        </section>
      {:else if section === "packages"}
        <SettingsPackages
          {copy}
          active={open}
          locale={view.locale}
          online={view.packagesOnline}
          {error}
          confirming={clearAsk}
          onOnline={(next) =>
            onSetting({ key: "packages_online", value: next })}
          onConfirming={(on) => (clearAsk = on)}
          list={onListPackages}
          clear={onClearPackages}
        />
      {:else if section === "files"}
        <SettingsFiles
          {copy}
          draftsDir={view.draftsDir}
          {error}
          viewing={fileShown}
          onViewing={(on) => (fileShown = on)}
          change={onChangeDraftsDir}
          read={onReadSettingsFile}
        />
      {:else if section === "privacy"}
        <SettingsPrivacy
          {copy}
          {error}
          onPackages={() => chooseSection("packages")}
        />
      {:else if section === "about"}
        <SettingsAbout
          {copy}
          {error}
          typstVersion={view.typstVersion}
          {shortcutKeys}
          loadVersion={onAppVersion}
          onShortcuts={onShowShortcuts}
        />
      {:else if section === "pdf"}
        <h2>{copy.pdf}</h2>
        <p class="st-lead">{copy.pdfLead}</p>
        {#if error}<p class="st-error" role="alert">{error}</p>{/if}
        <section class="st-sec" aria-label={copy.pdf}>
          <div class="st-set">
            <label class="lab" for="st-pdf-paper">{copy.pdfPaper}</label>
            <div class="row2">
              <select
                id="st-pdf-paper"
                class="st-select"
                value={view.pdf.paper}
                aria-describedby="st-pdf-paper-hint"
                onchange={(event) =>
                  onSetting({
                    key: "pdf_paper",
                    value: event.currentTarget.value,
                  })}
              >
                {#each PDF_PAPERS as paper (paper)}
                  <option value={paper}>{copy.pdfPapers[paper]}</option>
                {/each}
              </select>
            </div>
            {@render hint(copy.pdfPaperHint, "st-pdf-paper-hint")}
          </div>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.pdfMargin}</span>
            <div class="row2">
              <Stepper
                label={copy.pdfMargin}
                text={copy.cm(formatDecimal(view.pdf.marginCm, view.locale))}
                lessLabel={copy.stepLess}
                moreLabel={copy.stepMore}
                atMin={atMin(view.pdf.marginCm, PDF_MARGIN_RANGE)}
                atMax={atMax(view.pdf.marginCm, PDF_MARGIN_RANGE)}
                onstep={stepPdfMargin}
              />
            </div>
          </div>
          <div class="cd">
            <div class="r">
              <div class="t">
                <b>{copy.pdfNumbers}</b>
                <small id="st-pdf-numbers-hint">{copy.pdfNumbersHint}</small>
              </div>
              {@render switchButton(
                view.pdf.numbers,
                copy.pdfNumbers,
                (next) => onSetting({ key: "pdf_numbers", value: next }),
                "st-pdf-numbers-hint",
              )}
            </div>
            <div class="r">
              <div class="t">
                <b>{copy.pdfOpen}</b>
                <small id="st-pdf-open-hint">{copy.pdfOpenHint}</small>
              </div>
              {@render switchButton(
                view.pdf.open,
                copy.pdfOpen,
                (next) => onSetting({ key: "pdf_open", value: next }),
                "st-pdf-open-hint",
              )}
            </div>
          </div>
          <p class="st-note">{copy.pdfNote}</p>
        </section>
      {:else}
        <h2>{copy.page}</h2>
        <p class="st-lead">{copy.pageLead}</p>
        {#if error}<p class="st-error" role="alert">{error}</p>{/if}
        <section class="st-sec" aria-labelledby="st-text">
          <h3 id="st-text">{copy.textHeading}</h3>
          <div class="st-set">
            <label class="lab" for="st-render-font"
              >{copy.renderFontLabel}</label
            >
            <div class="row2">
              <select
                id="st-render-font"
                class="st-select"
                value={view.renderFont}
                aria-describedby="st-render-hint"
                onchange={(event) =>
                  onFonts(view.sourceFont, event.currentTarget.value)}
              >
                {#each fontChoices(RENDER_FONT_CHOICES, view.renderFont) as choice (choice)}
                  <option value={choice}>{choice}</option>
                {/each}
              </select>
              <input
                class="st-input"
                aria-label="{copy.renderFontLabel}: {copy.fontOther}"
                placeholder={copy.fontOther}
                title={copy.fontOtherHint}
                value={renderDraft}
                oninput={(event) => {
                  renderDraft = event.currentTarget.value;
                }}
                onblur={() => commitCustom("render")}
                onkeydown={(event) => onCustomKey("render", event)}
              />
            </div>
            {@render hint(
              `${copy.renderFontHint} ${copy.fontOtherHint}`,
              "st-render-hint",
            )}
          </div>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.renderSizeLabel}</span>
            <div class="row2">
              <Stepper
                label={copy.renderSizeLabel}
                text={copy.px(view.prefs.renderSize)}
                lessLabel={copy.stepLess}
                moreLabel={copy.stepMore}
                atMin={atMin(view.prefs.renderSize, RENDER_SIZE_RANGE)}
                atMax={atMax(view.prefs.renderSize, RENDER_SIZE_RANGE)}
                onstep={stepRenderSize}
              />
            </div>
          </div>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.lineHeightLabel}</span>
            <div class="row2">
              <Stepper
                label={copy.lineHeightLabel}
                text={formatLineHeight(view.prefs.lineHeight, view.locale)}
                lessLabel={copy.stepLess}
                moreLabel={copy.stepMore}
                atMin={atMin(view.prefs.lineHeight, LINE_HEIGHT_RANGE)}
                atMax={atMax(view.prefs.lineHeight, LINE_HEIGHT_RANGE)}
                onstep={stepLineHeight}
              />
            </div>
          </div>
          <div class="st-set">
            <span class="lab" aria-hidden="true">{copy.alignLabel}</span>
            <div class="row2">
              <SegmentedControl
                label={copy.alignLabel}
                options={alignOptions}
                value={view.prefs.align}
                onchange={(next) => {
                  if (next === "left" || next === "justify")
                    onSetting({ key: "align", value: next });
                  return false;
                }}
              />
            </div>
          </div>
        </section>
      {/if}
    </div>

    <!-- The preview only shows. A scrolling box with nothing to press would
         otherwise be one more empty Tab stop at the end of the cycle. -->
    <aside class="st-pv" aria-label={copy.previewCaption} tabindex="-1">
      <SettingsPreview {copy} {look} pageColor={view.shownPage} />
    </aside>
  </div>
</dialog>
