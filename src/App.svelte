<script lang="ts">
  import { untrack } from "svelte";
  import SettingsModal from "./lib/ui/SettingsModal.svelte";
  import CommandPalette from "./lib/ui/CommandPalette.svelte";
  import ConfirmDialog from "./lib/ui/ConfirmDialog.svelte";
  import Icon from "./lib/ui/Icon.svelte";
  import Sidebar from "./lib/ui/Sidebar.svelte";

  import ImageDialog from "./lib/shell/ImageDialog.svelte";
  import LinkDialog from "./lib/shell/LinkDialog.svelte";
  import NewNoteDialog from "./lib/shell/NewNoteDialog.svelte";
  import SymbolDialog from "./lib/shell/SymbolDialog.svelte";
  import TableDialog from "./lib/shell/TableDialog.svelte";
  import NoteStage from "./lib/shell/NoteStage.svelte";
  import ShortcutSheet from "./lib/shell/ShortcutSheet.svelte";
  import StartPage from "./lib/shell/StartPage.svelte";
  import Toasts from "./lib/ui/Toasts.svelte";
  import Welcome from "./lib/shell/Welcome.svelte";
  import { registerLayer } from "./lib/layers";
  import { createSession } from "./lib/state/session.svelte";
  import {
    SIDEBAR_MAX,
    SIDEBAR_MIN,
    SIDEBAR_START,
    sidebarWidthForKey,
  } from "./lib/sidebarModel";
  import type { StartupAppearance } from "./lib/appearance";
  import {
    FLOAT_HIDE_DELAY_MS,
    isNearBottomEdge,
    isNearLeftEdge,
    isNearTopEdge,
    panelOffset,
  } from "./lib/floatLayout";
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

  /** At 760 px or less the visible sidebar floats over the note (AC-4). */
  let narrow = $state(false);
  let dragging = $state(false);
  let shellEl = $state<HTMLDivElement | null>(null);

  $effect(() => {
    const query = window.matchMedia("(max-width: 760px)");
    narrow = query.matches;
    const update = () => (narrow = query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  });

  const overlaySbOpen = $derived(
    narrow &&
      !session.sidebarCollapsed &&
      !(
        session.uiStyle === "float" &&
        session.sbAutohide &&
        !session.floatShowSb
      ),
  );

  function dismissOverlaySidebar() {
    if (session.uiStyle === "float" && session.sbAutohide) {
      session.setFloatShow("sb", false);
    } else if (!session.sidebarCollapsed) {
      session.toggleSidebar();
    }
  }

  // Esc hides the overlay sidebar, after every layer above it (AC-41).
  $effect(() => {
    if (!overlaySbOpen) return;
    return registerLayer("sidebar", () => dismissOverlaySidebar());
  });

  // Clear sidebar reveal flag whenever the sidebar is collapsed.
  $effect(() => {
    if (session.sidebarCollapsed) session.setFloatShow("sb", false);
  });

  // Esc leaves the start page for the open tabs, below the sidebar (AC-34).
  $effect(() => {
    if (!session.startShown || !session.active) return;
    return registerLayer("start", () => session.backToTabs());
  });

  const isFloatStyle = $derived(session.uiStyle === "float");
  const floatHasNoteBars = $derived(!session.startVisible);
  const floatHasStatusBar = $derived(session.statusBarOn);

  // Float mode: track pinned top/dock heights for sidebar clearance and edge-proximity reveal (spec 0020 AC-6).
  $effect(() => {
    const shell = shellEl;
    if (!shell) return;
    // Re-bind only when layout mode, start page visibility, or status bar presence changes.
    const startVisible = !floatHasNoteBars;
    const statusBarOn = floatHasStatusBar;
    const isFloat = isFloatStyle;
    void statusBarOn;
    if (!isFloat) {
      shell.style.removeProperty("--top-off");
      shell.style.removeProperty("--dock-off");
      return;
    }

    const topEl = startVisible
      ? null
      : shell.querySelector<HTMLElement>("header.top");
    const sbEl = shell.querySelector<HTMLElement>(":scope > aside.sb");
    const dockEl = startVisible
      ? null
      : shell.querySelector<HTMLElement>(".dock");

    const topOff = () => panelOffset(topEl?.offsetHeight ?? 0);
    const dockOff = () => panelOffset(dockEl?.offsetHeight ?? 0);
    const syncOffsets = () => {
      shell.style.setProperty("--top-off", `${topOff()}px`);
      shell.style.setProperty("--dock-off", `${dockOff()}px`);
    };
    syncOffsets();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(syncOffsets);
      if (topEl) ro.observe(topEl);
      if (dockEl) ro.observe(dockEl);
    }

    const timers: Partial<
      Record<"top" | "sb" | "status", ReturnType<typeof setTimeout>>
    > = {};
    const clearPanelTimer = (panel: "top" | "sb" | "status") => {
      const id = timers[panel];
      if (id !== undefined) {
        clearTimeout(id);
        delete timers[panel];
      }
    };
    const isPanelShown = (panel: "top" | "sb" | "status"): boolean =>
      panel === "top"
        ? session.floatShowTop
        : panel === "sb"
          ? session.floatShowSb
          : session.floatShowDock;

    const panelElement = (
      panel: "top" | "sb" | "status",
    ): HTMLElement | null =>
      panel === "top" ? topEl : panel === "sb" ? sbEl : dockEl;

    const showPanel = (panel: "top" | "sb" | "status", on: boolean) => {
      clearPanelTimer(panel);
      if (on) {
        session.setFloatShow(panel, true);
        return;
      }
      if (!isPanelShown(panel)) return;
      timers[panel] = setTimeout(() => {
        delete timers[panel];
        // An open menu or popover belonging to this panel keeps it out until dismissed.
        if (
          panelElement(panel)?.querySelector(
            '[aria-haspopup][aria-expanded="true"]',
          ) !== null
        ) {
          showPanel(panel, false);
          return;
        }
        session.setFloatShow(panel, false);
      }, FLOAT_HIDE_DELAY_MS);
    };

    const onMove = (event: MouseEvent) => {
      const shellRect = shell.getBoundingClientRect();
      const noteEl =
        shell.querySelector<HTMLElement>(".note-frame") ??
        shell.querySelector<HTMLElement>("main.stage");
      const noteRect = noteEl?.getBoundingClientRect() ?? shellRect;
      const target = event.target instanceof Node ? event.target : null;

      if (session.topAutohide && topEl) {
        const over =
          (target !== null && topEl.contains(target)) ||
          isNearTopEdge(
            event.clientX,
            event.clientY,
            shellRect,
            noteRect,
            topEl.offsetHeight,
            session.floatShowTop,
          );
        showPanel("top", over);
      }
      if (session.sbAutohide && sbEl && !session.sidebarCollapsed) {
        const over =
          (target !== null && sbEl.contains(target)) ||
          isNearLeftEdge(
            event.clientX,
            event.clientY,
            shellRect,
            sbEl.offsetWidth,
            topOff(),
            dockOff(),
            session.floatShowSb,
          );
        showPanel("sb", over);
      }
      if (session.statusAutohide && dockEl) {
        const over =
          (target !== null && dockEl.contains(target)) ||
          isNearBottomEdge(
            event.clientX,
            event.clientY,
            shellRect,
            noteRect,
            dockEl.offsetHeight,
            session.floatShowDock,
          );
        showPanel("status", over);
      }
    };

    const onLeave = () => {
      const panels: readonly ("top" | "sb" | "status")[] = [
        "top",
        "sb",
        "status",
      ];
      for (const panel of panels) showPanel(panel, false);
    };

    shell.addEventListener("mousemove", onMove);
    shell.addEventListener("mouseleave", onLeave);
    return () => {
      ro?.disconnect();
      clearPanelTimer("top");
      clearPanelTimer("sb");
      clearPanelTimer("status");
      session.setFloatShow("top", false);
      session.setFloatShow("sb", false);
      session.setFloatShow("status", false);
      shell.removeEventListener("mousemove", onMove);
      shell.removeEventListener("mouseleave", onLeave);
    };
  });

  const sbPin = $derived(session.pinInfo("sb"));

  function cssZoom(element: HTMLElement): number {
    const zoom = (element as HTMLElement & { currentCSSZoom?: number })
      .currentCSSZoom;
    return typeof zoom === "number" && zoom > 0 ? zoom : 1;
  }

  /** Drags the sidebar edge. The pointer delta is divided by the UI zoom (AC-2). */
  function startResize(event: PointerEvent) {
    if (event.button !== 0) return;
    const handle = event.currentTarget;
    if (!(handle instanceof HTMLElement)) return;
    event.preventDefault();
    const zoom = cssZoom(handle);
    const startX = event.clientX;
    const startWidth = session.sidebarWidth;
    handle.setPointerCapture(event.pointerId);
    dragging = true;
    const move = (next: PointerEvent) => {
      session.setSidebarWidth(startWidth + (next.clientX - startX) / zoom);
    };
    const stop = () => {
      dragging = false;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  }

  /** The keyboard path of the same edge (arrows, Home, End, Enter). */
  function resizeByKey(event: KeyboardEvent) {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const width = sidebarWidthForKey(event.key, session.sidebarWidth);
    if (width === null) return;
    event.preventDefault();
    session.setSidebarWidth(width);
  }
</script>

<svelte:window
  onkeydowncapture={(event) => session.onWindowKey(event)}
  onfocus={() => void session.onWindowFocus()}
  onblur={() => session.onWindowBlur()}
/>

<div
  class={[
    "shell",
    {
      "no-sb": session.sidebarCollapsed,
      narrow,
      dragging,
      "top-show": session.floatShowTop,
      "sb-show": session.floatShowSb,
      "dock-show": session.floatShowDock,
    },
  ]}
  style:--sb-w="{session.sidebarWidth}px"
  bind:this={shellEl}
>
  <aside
    class="sb"
    inert={session.sidebarCollapsed}
    aria-hidden={session.sidebarCollapsed ? "true" : undefined}
  >
    <Sidebar
      navLabel={session.labels.appName}
      brandName={session.labels.appName}
      mark={session.brandMark}
      startLabel={session.sidebarCopy.start}
      startPressed={session.startVisible}
      onStart={() => session.toggleStart()}
      newLabel={session.labels.newNote}
      newShortcut={session.shortcutFor("new-note")}
      onNew={() => void session.requestNewNote()}
      searchLabel={session.labels.searchLabel}
      searchClearLabel={session.sidebarCopy.searchClear}
      searchDisabled={!session.rootName}
      searchValue={session.searchQuery}
      onSearch={(value) => session.onSearchInput(value)}
      onSearchClear={() => session.clearSearch(true)}
      onSearchStep={(delta, keepFocus) =>
        void session.stepSearchHit(delta, keepFocus)}
      search={session.sidebarSearch}
      onHit={(hit, pin) => void session.openSearchHit(hit, { pin })}
      roots={session.sidebarRoots}
      items={session.sidebarItems}
      noFolder={session.rootName
        ? null
        : {
            text: session.sidebarCopy.noFolder,
            openLabel: session.sidebarCopy.openFolder,
            onOpen: () => void session.openFolder(),
          }}
      onOpen={(id) => void session.openSidebarRow(id)}
      onPin={(id) => void session.pinSidebarRow(id)}
      onToggle={(id) => session.toggleFolder(id)}
      onChoose={(id) => session.chooseFolder(id)}
      onRename={(id) => session.startRename(id)}
      rename={session.sidebarRename}
      expandLabel={session.labels.expandFolder}
      collapseLabel={session.labels.collapseFolder}
      unsavedLabel={session.sidebarCopy.unsaved}
      conflictLabel={session.sidebarCopy.conflict}
      emptyFolderLabel={session.sidebarCopy.emptyFolder}
      settingsLabel={session.labels.settingsLabel}
      settingsPressed={session.settingsOpen}
      onSettings={() => session.openSettings()}
      themeLabel={session.themeTip}
      themeIcon={session.themeIcon}
      onTheme={() => void session.cycleTheme()}
      pinned={sbPin.pinned}
      pinLabel={sbPin.label}
      pinTip={sbPin.tip}
      onTogglePin={() => void session.togglePanelPin("sb")}
    />
  </aside>
  <div class="edge-hint eh-left" aria-hidden="true"></div>
  <!-- A focusable separator is an interactive widget (ARIA window splitter). -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="sb-resize"
    role="separator"
    tabindex={session.sidebarCollapsed ? -1 : 0}
    aria-orientation="vertical"
    aria-label={session.sidebarCopy.resizeLabel}
    aria-valuenow={session.sidebarWidth}
    aria-valuemin={SIDEBAR_MIN}
    aria-valuemax={SIDEBAR_MAX}
    title={session.sidebarCopy.resize}
    onpointerdown={startResize}
    ondblclick={() => session.setSidebarWidth(SIDEBAR_START)}
    onkeydown={resizeByKey}
  ></div>
  <button
    type="button"
    class="sb-edge"
    aria-label={session.edgeLabel}
    title={session.edgeLabel}
    aria-expanded={!session.sidebarCollapsed}
    onclick={() => session.toggleSidebar()}
  >
    <Icon
      id={session.sidebarCollapsed ? "chevronRight" : "chevronLeft"}
      size="sm"
    />
  </button>

  <main
    class="stage"
    onpointerdown={() => {
      if (overlaySbOpen) dismissOverlaySidebar();
    }}
  >
    {#if !session.startVisible}
      <NoteStage {session} />
    {:else if session.rootName}
      <StartPage {session} />
    {:else}
      <Welcome {session} />
    {/if}
  </main>

  <NewNoteDialog {session} />
  <SymbolDialog {session} />
  <LinkDialog {session} />
  <ImageDialog {session} />
  <TableDialog {session} />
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
    onListDictionary={() => session.listDictionary()}
    onAddDictionaryWord={(word) => session.addDictionaryWord(word)}
    onRemoveDictionaryWord={(word) => session.removeDictionaryWord(word)}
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
