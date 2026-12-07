// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { actionCopy } from "../actionLabels";
import { BINDABLE_ACTIONS, type LabelKey } from "../actions";
import { settingsCopy } from "../settingsLabels";
import SettingsShortcuts from "./SettingsShortcuts.svelte";
import {
  accessibleName,
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "./testSupport.svelte";

type Props = Parameters<typeof SettingsShortcuts>[1];

const copy = settingsCopy();
const actions = actionCopy();

function labelOf(id: string): string {
  const spec = BINDABLE_ACTIONS.find((entry) => entry.id === id);
  if (!spec) throw new Error(`no action ${id}`);
  return actions.labels[spec.labelKey as LabelKey];
}

let mounted: Mounted | null = null;

async function show(over: Partial<Props> = {}) {
  const props = reactive<Props>({
    copy,
    error: "",
    overrides: {},
    labels: actions.labels,
    groups: actions.groups,
    onKeys: vi.fn(),
    onRecording: vi.fn(),
    ...over,
  });
  mounted = render(SettingsShortcuts, props);
  await settle();
  return props;
}

function recorder(id: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `[data-recorder="${id}"]`,
  );
  if (!found) throw new Error(`no recorder for ${id}`);
  return found;
}

/** A key press by physical key, as the window sees it. */
function press(code: string, init: KeyboardEventInit = {}): KeyboardEvent {
  return key(window, init.key ?? code, { code, ...init });
}

beforeAll(installBrowserGaps);

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = "";
});

describe("the shortcut list", () => {
  // covers: AC-23
  it("lists every bindable action once and none of the keyless choices", async () => {
    await show();
    const ids = [...document.querySelectorAll("[data-recorder]")].map((node) =>
      node.getAttribute("data-recorder"),
    );
    expect(ids.sort()).toEqual(BINDABLE_ACTIONS.map((spec) => spec.id).sort());
    expect(ids).not.toContain("theme-dark");
    expect(ids).not.toContain("language-en");
  });

  // covers: AC-23
  it("groups the rows under the palette group names", async () => {
    await show();
    const headings = [...document.querySelectorAll("h3")].map((node) =>
      node.textContent?.trim(),
    );
    expect(headings.length).toBeGreaterThan(1);
    for (const heading of headings) {
      expect(Object.values(actions.groups)).toContain(heading);
    }
  });

  // covers: AC-27
  it("shows Settings on Ctrl and comma", async () => {
    await show();
    const keys = [...recorder("settings").querySelectorAll("kbd")].map(
      (node) => node.textContent,
    );
    expect(keys).toEqual(["Ctrl", ","]);
  });

  // covers: AC-4
  it("names each recorder by its action and its shortcut", async () => {
    await show();
    expect(accessibleName(recorder("save"))).toContain(labelOf("save"));
    for (const node of document.querySelectorAll("[data-recorder]")) {
      expect(accessibleName(node)).not.toBe("");
    }
  });

  // covers: AC-23
  it("filters by action name, ignoring Polish accents and case", async () => {
    await show();
    const filter = document.querySelector(
      "input[type=search]",
    ) as HTMLInputElement;
    filter.value = "USTAWIENIA";
    filter.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(document.querySelector('[data-recorder="settings"]')).not.toBeNull();
    expect(document.querySelector('[data-recorder="save"]')).toBeNull();
  });

  // covers: AC-23
  it("filters by key", async () => {
    await show();
    const filter = document.querySelector(
      "input[type=search]",
    ) as HTMLInputElement;
    filter.value = "ctrl+shift+e";
    filter.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    const ids = [...document.querySelectorAll("[data-recorder]")].map((node) =>
      node.getAttribute("data-recorder"),
    );
    expect(ids).toEqual(["export-pdf"]);
  });

  // covers: AC-23
  it("says nothing matched when the filter finds no row", async () => {
    await show();
    const filter = document.querySelector(
      "input[type=search]",
    ) as HTMLInputElement;
    filter.value = "zzzzzz";
    filter.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(document.querySelectorAll("[data-recorder]")).toHaveLength(0);
    expect(document.body.textContent).toContain(copy.keysNoMatch);
  });
});

