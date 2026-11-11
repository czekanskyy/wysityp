<script lang="ts">
  import { untrack } from "svelte";
  import SettingsModal from "./lib/ui/SettingsModal.svelte";
  import CommandPalette from "./lib/ui/CommandPalette.svelte";
  import ConfirmDialog from "./lib/ui/ConfirmDialog.svelte";
  import Icon from "./lib/ui/Icon.svelte";
  import Sidebar from "./lib/ui/Sidebar.svelte";
  import NavFollow from "./lib/shell/NavFollow.svelte";
  import NewNoteDialog from "./lib/shell/NewNoteDialog.svelte";
  import NoteStage from "./lib/shell/NoteStage.svelte";
  import ShortcutSheet from "./lib/shell/ShortcutSheet.svelte";
  import Toasts from "./lib/ui/Toasts.svelte";
  import Welcome from "./lib/shell/Welcome.svelte";
  import { createSession } from "./lib/state/session.svelte";
  import type { StartupAppearance } from "./lib/appearance";
  import { DEFAULT_RENDER_FONT, DEFAULT_SOURCE_FONT } from "./lib/fonts";

  let {
    startup = {
      theme: "system",
      pageColor: "white",
      pageFollow: false,
      accent: "blue",
      uiSize: "m",
      restoreTabs: true,
      sourceFont: DEFAULT_SOURCE_FONT,
      renderFont: DEFAULT_RENDER_FONT,
      settings: null,
      error: "",
    },
  }: {
    startup?: StartupAppearance;
  } = $props();

  const session = createSession(untrack(() => startup));
</script>

<svelte:window
  onkeydowncapture={(event) => session.onWindowKey(event)}
  onfocus={() => void session.onWindowFocus()}
  onblur={() => session.onWindowBlur()}
/>

<div class={["shell", { "nav-collapsed": session.sidebarCollapsed }]}>
  <div class="workarea">
    <div class="nav-column">
      <button
        type="button"
        class="nav-rail"
        aria-label={session.labels.sidebarExpand}
        aria-hidden={session.sidebarCollapsed ? undefined : "true"}
        tabindex={session.sidebarCollapsed ? 0 : -1}
        onclick={() => session.toggleSidebar()}
      >
        {session.workspaceMark}
      </button>
      <div
        class="nav-rest"
        inert={session.sidebarCollapsed}
        aria-hidden={session.sidebarCollapsed ? "true" : undefined}
      >
        <div class="nav-tools">
          <button
            type="button"
            class="nav-collapse"
            aria-label={session.labels.sidebarCollapse}
            onclick={() => session.toggleSidebar()}
          >
            <Icon id="panel" size="sm" />
          </button>
        </div>
        <Sidebar
          navLabel={session.labels.appName}
          workspaceName={session.rootName || session.labels.noFolder}
          mark={session.workspaceMark}
          brand={!session.rootName}
          onWorkspace={() => session.clearPlace()}
          newLabel={session.labels.newNote}
          onNew={() => void session.requestNewNote()}
          searchLabel={session.labels.searchLabel}
          searchDisabled={!session.rootName}
          searchValue={session.searchQuery}
          onSearch={(value) => session.onSearchInput(value)}
          sections={session.sidebarModel.sections}
          items={session.sidebarModel.items}
          onOpen={(id) => void session.openNote(id)}
          onToggle={(id) => session.toggleFolder(id)}
          onChoose={(id) => session.chooseFolder(id)}
          expandLabel={session.labels.expandFolder}
          collapseLabel={session.labels.collapseFolder}
          saveStatus=""
          footer={session.footerEntries}
          language={{
            label: session.labels.language,
            value: session.locale,
            options: [
              { value: "pl", label: "Polski" },
              { value: "en", label: "English" },
            ],
            onChange: (value) => {
              if (value === "pl" || value === "en")
                void session.changeLocale(value);
            },
          }}
        />
        <NavFollow {session} />
      </div>
    </div>

    <main class="stage">
      {#if session.active}
        <NoteStage {session} />
      {:else}
        <Welcome {session} />
      {/if}
    </main>
  </div>

  <NewNoteDialog {session} />
  <ConfirmDialog
    open={session.pendingDelete !== ""}
    danger
    title={session.deleteTitle}
    text={session.labels.confirmDelete}
    okLabel={session.labels.delete}
    cancelLabel={session.labels.cancel}
    onconfirm={() => void session.confirmDelete()}
    oncancel={() => session.closeDelete()}
  />
  {#if session.palette !== "closed"}
    {#key session.palette}
      <CommandPalette
        commands={session.palette === "notes"
          ? session.goCommands
          : session.commands}
        label={session.palette === "notes"
          ? session.actionCopy.go.label
          : session.actionCopy.palette.label}
        placeholder={session.palette === "notes"
          ? session.actionCopy.go.placeholder
          : session.actionCopy.palette.placeholder}
        emptyText={session.palette === "notes"
          ? session.actionCopy.go.empty
          : session.actionCopy.palette.empty}
        hints={session.actionCopy.palette.hints}
        open={true}
        onOpenChange={(open) => {
          if (!open) session.closePalette();
        }}
        onRun={(id) => session.perform(id)}
      />
    {/key}
  {/if}
  <ShortcutSheet
    rows={session.shortcutEntries}
    label={session.actionCopy.sheet.label}
    placeholder={session.actionCopy.sheet.placeholder}
    emptyText={session.actionCopy.sheet.empty}
    closeLabel={session.labels.dialogClose}
    open={session.shortcutsOpen}
    onOpenChange={(open) => {
      if (!open) session.closeShortcuts();
    }}
  />
  <SettingsModal
    open={session.settingsOpen}
    restore={session.settingsTrigger}
    copy={session.settingsCopy}
    view={session.settingsView}
    look={session.previewLook}
    error={session.settingsError}
    onClose={() => session.closeSettings()}
    onFocusFallback={() => session.focusAfterSettings()}
    onLocale={(next) => void session.changeLocale(next)}
    onTheme={(next) => void session.setTheme(next)}
    onAccent={(next) => void session.setSetting({ key: "accent", value: next })}
    onUiSize={(next) =>
      void session.setSetting({ key: "ui_size", value: next })}
    onPageColor={(next) => void session.setPageColor(next)}
    onPageFollow={(next) =>
      void session.setSetting({ key: "page_follow", value: next })}
    onRestoreTabs={(next) =>
      void session.setSetting({ key: "restore_tabs", value: next })}
    onFonts={(source, render) => void session.setFonts(source, render)}
    onSetting={(change) => void session.setSetting(change)}
    onStartView={(next) => void session.setStartView(next)}
    keys={session.settings?.keys ?? {}}
    actionLabels={session.actionCopy.labels}
    actionGroups={session.actionCopy.groups}
    onKeys={(next) => void session.setKeys(next)}
    onRecording={(on) => (session.recordingKeys = on)}
    onListPackages={() => session.listPackages()}
    onClearPackages={() => session.clearPackages()}
    onChangeDraftsDir={() => session.changeDraftsDir()}
    onReadSettingsFile={() => session.readSettingsFile()}
    shortcutKeys={session.shortcutFor("show-shortcuts")}
    onAppVersion={() => session.appVersion()}
    onShowShortcuts={() => session.showShortcutsFromSettings()}
  />
  <Toasts
    toasts={session.toasts}
    closeLabel={session.labels.toastClose}
    ondismiss={(id) => session.dismissToast(id)}
  />
</div>
