<script lang="ts">
  import { m } from "../../paraglide/messages.js";
  import {
    decoIconToUiIcon,
    FOLDER_DECO_ICONS,
    ITEM_COLOR_IDS,
    lookupDeco,
    NOTE_DECO_ICONS,
    type ItemColorId,
  } from "../metadata";
  import type { Session } from "../state/session.svelte";
  import Icon from "../ui/Icon.svelte";
  import Popover from "../ui/Popover.svelte";

  let { session }: { session: Session } = $props();

  const target = $derived(session.decoTarget);
  const current = $derived(
    target ? lookupDeco(session.metadata, target.path) : null,
  );
  const readOnly = $derived(session.metadata.read_only);
  const icons = $derived(target?.isDir ? FOLDER_DECO_ICONS : NOTE_DECO_ICONS);
  const defaultIcon = $derived(target?.isDir ? "folder" : "file");
  const activeIcon = $derived(current?.icon ?? defaultIcon);
  const activeColor = $derived<ItemColorId>(
    (current?.color as ItemColorId | null | undefined) ?? "",
  );
  const isDefault = $derived(!current?.icon && !current?.color);

  function colorLabel(color: ItemColorId): string {
    void session.locale;
    switch (color) {
      case "red":
        return m.deco_color_red();
      case "orange":
        return m.deco_color_orange();
      case "amber":
        return m.deco_color_amber();
      case "green":
        return m.deco_color_green();
      case "teal":
        return m.deco_color_teal();
      case "blue":
        return m.deco_color_blue();
      case "violet":
        return m.deco_color_violet();
      case "pink":
        return m.deco_color_pink();
      default:
        return m.deco_color_default();
    }
  }

  function iconLabel(id: string): string {
    void session.locale;
    switch (id) {
      case "file":
        return m.deco_icon_file();
      case "folder":
        return m.deco_icon_folder();
      case "book":
        return m.deco_icon_book();
      case "bookmark":
        return m.deco_icon_bookmark();
      case "sigma":
        return m.deco_icon_sigma();
      case "func":
        return m.deco_icon_func();
      case "grid":
        return m.deco_icon_grid();
      case "atom":
        return m.deco_icon_atom();
      case "flask":
        return m.deco_icon_flask();
      case "chart":
        return m.deco_icon_chart();
      case "code":
        return m.deco_icon_code();
      case "globe":
        return m.deco_icon_globe();
      case "bulb":
        return m.deco_icon_bulb();
      case "star":
        return m.deco_icon_star();
      case "heart":
        return m.deco_icon_heart();
      case "flag":
        return m.deco_icon_flag();
      case "calendar":
        return m.deco_icon_calendar();
      case "cap":
        return m.deco_icon_cap();
      case "edit":
        return m.deco_icon_edit();
      case "package":
        return m.deco_icon_package();
      default:
        return id;
    }
  }

  // Writes run one after another, and each reads the item's icon and colour
  // only when its turn comes, so a colour click followed quickly by an icon
  // click keeps both (the second write never carries the stale colour).
  let decoWrites: Promise<void> = Promise.resolve();

  function queueDeco(
    path: string,
    next: (now: { icon: string | null; color: string | null }) => {
      icon: string | null;
      color: string | null;
    },
  ): Promise<void> {
    const run = decoWrites.then(async () => {
      if (session.metadata.read_only) return;
      const deco = lookupDeco(session.metadata, path);
      const wanted = next({
        icon: deco?.icon ?? null,
        color: deco?.color ?? null,
      });
      await session.setItemDeco(path, wanted.icon, wanted.color);
    });
    decoWrites = run.catch(() => {});
    return run;
  }

  function pickColor(color: ItemColorId) {
    if (!target || readOnly) return;
    const nextColor = color || null;
    void queueDeco(target.path, (now) => ({
      icon: now.icon,
      color: nextColor,
    }));
  }

  function pickIcon(iconId: string) {
    if (!target || readOnly) return;
    const nextIcon = iconId === defaultIcon ? null : iconId;
    void queueDeco(target.path, (now) => ({
      icon: nextIcon,
      color: now.color,
    }));
  }

  function reset() {
    if (!target || readOnly || isDefault) return;
    void queueDeco(target.path, () => ({ icon: null, color: null }));
  }
</script>

{#if target}
  <Popover
    label={m.deco_title()}
    anchor={target.anchor}
    cls="deco-pop"
    onClose={() => session.closeDecoPicker()}
  >
    <div class="deco-head">
      <strong class="one-line" title={target.name}>{target.name}</strong>
      <button
        type="button"
        class="deco-reset"
        disabled={readOnly || isDefault}
        onclick={reset}
      >
        {m.deco_reset()}
      </button>
    </div>

    {#if readOnly}
      <p class="deco-ro">{m.tag_dlg_readonly()}</p>
    {/if}

    <div
      class="deco-colors"
      role="radiogroup"
      aria-label={m.deco_colors_label()}
    >
      {#each ITEM_COLOR_IDS as color (color)}
        {@const checked = activeColor === color}
        <button
          type="button"
          class={["deco-c", { def: color === "", on: checked }]}
          role="radio"
          aria-checked={checked ? "true" : "false"}
          aria-label={colorLabel(color)}
          title={colorLabel(color)}
          disabled={readOnly}
          style:background={color ? `var(--ic-${color})` : undefined}
          onclick={() => pickColor(color)}
        ></button>
      {/each}
    </div>

    <div
      class="deco-icons"
      role="radiogroup"
      aria-label={m.deco_icons_label()}
      style:--ic={activeColor ? `var(--ic-${activeColor})` : undefined}
    >
      {#each icons as iconId (iconId)}
        {@const checked = activeIcon === iconId}
        <button
          type="button"
          class={["deco-i", { on: checked, colored: Boolean(activeColor) }]}
          role="radio"
          aria-checked={checked ? "true" : "false"}
          aria-label={iconLabel(iconId)}
          title={iconLabel(iconId)}
          disabled={readOnly}
          onclick={() => pickIcon(iconId)}
        >
          <Icon
            id={decoIconToUiIcon(iconId, target.isDir ? "folder" : "note")}
            size="sm"
          />
        </button>
      {/each}
    </div>
  </Popover>
{/if}