describe("recording a shortcut", () => {
  // covers: AC-23, AC-25
  it("records the next combination, sends the full override map, and stops", async () => {
    const props = await show();
    recorder("toggle-sidebar").click();
    await settle();
    expect(props.onRecording).toHaveBeenLastCalledWith(true);
    expect(document.querySelector(".kbd.rec")?.textContent).toBe(
      copy.keysPress,
    );

    const event = press("KeyJ", { key: "j", ctrlKey: true, altKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(props.onKeys).toHaveBeenCalledWith({
      "toggle-sidebar": "Ctrl+Alt+J",
    });
    await settle();
    expect(props.onRecording).toHaveBeenLastCalledWith(false);
    expect(document.querySelector(".kbd.rec")).toBeNull();
  });

  // covers: AC-23
  it("keeps unknown action ids in the map it sends", async () => {
    const props = await show({ overrides: { "future-thing": "Ctrl+Alt+Q" } });
    recorder("save").click();
    press("KeyJ", { key: "j", ctrlKey: true, altKey: true });
    expect(props.onKeys).toHaveBeenCalledWith({
      "future-thing": "Ctrl+Alt+Q",
      save: "Ctrl+Alt+J",
    });
  });

  // covers: AC-23
  it("Esc cancels without changing anything", async () => {
    const props = await show();
    recorder("save").click();
    const esc = press("Escape", { key: "Escape" });
    expect(esc.defaultPrevented).toBe(true);
    await settle();
    expect(props.onKeys).not.toHaveBeenCalled();
    expect(document.querySelector(".kbd.rec")).toBeNull();
    expect(props.onRecording).toHaveBeenLastCalledWith(false);
  });

  // covers: AC-23, AC-24
  it("Esc also clears a refusal the recording showed", async () => {
    await show();
    recorder("save").click();
    press("KeyB", { key: "b" });
    await settle();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    press("Escape", { key: "Escape" });
    await settle();
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(document.querySelector(".st-warn")).toBeNull();
  });

  // covers: AC-23
  it("keeps Esc from reaching the modal while it records", async () => {
    await show();
    recorder("save").click();
    const reached = vi.fn();
    document.addEventListener("keydown", reached);
    press("Escape", { key: "Escape" });
    document.removeEventListener("keydown", reached);
    expect(reached).not.toHaveBeenCalled();
  });

  // covers: AC-23
  it("Backspace and Delete remove the shortcut", async () => {
    for (const name of ["Backspace", "Delete"]) {
      const props = await show();
      recorder("save").click();
      press(name, { key: name });
      expect(props.onKeys, name).toHaveBeenCalledWith({ save: "" });
      mounted?.unmount();
      document.body.innerHTML = "";
    }
  });

  // covers: AC-24
  it("refuses a combination without Ctrl or Alt and keeps recording", async () => {
    const props = await show();
    recorder("save").click();
    press("KeyB", { key: "b" });
    press("KeyB", { key: "B", shiftKey: true });
    await settle();
    const alert = document.querySelector('[role="alert"]');
    expect(alert?.textContent?.trim()).toBe(
      "Skrót musi zawierać Ctrl albo Alt.",
    );
    expect(props.onKeys).not.toHaveBeenCalled();
    expect(document.querySelector(".kbd.rec")).not.toBeNull();
  });

  // covers: AC-24
  it("refuses the reserved combinations and names the reason", async () => {
    const props = await show();
    recorder("save").click();
    // Ctrl+Alt+S types a Polish letter with AltGr.
    press("KeyS", { key: "s", ctrlKey: true, altKey: true });
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      "Tego skrótu używa system albo klawiatura.",
    );
    for (const init of [
      { code: "KeyC", key: "c", ctrlKey: true },
      { code: "KeyV", key: "v", ctrlKey: true },
      { code: "KeyX", key: "x", ctrlKey: true },
      { code: "KeyA", key: "a", ctrlKey: true },
      { code: "F4", key: "F4", altKey: true },
      { code: "Tab", key: "Tab", altKey: true },
      { code: "Space", key: " ", altKey: true },
    ]) {
      press(init.code, init);
    }
    expect(props.onKeys).not.toHaveBeenCalled();
    expect(document.querySelector(".kbd.rec")).not.toBeNull();
  });

  // covers: spec 0014 AC-13
  it("records Ctrl+Space, refuses bare Space as missing a modifier, and refuses Alt+Space as reserved", async () => {
    const props = await show();
    recorder("save").click();
    await settle();
    press("Space", { key: " " });
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      copy.keysNeedsModifier,
    );
    expect(props.onKeys).not.toHaveBeenCalled();

    press("Space", { key: " ", altKey: true });
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      copy.keysReserved,
    );
    expect(props.onKeys).not.toHaveBeenCalled();

    press("Space", { key: " ", ctrlKey: true });
    expect(props.onKeys).toHaveBeenCalledWith({
      save: "Ctrl+Space",
      "trigger-suggest": "",
    });
  });

  // covers: spec 0015 AC-14
  it("records Alt+Enter and Ctrl+Enter while refusing bare Enter and Shift+Enter", async () => {
    const props = await show();
    const rec = recorder("save");
    rec.focus();
    rec.click();
    await settle();

    const bare = press("Enter", { key: "Enter" });
    expect(bare.defaultPrevented).toBe(true);
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      copy.keysNeedsModifier,
    );
    expect(props.onKeys).not.toHaveBeenCalled();

    press("Enter", { key: "Enter", shiftKey: true });
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      copy.keysNeedsModifier,
    );
    expect(props.onKeys).not.toHaveBeenCalled();

    press("Enter", { key: "Enter", altKey: true });
    expect(props.onKeys).toHaveBeenCalledWith({
      save: "Alt+Enter",
      "spell-fix": "",
    });
    await settle();

    recorder("spell-fix").click();
    await settle();
    press("Enter", { key: "Enter", ctrlKey: true });
    expect(props.onKeys).toHaveBeenLastCalledWith({
      "spell-fix": "Ctrl+Enter",
    });

    // Escape cancels recording cleanly after a bare Enter refusal, and multi-modifier Enter chords record.
    recorder("spell-fix").click();
    await settle();
    press("Enter", { key: "Enter" });
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      copy.keysNeedsModifier,
    );
    press("Escape", { key: "Escape" });
    await settle();
    expect(document.querySelector(".kbd.rec")).toBeNull();

    for (const [mods, expected] of [
      [{ ctrlKey: true, shiftKey: true }, "Ctrl+Shift+Enter"],
      [{ altKey: true, shiftKey: true }, "Alt+Shift+Enter"],
      [{ ctrlKey: true, altKey: true }, "Ctrl+Alt+Enter"],
    ] as const) {
      recorder("spell-fix").click();
      await settle();
      press("Enter", { key: "Enter", ...mods });
      expect(props.onKeys).toHaveBeenLastCalledWith({
        "spell-fix": expected,
      });
      await settle();
    }
  });

  // covers: AC-24
  it("ignores a bare modifier press and a key no shortcut may use", async () => {
    const props = await show();
    recorder("save").click();
    await settle();
    press("ControlLeft", { key: "Control", ctrlKey: true });
    press("AltLeft", { key: "Alt", altKey: true });
    press("ArrowLeft", { key: "ArrowLeft", ctrlKey: true });
    press("Home", { key: "Home", ctrlKey: true });
    expect(props.onKeys).not.toHaveBeenCalled();
    expect(document.querySelector(".kbd.rec")).not.toBeNull();
    // A real combination still goes through afterwards.
    press("KeyJ", { key: "j", ctrlKey: true, altKey: true });
    expect(props.onKeys).toHaveBeenCalledTimes(1);
  });

  // covers: AC-24
  it("does not accept the Windows key in a combination", async () => {
    const props = await show();
    recorder("save").click();
    press("KeyJ", { key: "j", ctrlKey: true, metaKey: true });
    expect(props.onKeys).not.toHaveBeenCalled();
  });

  // covers: AC-24
  it("moves a combination from the other action and says which one lost it", async () => {
    const props = await show();
    recorder("format:bold").click();
    // Ctrl+Alt+B is the sidebar's default.
    press("KeyB", { key: "b", ctrlKey: true, altKey: true });
    expect(props.onKeys).toHaveBeenCalledWith({
      "format:bold": "Ctrl+Alt+B",
      "toggle-sidebar": "",
    });
    await settle();
    const status = document.querySelector('[role="status"]');
    expect(status?.textContent?.trim()).toBe(
      copy.keysMoved("Ctrl+Alt+B", labelOf("toggle-sidebar")),
    );
    expect(status?.textContent).toContain("Tam usunęliśmy skrót.");
  });

  // covers: AC-23
  it("a click elsewhere ends the recording", async () => {
    const props = await show();
    recorder("save").click();
    await settle();
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await settle();
    expect(document.querySelector(".kbd.rec")).toBeNull();
    expect(props.onRecording).toHaveBeenLastCalledWith(false);
    expect(props.onKeys).not.toHaveBeenCalled();
  });

  // covers: AC-4, AC-23
  it("Tab and Shift+Tab end the recording and are not swallowed", async () => {
    for (const shiftKey of [false, true]) {
      const props = await show();
      recorder("save").click();
      await settle();
      const reached = vi.fn();
      document.addEventListener("keydown", reached);
      // Sent from the page, so the window's capture listener sees it first.
      const tab = key(document.body, "Tab", { code: "Tab", shiftKey });
      document.removeEventListener("keydown", reached);
      expect(tab.defaultPrevented, `shift ${shiftKey}`).toBe(false);
      expect(reached).toHaveBeenCalledTimes(1);
      await settle();
      expect(document.querySelector(".kbd.rec")).toBeNull();
      expect(document.querySelector('[role="alert"]')).toBeNull();
      expect(props.onRecording).toHaveBeenLastCalledWith(false);
      expect(props.onKeys).not.toHaveBeenCalled();
      // Later keys are not recorded any more.
      press("KeyJ", { key: "j", ctrlKey: true, altKey: true });
      expect(props.onKeys).not.toHaveBeenCalled();
      mounted?.unmount();
      mounted = null;
      document.body.innerHTML = "";
    }
  });

  // covers: AC-23
  it("records one action at a time", async () => {
    await show();
    recorder("save").click();
    recorder("new-note").click();
    await settle();
    expect(document.querySelectorAll(".kbd.rec")).toHaveLength(1);
    expect(recorder("save").querySelector(".kbd.rec")).not.toBeNull();
  });

  // covers: AC-23
  it("stops listening when the section goes away mid recording", async () => {
    const props = await show();
    recorder("save").click();
    mounted?.unmount();
    mounted = null;
    await settle();
    press("KeyJ", { key: "j", ctrlKey: true, altKey: true });
    expect(props.onKeys).not.toHaveBeenCalled();
    expect(props.onRecording).toHaveBeenLastCalledWith(false);
  });
});

