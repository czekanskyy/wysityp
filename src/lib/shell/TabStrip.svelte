<script lang="ts">
  import Icon from "../ui/Icon.svelte";
  import Menu from "../ui/Menu.svelte";
  import type { MenuEntry } from "../ui/types";
  import type { Session } from "../state/session.svelte";
  import type { TabModel } from "../tabs";

  let { session }: { session: Session } = $props();
  let dragFrom = $state(-1);
  let dropAt = $state<{ index: number; after: boolean } | null>(null);
  let menuAt = $state<{ x: number; y: number } | null>(null);
  let menuTab = $state(0);

  const copy = $derived(session.tabsCopy);
  const topPin = $derived(session.pinInfo("top"));

  function unsaved(tab: TabModel): boolean {
    return (
      tab.dirty || tab.savePhase !== "saved" || tab.saveFailed || tab.conflict
    );
  }

  function title(tab: TabModel): string {
    const name = session.tabLabel(tab);
    return session.tabIsPreview(tab) ? `${name} ${copy.previewSuffix}` : name;
  }

  const moreEntries = $derived<MenuEntry[]>([
    {
      label: copy.reopen,
      icon: "undo",
      shortcut: session.shortcutFor("reopen-tab"),
      disabled: session.closedTabs.length === 0,
      onclick: () => void session.reopenTab(),
    },
    {
      label: copy.closeAllTabs,
      icon: "close",
      disabled: session.tabs.length === 0,
      onclick: () => void session.closeTabs("all"),
    },
    {
      label: copy.closeSaved,
      icon: "check",
      disabled: session.tabs.length === 0,
      onclick: () => void session.closeTabs("saved"),
    },
    { separator: true },
    {
      label: copy.previewTabs,
      check: session.previewTabsOn,
      onclick: () =>
        void session.setSetting({
          key: "preview_tabs",
          value: !session.previewTabsOn,
        }),
    },
  ]);

  const tabEntries = $derived.by<MenuEntry[]>(() => {
    const index = session.tabs.findIndex((tab) => tab.id === menuTab);
    const tab = session.tabs[index];
    if (!tab) return [];
    const onDisk = tab.kind !== "template";
    const entries: MenuEntry[] = [
      {
        label: copy.close,
        shortcut: session.shortcutFor("close-tab"),
        onclick: () => void session.closeTab(tab.id),
      },
      {
        label: copy.closeOthers,
        disabled: session.tabs.length < 2,
        onclick: () => void session.closeTabs("others", tab.id),
      },
      {
        label: copy.closeRight,
        disabled: index >= session.tabs.length - 1,
        onclick: () => void session.closeTabs("right", tab.id),
      },
      {
        label: copy.closeAll,
        onclick: () => void session.closeTabs("all"),
      },
    ];
    if (session.tabIsPreview(tab)) {
      entries.push({ label: copy.pin, onclick: () => session.pinTab(tab.id) });
    }
    entries.push(
      { separator: true },
      {
        label: copy.copyPath,
        icon: "copy",
        disabled: !onDisk,
        onclick: () => void session.copyPath(tab.id),
      },
      {
        label: copy.reveal,
        icon: "reveal",
        disabled: !onDisk,
        onclick: () => session.revealTab(tab.id),
      },
    );
    return entries;
  });

  function onDragOver(event: DragEvent, index: number) {
    if (dragFrom < 0) return;
    event.preventDefault();
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    dropAt = { index, after: event.clientX > box.left + box.width / 2 };
  }

  function onDrop(index: number) {
    if (dragFrom >= 0) {
      let to = dropAt?.after ? index + 1 : index;
      if (to > dragFrom) to -= 1;
      if (to !== dragFrom) session.reorderTabs(dragFrom, to);
    }
    dragFrom = -1;
    dropAt = null;
  }
</script>

<div class="tabs">
  <div class="tabs-scroll" role="tablist" aria-label={session.labels.appName}>
    {#each session.tabs as tab, index (tab.id)}
      {@const tabColor = session.tabIconColor?.(tab) ?? ""}
      <div
        class={[
          "tab",
          {
            active: tab.id === session.activeId,
            preview: session.tabIsPreview(tab),
            dirty: unsaved(tab),
            conflict: tab.conflict,
            err: session.tabHasError(tab.id),
            dragging: dragFrom === index,
            "drop-l": dropAt?.index === index && !dropAt.after,
            "drop-r": dropAt?.index === index && dropAt.after,
          },
        ]}
        role="tab"
        aria-selected={tab.id === session.activeId}
        draggable="true"
        title={title(tab)}
        tabindex="0"
        onmousedown={(event) => {
          if (event.button === 1) event.preventDefault();
        }}
        onclick={() => void session.focusTab(tab.id)}
        ondblclick={() => session.pinTab(tab.id)}
        onauxclick={(event) => {
          if (event.button !== 1) return;
          event.preventDefault();
          void session.closeTab(tab.id);
        }}
        oncontextmenu={(event) => {
          event.preventDefault();
          menuTab = tab.id;
          menuAt = { x: event.clientX, y: event.clientY };
        }}
        ondragstart={() => {
          dragFrom = index;
        }}
        ondragend={() => {
          dragFrom = -1;
          dropAt = null;
        }}
        ondragover={(event) => onDragOver(event, index)}
        ondrop={() => onDrop(index)}
        onkeydown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            void session.focusTab(tab.id);
          } else if (
            event.key === "ContextMenu" ||
            (event.key === "F10" && event.shiftKey)
          ) {
            event.preventDefault();
            const box = (
              event.currentTarget as HTMLElement
            ).getBoundingClientRect();
            menuTab = tab.id;
            menuAt = { x: box.left, y: box.bottom };
          }
        }}
      >
        <span
          class={["kind", { colored: Boolean(tabColor) }]}
          style:--ic={tabColor ? `var(--ic-${tabColor})` : undefined}
          aria-hidden="true"
        >
          <Icon id={session.tabIcon?.(tab) ?? "note"} size="sm" />
        </span>
        <span class="lbl">{session.tabLabel(tab)}</span>
        <button
          type="button"
          class="x"
          aria-label={session.labels.tabClose}
          title={session.tabCloseTitle}
          tabindex="-1"
          onclick={(event) => {
            event.stopPropagation();
            void session.closeTab(tab.id);
          }}
        >
          <span class="tdot"></span>
          <Icon id="close" size="sm" />
        </button>
      </div>
    {:else}
      <div class="tabs-none">{copy.none}</div>
    {/each}
  </div>
  <div class="tab-act">
    <button
      type="button"
      class="ibtn sm"
      aria-label={copy.newNote}
      title={copy.newNote}
      onclick={() => void session.requestNewNote()}
    >
      <Icon id="plus" size="sm" />
    </button>
    <Menu
      label={copy.more}
      icon="more"
      triggerClass="ibtn sm"
      entries={moreEntries}
    />
    <button
      type="button"
      class="ibtn sm pin float-only"
      aria-label={topPin.label}
      title={topPin.tip}
      aria-pressed={topPin.pinned ? "true" : "false"}
      onclick={() => void session.togglePanelPin("top")}
    >
      <Icon id={topPin.pinned ? "pin" : "pinOff"} size="sm" />
    </button>
  </div>
  <Menu
    label={copy.more}
    entries={tabEntries}
    at={menuAt}
    returnFocus={false}
    onClose={() => {
      menuAt = null;
    }}
  />
</div>
