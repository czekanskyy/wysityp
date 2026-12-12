// @vitest-environment jsdom
import { flushSync } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { MetadataSnapshot } from "../../bindings";
import { m } from "../../paraglide/messages.js";
import {
  EMPTY_METADATA,
  FOLDER_DECO_ICONS,
  ITEM_COLOR_IDS,
  NOTE_DECO_ICONS,
} from "../metadata";
import type { Session } from "../state/session.svelte";
import {
  installBrowserGaps,
  reactive,
  render,
  type Mounted,
} from "../ui/testSupport.svelte";
import DecoPopover from "./DecoPopover.svelte";

let mounted: Mounted | null = null;
let anchor: HTMLButtonElement | null = null;

beforeAll(() => installBrowserGaps());
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  anchor?.remove();
  anchor = null;
});

type Target = {
  path: string;
  name: string;
  isDir: boolean;
  anchor: HTMLElement | null;
};

function setup(
  target: Omit<Target, "anchor"> | null,
  metadata: MetadataSnapshot = EMPTY_METADATA,
) {
  anchor = document.createElement("button");
  document.body.append(anchor);
  const session = reactive({
    decoTarget: target ? ({ ...target, anchor } as Target) : null,
    metadata,
    locale: "pl",
    setItemDeco: vi.fn(async () => {}),
    closeDecoPicker: vi.fn(),
  });
  mounted = render(DecoPopover, { session: session as unknown as Session });
  return session;
}

function group(label: string): HTMLButtonElement[] {
  const box = [...document.querySelectorAll('[role="radiogroup"]')].find(
    (el) => el.getAttribute("aria-label") === label,
  );
  if (!box) throw new Error(`no radiogroup ${label}`);
  return [...box.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
}

const colors = () => group(m.deco_colors_label());
const icons = () => group(m.deco_icons_label());
const checked = (items: HTMLButtonElement[]) =>
  items
    .filter((el) => el.getAttribute("aria-checked") === "true")
    .map((el) => el.getAttribute("aria-label"));
const reset = () =>
  [...document.querySelectorAll<HTMLButtonElement>("button.deco-reset")][0]!;

describe("DecoPopover", () => {
  // covers: AC-13
  it("draws nothing while no item is being decorated", () => {
    setup(null);
    expect(document.querySelector(".deco-pop")).toBeNull();
  });

  // covers: AC-13
  it("offers nine colours and the eighteen note icons, default ticked", () => {
    setup({ path: "a.typ", name: "a.typ", isDir: false });
    expect(colors()).toHaveLength(ITEM_COLOR_IDS.length);
    expect(ITEM_COLOR_IDS).toHaveLength(9);
    expect(icons()).toHaveLength(NOTE_DECO_ICONS.length);
    expect(NOTE_DECO_ICONS).toHaveLength(18);
    expect(checked(colors())).toEqual([m.deco_color_default()]);
    expect(checked(icons())).toEqual([m.deco_icon_file()]);
    expect(reset().disabled).toBe(true);
    expect(document.querySelector(".deco-head strong")?.textContent).toBe(
      "a.typ",
    );
  });

  // covers: AC-13
  it("uses the folder icon set and the folder default for a folder", () => {
    setup({ path: "Analiza", name: "Analiza", isDir: true });
    expect(icons()).toHaveLength(FOLDER_DECO_ICONS.length);
    expect(checked(icons())).toEqual([m.deco_icon_folder()]);
  });

  // covers: AC-13
  it("keeps the colour when an icon is picked and the icon when a colour is picked", () => {
    const session = setup(
      { path: "a.typ", name: "a.typ", isDir: false },
      {
        ...EMPTY_METADATA,
        deco: { "A.TYP": { icon: "sigma", color: "teal" } },
      },
    );
    expect(checked(icons())).toEqual([m.deco_icon_sigma()]);
    expect(checked(colors())).toEqual([m.deco_color_teal()]);

    icons()
      .find((el) => el.getAttribute("aria-label") === m.deco_icon_star())!
      .click();
    expect(session.setItemDeco).toHaveBeenLastCalledWith(
      "a.typ",
      "star",
      "teal",
    );

    colors()
      .find((el) => el.getAttribute("aria-label") === m.deco_color_pink())!
      .click();
    expect(session.setItemDeco).toHaveBeenLastCalledWith(
      "a.typ",
      "sigma",
      "pink",
    );
  });

  // covers: AC-13
  it("stores null when the default icon or default colour is picked, and resets both", () => {
    const session = setup(
      { path: "a.typ", name: "a.typ", isDir: false },
      {
        ...EMPTY_METADATA,
        deco: { "a.typ": { icon: "sigma", color: "teal" } },
      },
    );
    icons()
      .find((el) => el.getAttribute("aria-label") === m.deco_icon_file())!
      .click();
    expect(session.setItemDeco).toHaveBeenLastCalledWith("a.typ", null, "teal");

    colors()
      .find((el) => el.getAttribute("aria-label") === m.deco_color_default())!
      .click();
    expect(session.setItemDeco).toHaveBeenLastCalledWith(
      "a.typ",
      "sigma",
      null,
    );

    expect(reset().disabled).toBe(false);
    reset().click();
    expect(session.setItemDeco).toHaveBeenLastCalledWith("a.typ", null, null);
  });

  // covers: AC-1, AC-13
  it("locks every control while metadata is read only", () => {
    const session = setup(
      { path: "a.typ", name: "a.typ", isDir: false },
      {
        ...EMPTY_METADATA,
        read_only: true,
        deco: { "a.typ": { icon: "sigma", color: null } },
      },
    );
    expect(document.querySelector(".deco-ro")?.textContent).toBe(
      m.tag_dlg_readonly(),
    );
    expect([...colors(), ...icons()].every((el) => el.disabled)).toBe(true);
    expect(reset().disabled).toBe(true);
    icons()[3]!.click();
    expect(session.setItemDeco).not.toHaveBeenCalled();
  });

  // covers: AC-13
  it("closes through the session on Escape", () => {
    const session = setup({ path: "a.typ", name: "a.typ", isDir: false });
    document
      .querySelector(".deco-pop")!
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    flushSync();
    expect(session.closeDecoPicker).toHaveBeenCalled();
  });
});