describe("changed shortcuts", () => {
  // covers: AC-23
  it("shows no count and no reset when nothing changed", async () => {
    await show();
    expect(document.querySelector(".st-count")).toBeNull();
    expect(document.querySelector(".krow.changed")).toBeNull();
  });

  // covers: AC-23
  it("shows the default and an undo button on a changed row", async () => {
    const props = await show({ overrides: { save: "Ctrl+Alt+J" } });
    const row = recorder("save").closest(".krow") as HTMLElement;
    expect(row.classList.contains("changed")).toBe(true);
    expect(row.querySelector(".def")?.textContent).toBe(
      copy.keysDefault("Ctrl+S"),
    );
    (
      row.querySelector(`button[aria-label="${copy.keysUndo}"]`) as HTMLElement
    ).click();
    // Ctrl+S has no other owner, so the override is simply dropped.
    expect(props.onKeys).toHaveBeenCalledWith({});
  });

  // covers: AC-23
  it("says brak for an action that has no default", async () => {
    const none = BINDABLE_ACTIONS.find((spec) => !spec.key);
    if (!none) return;
    await show({ overrides: { [none.id]: "Ctrl+Alt+J" } });
    const row = recorder(none.id).closest(".krow") as HTMLElement;
    expect(row.querySelector(".def")?.textContent).toContain("brak");
  });

  // covers: AC-23
  it("counts changed rows and resets them all, keeping unknown ids", async () => {
    const props = await show({
      overrides: {
        save: "Ctrl+Alt+J",
        "new-note": "",
        "future-thing": "Ctrl+Alt+Q",
      },
    });
    expect(document.querySelector(".st-count")?.textContent).toBe(
      "Zmienione: 2",
    );
    const reset = [...document.querySelectorAll("button")].find((button) =>
      button.textContent?.includes(copy.keysReset),
    );
    reset?.click();
    expect(props.onKeys).toHaveBeenCalledWith({ "future-thing": "Ctrl+Alt+Q" });
  });

  // covers: AC-26
  it("shows the default for an action whose stored combination is bad", async () => {
    await show({ overrides: { save: "S" } });
    const keys = [...recorder("save").querySelectorAll("kbd")].map(
      (node) => node.textContent,
    );
    expect(keys).toEqual(["Ctrl", "S"]);
  });

  // covers: AC-25
  it("shows a removed shortcut as brak", async () => {
    await show({ overrides: { save: "" } });
    expect(recorder("save").textContent?.trim()).toBe(copy.keysNone);
  });

  // covers: AC-8
  it("shows a refused write above the list", async () => {
    await show({ error: "Nie zapisano: Zły skrót." });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "Zły skrót",
    );
  });
});
