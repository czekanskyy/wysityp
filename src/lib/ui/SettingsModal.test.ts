// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { actionCopy } from "../actionLabels";
import type { PreviewLook, SettingsView } from "../appearance";
import { EDITOR_PREF_DEFAULTS } from "../editorPrefs";
import { settingsCopy } from "../settingsLabels";
import SettingsModal from "./SettingsModal.svelte";
import {
  accessibleName,
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "./testSupport.svelte";

type Props = Parameters<typeof SettingsModal>[1];

const copy = settingsCopy();

const NAV_PL = [
  "Ogólne",
  "Wygląd",
  "Skróty klawiszowe",
  "Edytor źródła",
  "Strona",
  "Eksport PDF",
  "Pakiety Typst",
  "Pliki i foldery",
  "Prywatność",
  "O programie",
];

function baseView(): SettingsView {
  return {
    locale: "pl",
    theme: "system",
    accent: "blue",
    uiSize: "m",
    uiStyle: "fixed",
    topAutohide: false,
    sbAutohide: false,
    statusAutohide: false,
    vtbAutohide: true,
    pageColor: "beige",
    pageFollow: false,
    shownPage: "beige",
    restoreTabs: true,
    sourceFont: "JetBrains Mono",
    renderFont: "Inter",
    systemDark: false,
    prefs: { ...EDITOR_PREF_DEFAULTS },
    startView: "split",
    autosave: true,
    autosaveDelay: 1,
    packagesOnline: true,
    pdf: { paper: "A4", marginCm: 2.5, numbers: true, open: false },
    draftsDir: "C:\\Data\\drafts",
    typstVersion: "0.15.1",
    previewTabs: true,
    toolbar: "compact",
    statusBar: true,
  };
}

const LOOK: PreviewLook = {
  sourceFont: "JetBrains Mono",
  sourceSize: 13,
  ligatures: false,
  lineNumbers: true,
  renderFont: "Inter",
  renderSize: 17,
  lineHeight: 1.65,
  align: "left",
};

function makeProps(over: Partial<Props> = {}): Props {
  const actions = actionCopy();
  return reactive<Props>({
    open: false,
    restore: null,
    copy,
    view: baseView(),
    look: { ...LOOK },
    error: "",
    onClose: vi.fn(),
    onFocusFallback: vi.fn(),
    onLocale: vi.fn(),
    onTheme: vi.fn(),
    onAccent: vi.fn(),
    onUiSize: vi.fn(),
    onPageColor: vi.fn(),
    onPageFollow: vi.fn(),
    onRestoreTabs: vi.fn(),
    onFonts: vi.fn(),
    onSetting: vi.fn(),
    onStartView: vi.fn(),
    keys: {},
    actionLabels: actions.labels,
    actionGroups: actions.groups,
    onKeys: vi.fn(),
    onRecording: vi.fn(),
    onListPackages: vi.fn(async () => []),
    onClearPackages: vi.fn(async () => 0),
    onListDictionary: vi.fn(async () => []),
    onAddDictionaryWord: vi.fn(async (word: string) => [word]),
    onRemoveDictionaryWord: vi.fn(async () => []),
    onChangeDraftsDir: vi.fn(async () => null),
    onReadSettingsFile: vi.fn(async () => ({
      path: "C:\\Config\\settings.json",
      text: '{"locale":"pl"}',
      exists: true,
    })),
    shortcutKeys: ["Ctrl", "/"],
    onAppVersion: vi.fn(async () => "0.7.2"),
    onShowShortcuts: vi.fn(),
    ...over,
  });
}

let mounted: Mounted | null = null;

async function openModal(over: Partial<Props> = {}) {
  const props = makeProps({ open: true, ...over });
  mounted = render(SettingsModal, props);
  await settle();
  const dialog = document.querySelector("dialog") as HTMLDialogElement;
  return { props, dialog };
}

function nav(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>(".st-nav li button")];
}

async function goTo(name: string) {
  const button = nav().find((entry) => entry.textContent?.trim() === name);
  if (!button) throw new Error(`no nav item ${name}`);
  button.click();
  await settle();
}

function byName<T extends Element = HTMLElement>(
  selector: string,
  name: string,
): T {
  const found = [...document.querySelectorAll(selector)].find(
    (element) => accessibleName(element) === name,
  );
  if (!found) throw new Error(`no ${selector} named "${name}"`);
  return found as T;
}

function radios(group: string): HTMLElement[] {
  return [
    ...byName('[role="radiogroup"]', group).querySelectorAll<HTMLElement>(
      '[role="radio"]',
    ),
  ];
}

beforeAll(installBrowserGaps);

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = "";
});

describe("opening and closing the modal", () => {
  // covers: AC-1
  it("stays closed until open turns true, then opens as a modal dialog", async () => {
    const props = makeProps();
    mounted = render(SettingsModal, props);
    await settle();
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    expect(dialog.open).toBe(false);
    props.open = true;
    await settle();
    expect(dialog.open).toBe(true);
  });

  // covers: AC-1, AC-4
  it("puts focus on the current section when it opens", async () => {
    await openModal();
    const current = document.querySelector('[aria-current="page"]');
    expect(current?.textContent?.trim()).toBe("Ogólne");
    expect(document.activeElement).toBe(current);
  });

  // covers: AC-1
  it("gives focus back to the element that opened it when it closes", async () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    const { props, dialog } = await openModal({ restore: trigger });
    props.open = false;
    await settle();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(props.onFocusFallback).not.toHaveBeenCalled();
  });

  // covers: AC-1
  it("asks for the fallback focus when the opener is gone", async () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    const { props } = await openModal({ restore: trigger });
    trigger.remove();
    props.open = false;
    await settle();
    expect(props.onFocusFallback).toHaveBeenCalledTimes(1);
  });

  // covers: AC-1
  it("closes from the close button, and from a click on the scrim only", async () => {
    const { props, dialog } = await openModal();
    document
      .querySelector<HTMLButtonElement>(".st-nav .back")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(props.onClose).toHaveBeenCalledTimes(1);

    document.querySelector<HTMLElement>(".st-main")?.click();
    expect(props.onClose).toHaveBeenCalledTimes(1);

    dialog.click();
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  // covers: AC-1
  it("stays open when a press starts in the box and the click lands on the scrim", async () => {
    const { props, dialog } = await openModal();
    document
      .querySelector(".st-main")
      ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    dialog.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(props.onClose).not.toHaveBeenCalled();
    // A real press and click on the scrim still closes it.
    dialog.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    dialog.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  // covers: AC-1
  it("closes on Esc and stops the browser from closing it by itself", async () => {
    const { props, dialog } = await openModal();
    const cancel = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  // covers: AC-1, AC-4
  it("opens again after a close with the same section still marked", async () => {
    const { props, dialog } = await openModal();
    await goTo("Wygląd");
    props.open = false;
    await settle();
    props.open = true;
    await settle();
    expect(dialog.open).toBe(true);
    expect(
      document.querySelector('[aria-current="page"]')?.textContent?.trim(),
    ).toBe("Wygląd");
  });
});

describe("Esc layering", () => {
  // covers: AC-1, AC-24
  it("leaves the modal open while a shortcut is being recorded", async () => {
    const { props, dialog } = await openModal();
    await goTo("Skróty klawiszowe");
    expect(props.onRecording).not.toHaveBeenCalled();
    document.querySelector<HTMLButtonElement>("[data-recorder]")?.click();
    expect(props.onRecording).toHaveBeenLastCalledWith(true);

    const cancel = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(cancel.defaultPrevented).toBe(true);
  });

  // covers: AC-1, AC-23
  it("Esc in the recorder stops the recording and keeps the modal open", async () => {
    const { props, dialog } = await openModal();
    await goTo("Skróty klawiszowe");
    document.querySelector<HTMLButtonElement>("[data-recorder]")?.click();
    const esc = key(window, "Escape");
    expect(esc.defaultPrevented).toBe(true);
    await settle();
    expect(props.onRecording).toHaveBeenLastCalledWith(false);
    expect(props.onKeys).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
    // The next Esc, with nothing recording, closes the modal.
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  // covers: AC-1, AC-23
  it("a click on the scrim that ends a recording keeps the modal open", async () => {
    const { props, dialog } = await openModal();
    await goTo("Skróty klawiszowe");
    document.querySelector<HTMLButtonElement>("[data-recorder]")?.click();
    await settle();
    dialog.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    dialog.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await settle();
    expect(props.onRecording).toHaveBeenLastCalledWith(false);
    expect(document.querySelector(".kbd.rec")).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
    // With nothing recording, the next click on the scrim closes it.
    dialog.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    dialog.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  // covers: AC-1, AC-4
  it("Tab in the recorder stops the recording and keeps the modal open", async () => {
    const { props } = await openModal();
    await goTo("Skróty klawiszowe");
    document.querySelector<HTMLButtonElement>("[data-recorder]")?.click();
    const tab = key(window, "Tab");
    expect(tab.defaultPrevented).toBe(false);
    await settle();
    expect(props.onRecording).toHaveBeenLastCalledWith(false);
    expect(props.onKeys).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  // covers: AC-32
  it("Esc on the clear cache question only answers it", async () => {
    const { props, dialog } = await openModal({
      onListPackages: vi.fn(async () => [
        { namespace: "preview", name: "cetz", version: "0.3.0", bytes: 2048 },
      ]),
    });
    await goTo("Pakiety Typst");
    byName("button", copy.packagesClear).click();
    await settle();
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();

    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    await settle();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();

    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  // covers: AC-36
  it("Esc on the shown settings file only hides it", async () => {
    const { props, dialog } = await openModal();
    await goTo("Pliki i foldery");
    byName("button", copy.filesShow).click();
    await settle();
    expect(document.querySelector("#st-settings-file pre")).not.toBeNull();

    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    await settle();
    expect(document.querySelector("#st-settings-file")).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  // covers: AC-32, AC-36
  it("forgets an open question or file view when the section changes", async () => {
    const { props } = await openModal({
      onListPackages: vi.fn(async () => [
        { namespace: "preview", name: "cetz", version: "0.3.0", bytes: 2048 },
      ]),
    });
    await goTo("Pakiety Typst");
    byName("button", copy.packagesClear).click();
    await settle();
    await goTo("Ogólne");
    await goTo("Pakiety Typst");
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    // With the question gone, Esc closes the modal at once.
    document
      .querySelector("dialog")
      ?.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe("navigation", () => {
  // covers: AC-3
  it("lists the ten sections in the Polish order of the spec", async () => {
    await openModal();
    expect(nav().map((entry) => entry.textContent?.trim())).toEqual(NAV_PL);
  });

  // covers: AC-4
  it("marks exactly one section as the current page and moves the mark on a click", async () => {
    await openModal();
    for (const name of NAV_PL) {
      await goTo(name);
      const marked = document.querySelectorAll('[aria-current="page"]');
      expect(marked).toHaveLength(1);
      expect(marked[0]?.textContent?.trim()).toBe(name);
      expect(document.querySelector(".st-main h2")?.textContent?.trim()).toBe(
        name,
      );
    }
  });

  // covers: AC-3
  it("names no assistant and no prototype card in any section", async () => {
    await openModal();
    for (const name of NAV_PL) {
      await goTo(name);
      const text = document.querySelector("dialog")?.textContent ?? "";
      expect(text, name).not.toMatch(/asystent|assistant|prototyp|\bAI\b/i);
    }
  });

  // covers: AC-4
  it("names the nav and every group for a screen reader", async () => {
    await openModal();
    expect(document.querySelector("nav")?.getAttribute("aria-label")).toBe(
      "Sekcje ustawień",
    );
    for (const list of document.querySelectorAll(".st-nav ul")) {
      expect(accessibleName(list)).not.toBe("");
    }
  });

  // covers: AC-37
  it("opens Pakiety Typst from the network row on Prywatność", async () => {
    await openModal();
    await goTo("Prywatność");
    const rows = [...document.querySelectorAll(".st-main .r b")].map((row) =>
      row.textContent?.trim(),
    );
    expect(rows).toEqual([
      "Telemetria",
      "Połączenia sieciowe",
      "Twoje notatki",
    ]);
    document.querySelector<HTMLButtonElement>(".st-main .r button")?.click();
    await settle();
    expect(
      document.querySelector('[aria-current="page"]')?.textContent?.trim(),
    ).toBe("Pakiety Typst");
  });
});

describe("accessibility of every control", () => {
  // covers: AC-4
  it("gives each control in each section an accessible name", async () => {
    await openModal({
      onListPackages: vi.fn(async () => [
        { namespace: "preview", name: "cetz", version: "0.3.0", bytes: 2048 },
      ]),
    });
    for (const name of NAV_PL) {
      await goTo(name);
      const controls = document.querySelectorAll(
        ".st-main button, .st-main select, .st-main input, .st-main [role='radio'], .st-main [role='switch']",
      );
      expect(controls.length, name).toBeGreaterThan(0);
      for (const control of controls) {
        expect(
          accessibleName(control),
          `${name}: ${control.outerHTML.slice(0, 80)}`,
        ).not.toBe("");
      }
    }
  });

  // covers: AC-4
  it("keeps every control reachable with Tab (none has a positive or hidden tab stop)", async () => {
    await openModal();
    for (const name of NAV_PL) {
      await goTo(name);
      for (const control of document.querySelectorAll<HTMLElement>(
        ".st-main button, .st-main select, .st-main input",
      )) {
        expect(control.tabIndex, name).toBeLessThanOrEqual(0);
      }
      // Each radio group keeps exactly one tab stop, on its checked radio.
      for (const group of document.querySelectorAll('[role="radiogroup"]')) {
        const stops = [...group.querySelectorAll<HTMLElement>('[role="radio"]')]
          .filter((radio) => radio.tabIndex === 0)
          .map((radio) => radio.getAttribute("aria-checked"));
        expect(stops, name).toEqual(["true"]);
      }
    }
  });

  // covers: AC-4
  it("keeps the preview boxes out of the Tab order", async () => {
    await openModal();
    await goTo("Wygląd");
    const aside = document.querySelector<HTMLElement>(".st-pv");
    const source = document.querySelector<HTMLElement>(".st-pv pre.src-prev");
    expect(aside?.tabIndex).toBe(-1);
    expect(source?.tabIndex).toBe(-1);
  });

  // covers: AC-1, AC-4
  it("shows no focus ring on the section after a mouse open, until a key is pressed", async () => {
    const props = makeProps();
    mounted = render(SettingsModal, props);
    await settle();
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    window.dispatchEvent(new Event("pointerdown"));
    props.open = true;
    await settle();
    expect(dialog.classList.contains("quiet")).toBe(true);
    key(dialog, "ArrowDown");
    await settle();
    expect(dialog.classList.contains("quiet")).toBe(false);
  });

  // covers: AC-1, AC-4
  it("keeps the focus ring when the keyboard opened it", async () => {
    const props = makeProps();
    mounted = render(SettingsModal, props);
    await settle();
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    key(window, ",", { ctrlKey: true });
    props.open = true;
    await settle();
    expect(dialog.classList.contains("quiet")).toBe(false);
  });

  // covers: AC-4
  it("uses real buttons for switches and describes them with their hint", async () => {
    await openModal();
    for (const name of ["Ogólne", "Wygląd", "Edytor źródła", "Eksport PDF"]) {
      await goTo(name);
      for (const sw of document.querySelectorAll<HTMLElement>(
        '[role="switch"]',
      )) {
        expect(sw.tagName).toBe("BUTTON");
        expect(["true", "false"]).toContain(sw.getAttribute("aria-checked"));
        const describedBy = sw.getAttribute("aria-describedby");
        if (describedBy) {
          expect(document.getElementById(describedBy), name).not.toBeNull();
        }
      }
    }
  });

  // covers: AC-4
  it("labels the dialog itself", async () => {
    const { dialog } = await openModal();
    expect(dialog.getAttribute("aria-label")).toBe("Ustawienia");
  });
});

describe("Ogólne", () => {
  // covers: AC-10
  it("sends the other language when it is chosen", async () => {
    const { props } = await openModal();
    const [pl, en] = radios(copy.localeLabel);
    expect(pl?.getAttribute("aria-checked")).toBe("true");
    en?.click();
    expect(props.onLocale).toHaveBeenCalledWith("en");
  });

  // covers: AC-6, AC-8
  it("keeps showing the saved language until the saved value comes back", async () => {
    const { props } = await openModal();
    const [pl, en] = radios(copy.localeLabel);
    en?.click();
    await settle();
    // The write was refused, so the view never changed.
    expect(pl?.getAttribute("aria-checked")).toBe("true");
    expect(en?.getAttribute("aria-checked")).toBe("false");
    props.view.locale = "en";
    await settle();
    expect(radios(copy.localeLabel)[1]?.getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  // covers: AC-15
  it("sends restore_tabs as the opposite of what the switch shows", async () => {
    const { props } = await openModal();
    const sw = byName('[role="switch"]', copy.restoreTabs);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    sw.click();
    expect(props.onRestoreTabs).toHaveBeenCalledWith(false);
    props.view.restoreTabs = false;
    await settle();
    sw.click();
    expect(props.onRestoreTabs).toHaveBeenLastCalledWith(true);
  });

  // covers: spec 0011 AC-19
  it("writes preview_tabs from the Karty podglądu switch", async () => {
    const { props } = await openModal();
    const sw = byName('[role="switch"]', copy.previewTabs);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    sw.click();
    expect(props.onSetting).toHaveBeenCalledWith({
      key: "preview_tabs",
      value: false,
    });
  });
});

describe("Wygląd", () => {
  // covers: spec 0011 AC-24
  it("writes toolbar from the Pasek narzędzi control in Układ", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const options = radios(copy.toolbar);
    expect(options).toHaveLength(2);
    expect(options[0]?.getAttribute("aria-checked")).toBe("true");
    options[1]?.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "toolbar",
      value: "full",
    });
  });

  // covers: spec 0011 AC-30, AC-37
  it("writes status_bar from the Pasek stanu switch in Układ", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const sw = byName('[role="switch"]', copy.statusBar);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    sw.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "status_bar",
      value: false,
    });
  });

  // covers: AC-11
  it("offers system, light, and dark and sends the one clicked", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const options = radios(copy.themeLabel);
    expect(options).toHaveLength(3);
    options[2]?.click();
    expect(props.onTheme).toHaveBeenLastCalledWith("dark");
    options[1]?.click();
    expect(props.onTheme).toHaveBeenLastCalledWith("light");
  });

  // covers: AC-4
  it("moves the theme with the arrow keys, wrapping at the ends, and Home and End", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const group = byName('[role="radiogroup"]', copy.themeLabel);
    const first = radios(copy.themeLabel)[0] as HTMLElement;
    const event = key(first, "ArrowRight");
    expect(event.defaultPrevented).toBe(true);
    expect(props.onTheme).toHaveBeenLastCalledWith("light");
    key(first, "ArrowLeft");
    expect(props.onTheme).toHaveBeenLastCalledWith("dark");
    key(first, "End");
    expect(props.onTheme).toHaveBeenLastCalledWith("dark");
    props.view.theme = "dark";
    await settle();
    key(group.querySelector('[aria-checked="true"]') as HTMLElement, "Home");
    expect(props.onTheme).toHaveBeenLastCalledWith("system");
  });

  // covers: AC-4
  it("does not let the arrow keys reach the window handlers", async () => {
    await openModal();
    await goTo("Wygląd");
    const seen = vi.fn();
    window.addEventListener("keydown", seen);
    key(radios(copy.themeLabel)[0] as HTMLElement, "ArrowRight");
    window.removeEventListener("keydown", seen);
    expect(seen).not.toHaveBeenCalled();
  });

  // covers: AC-12
  it("lists the five accents by name and sends the chosen one", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const dots = radios(copy.accentLabel);
    expect(dots).toHaveLength(5);
    expect(dots.map(accessibleName)).toEqual([
      copy.accents.blue,
      copy.accents.teal,
      copy.accents.violet,
      copy.accents.amber,
      copy.accents.green,
    ]);
    dots[2]?.click();
    expect(props.onAccent).toHaveBeenCalledWith("violet");
  });

  // covers: AC-12
  it("does not send the accent that is already chosen", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    radios(copy.accentLabel)[0]?.click();
    expect(props.onAccent).not.toHaveBeenCalled();
  });

  // covers: AC-4, AC-12
  it("walks the accents with the arrow keys and moves focus to the new one", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const dots = radios(copy.accentLabel);
    key(dots[0] as HTMLElement, "ArrowRight");
    expect(props.onAccent).toHaveBeenLastCalledWith("teal");
    await Promise.resolve();
    expect(document.activeElement).toBe(dots[1]);
    key(dots[0] as HTMLElement, "ArrowLeft");
    expect(props.onAccent).toHaveBeenLastCalledWith("green");
  });

  // covers: AC-13
  it("sends the chosen UI size", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const sizes = radios(copy.uiSizeLabel);
    expect(sizes).toHaveLength(3);
    sizes[2]?.click();
    expect(props.onUiSize).toHaveBeenCalledWith("l");
  });

  // covers: AC-11
  it("hints which theme Windows is in now", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const hint = () => document.getElementById("st-theme-hint")?.textContent;
    expect(hint()).toContain("jasny");
    props.view.systemDark = true;
    await settle();
    expect(hint()).toContain("ciemny");
  });

  // covers: AC-14
  it("dims the page swatches while page_follow is on and checks the shown colour", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const group = () => document.querySelector<HTMLElement>(".pcs");
    expect(group()?.classList.contains("dim")).toBe(false);
    props.view.pageFollow = true;
    props.view.shownPage = "graphite";
    await settle();
    expect(group()?.classList.contains("dim")).toBe(true);
    const checked = [...(group()?.querySelectorAll('[role="radio"]') ?? [])]
      .filter((radio) => radio.getAttribute("aria-checked") === "true")
      .map((radio) => radio.querySelector(".sheet")?.getAttribute("data-page"));
    expect(checked).toEqual(["graphite"]);
  });

  // covers: AC-14
  it("turns page_follow off before a swatch sets the colour by hand", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    props.view.pageFollow = true;
    props.view.shownPage = "white";
    await settle();
    const calls: string[] = [];
    (props.onPageFollow as ReturnType<typeof vi.fn>).mockImplementation(
      (next: boolean) => calls.push(`follow:${next}`),
    );
    (props.onPageColor as ReturnType<typeof vi.fn>).mockImplementation(
      (next: string) => calls.push(`color:${next}`),
    );
    const swatches = [
      ...document.querySelectorAll<HTMLElement>('.pcs [role="radio"]'),
    ];
    swatches[2]?.click();
    expect(calls).toEqual(["follow:false", "color:graphite"]);
  });

  // covers: AC-14
  it("does not rewrite page_color when the stored colour is clicked", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const swatches = [
      ...document.querySelectorAll<HTMLElement>('.pcs [role="radio"]'),
    ];
    swatches[1]?.click(); // beige, the stored colour
    expect(props.onPageColor).not.toHaveBeenCalled();
    expect(props.onPageFollow).not.toHaveBeenCalled();
  });

  // covers: AC-4, AC-14
  it("walks the page swatches with the arrow keys", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const swatches = [
      ...document.querySelectorAll<HTMLElement>('.pcs [role="radio"]'),
    ];
    key(swatches[1] as HTMLElement, "ArrowRight");
    expect(props.onPageColor).toHaveBeenLastCalledWith("graphite");
    key(swatches[1] as HTMLElement, "ArrowLeft");
    expect(props.onPageColor).toHaveBeenLastCalledWith("white");
  });

  // covers: AC-14
  it("sends page_follow through its switch", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const sw = [...document.querySelectorAll('[role="switch"]')][0];
    sw?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(props.onPageFollow).toHaveBeenCalledWith(true);
  });
});

describe("Edytor źródła", () => {
  // covers: AC-16
  it("steps the source size by one and sends it as source_size", async () => {
    const { props } = await openModal();
    await goTo("Edytor źródła");
    const group = byName('[role="group"]', copy.sourceSizeLabel);
    const [less, more] = group.querySelectorAll("button");
    more?.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "source_size",
      value: 14,
    });
    // Rust answers with the saved value before the next click.
    props.view.prefs = { ...props.view.prefs, sourceSize: 14 };
    await settle();
    less?.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "source_size",
      value: 13,
    });
  });

  // covers: AC-16
  it("counts two quick clicks as two steps before the saved value comes back", async () => {
    const { props } = await openModal();
    await goTo("Edytor źródła");
    const group = byName('[role="group"]', copy.sourceSizeLabel);
    const more = group.querySelectorAll("button")[1];
    more?.click();
    more?.click();
    expect(props.onSetting).toHaveBeenNthCalledWith(1, {
      key: "source_size",
      value: 14,
    });
    expect(props.onSetting).toHaveBeenNthCalledWith(2, {
      key: "source_size",
      value: 15,
    });
    // Once the saved value arrives, the next click builds on it.
    props.view.prefs = { ...props.view.prefs, sourceSize: 15 };
    await settle();
    more?.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "source_size",
      value: 16,
    });
  });

  // covers: AC-16
  it("drops the pending step when the write fails", async () => {
    const { props } = await openModal();
    await goTo("Edytor źródła");
    const group = byName('[role="group"]', copy.sourceSizeLabel);
    const more = group.querySelectorAll("button")[1];
    more?.click();
    props.error = "Nie udało się zapisać.";
    await settle();
    props.error = "";
    await settle();
    more?.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "source_size",
      value: 14,
    });
  });

  // covers: AC-16
  it("disables the stepper buttons at 11 and 20 px", async () => {
    const { props } = await openModal();
    await goTo("Edytor źródła");
    const buttons = () =>
      byName('[role="group"]', copy.sourceSizeLabel).querySelectorAll("button");
    props.view.prefs = { ...props.view.prefs, sourceSize: 11 };
    await settle();
    expect(buttons()[0]?.disabled).toBe(true);
    expect(buttons()[1]?.disabled).toBe(false);
    props.view.prefs = { ...props.view.prefs, sourceSize: 20 };
    await settle();
    expect(buttons()[0]?.disabled).toBe(false);
    expect(buttons()[1]?.disabled).toBe(true);
  });

  // covers: AC-16
  it("shows the size in pixels and announces a change politely", async () => {
    await openModal();
    await goTo("Edytor źródła");
    const live = byName('[role="group"]', copy.sourceSizeLabel).querySelector(
      "[aria-live]",
    );
    expect(live?.getAttribute("aria-live")).toBe("polite");
    expect(live?.textContent).toContain("13");
  });

  // covers: AC-16
  it("sends ligatures, line numbers, wrap, autopair, and list continuation", async () => {
    const { props } = await openModal();
    await goTo("Edytor źródła");
    const cases: [string, string, boolean][] = [
      [copy.ligaturesLabel, "ligatures", true],
      [copy.lineNumbers, "line_numbers", false],
      [copy.wrap, "wrap", false],
      [copy.autopair, "autopair", false],
      [copy.listContinue, "list_continue", false],
      [copy.autocomplete, "autocomplete", false],
    ];
    for (const [label, settingKey, value] of cases) {
      byName('[role="switch"]', label).click();
      expect(props.onSetting, label).toHaveBeenLastCalledWith({
        key: settingKey,
        value,
      });
    }
    const hint = document.getElementById("st-autocomplete-hint");
    expect(hint?.querySelector("code")?.textContent).toBe("@");
    const autoSwitch = byName('[role="switch"]', copy.autocomplete);
    expect(autoSwitch.getAttribute("aria-checked")).toBe("true");
    expect(autoSwitch.getAttribute("aria-describedby")).toBe(
      "st-autocomplete-hint",
    );
    props.view.prefs = { ...props.view.prefs, autocomplete: false };
    await settle();
    expect(autoSwitch.getAttribute("aria-checked")).toBe("false");
    autoSwitch.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "autocomplete",
      value: true,
    });
  });

  // covers: AC-18, spec 0027 criterion 1
  it("offers Split and Page as the start view and sends the chosen one", async () => {
    const { props } = await openModal();
    await goTo("Edytor źródła");
    const views = radios(copy.startViewLabel);
    expect(views.map((view) => view.textContent?.trim())).toEqual([
      copy.views.split,
      copy.views.rendered,
    ]);
    views[1]?.click();
    expect(props.onStartView).toHaveBeenLastCalledWith("rendered");
    expect(props.onSetting).not.toHaveBeenCalled();
  });

  // covers: AC-22
  it("offers the four autosave delays and disables them when autosave is off", async () => {
    const { props } = await openModal();
    await goTo("Edytor źródła");
    const select = () =>
      byName<HTMLSelectElement>("select", copy.autosaveDelay);
    expect([...select().options].map((option) => option.value)).toEqual([
      "0.5",
      "1",
      "2",
      "5",
    ]);
    expect(select().value).toBe("1");
    expect(select().disabled).toBe(false);
    select().value = "2";
    select().dispatchEvent(new Event("change", { bubbles: true }));
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "autosave_delay",
      value: 2,
    });
    props.view.autosave = false;
    await settle();
    expect(select().disabled).toBe(true);
  });

  // covers: AC-16
  it("sends a font picked from the list, keeping the page font", async () => {
    const { props } = await openModal();
    await goTo("Edytor źródła");
    const select = byName<HTMLSelectElement>("select", copy.sourceFontLabel);
    const other = [...select.options].find(
      (option) => option.value !== "JetBrains Mono",
    );
    select.value = other?.value ?? "";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(props.onFonts).toHaveBeenCalledWith(other?.value, "Inter");
  });

  // covers: AC-16
  it("adds an unlisted saved font to the list so it still shows", async () => {
    await openModal({
      view: { ...baseView(), sourceFont: "Comic Mono" },
    });
    await goTo("Edytor źródła");
    const select = byName<HTMLSelectElement>("select", copy.sourceFontLabel);
    expect(select.value).toBe("Comic Mono");
    const custom = byName<HTMLInputElement>(
      "input",
      `${copy.sourceFontLabel}: ${copy.fontOther}`,
    );
    expect(custom.value).toBe("Comic Mono");
  });

  // covers: AC-16
  it("sends a typed font on Enter and ignores an empty or unchanged one", async () => {
    const { props } = await openModal();
    await goTo("Edytor źródła");
    const input = byName<HTMLInputElement>(
      "input",
      `${copy.sourceFontLabel}: ${copy.fontOther}`,
    );
    input.value = "  Fira Code ";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const enter = key(input, "Enter");
    expect(enter.defaultPrevented).toBe(true);
    expect(props.onFonts).toHaveBeenCalledWith("Fira Code", "Inter");

    (props.onFonts as ReturnType<typeof vi.fn>).mockClear();
    input.value = "   ";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    key(input, "Enter");
    expect(props.onFonts).not.toHaveBeenCalled();
  });
});

describe("Strona", () => {
  // covers: AC-17
  it("steps page text size by one pixel between 13 and 24", async () => {
    const { props } = await openModal();
    await goTo("Strona");
    const group = () =>
      byName('[role="group"]', copy.renderSizeLabel).querySelectorAll("button");
    group()[1]?.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "render_size",
      value: 18,
    });
    props.view.prefs = { ...props.view.prefs, renderSize: 24 };
    await settle();
    expect(group()[1]?.disabled).toBe(true);
    props.view.prefs = { ...props.view.prefs, renderSize: 13 };
    await settle();
    expect(group()[0]?.disabled).toBe(true);
  });

  // covers: AC-17
  it("steps line height by 0.05 without float drift and stops at both ends", async () => {
    const { props } = await openModal();
    await goTo("Strona");
    const group = () =>
      byName('[role="group"]', copy.lineHeightLabel).querySelectorAll("button");
    group()[1]?.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "line_height",
      value: 1.7,
    });
    props.view.prefs = { ...props.view.prefs, lineHeight: 1.7 };
    await settle();
    group()[0]?.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "line_height",
      value: 1.65,
    });
    props.view.prefs = { ...props.view.prefs, lineHeight: 2 };
    await settle();
    expect(group()[1]?.disabled).toBe(true);
    props.view.prefs = { ...props.view.prefs, lineHeight: 1.3 };
    await settle();
    expect(group()[0]?.disabled).toBe(true);
  });

  // covers: AC-17
  it("shows line height with a comma in Polish and a point in English", async () => {
    const { props } = await openModal();
    await goTo("Strona");
    const live = () =>
      byName('[role="group"]', copy.lineHeightLabel).querySelector(
        "[aria-live]",
      )?.textContent;
    expect(live()).toBe("1,65");
    props.view.locale = "en";
    props.copy = settingsCopy();
    await settle();
    expect(live()).toBe("1.65");
  });

  // covers: AC-17
  it("sends the alignment", async () => {
    const { props } = await openModal();
    await goTo("Strona");
    const [, justify] = radios(copy.alignLabel);
    justify?.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "align",
      value: "justify",
    });
  });

  // covers: AC-17
  it("sends a page font picked from the list, keeping the source font", async () => {
    const { props } = await openModal();
    await goTo("Strona");
    const select = byName<HTMLSelectElement>("select", copy.renderFontLabel);
    const other = [...select.options].find(
      (option) => option.value !== "Inter",
    );
    select.value = other?.value ?? "";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(props.onFonts).toHaveBeenCalledWith("JetBrains Mono", other?.value);
  });
});

describe("Eksport PDF", () => {
  // covers: AC-28
  it("lists the three papers and sends the chosen one", async () => {
    const { props } = await openModal();
    await goTo("Eksport PDF");
    const select = document.querySelector<HTMLSelectElement>("#st-pdf-paper");
    expect([...(select?.options ?? [])].map((option) => option.value)).toEqual([
      "A4",
      "A5",
      "Letter",
    ]);
    if (!select) throw new Error("no paper select");
    select.value = "A5";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "pdf_paper",
      value: "A5",
    });
  });

  // covers: AC-28
  it("steps the margin by half a centimetre, stops at 1 and 4, and writes a comma", async () => {
    const { props } = await openModal();
    await goTo("Eksport PDF");
    const group = () => byName('[role="group"]', copy.pdfMargin);
    const buttons = () => group().querySelectorAll("button");
    expect(group().querySelector("[aria-live]")?.textContent).toContain("2,5");
    buttons()[1]?.click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "pdf_margin",
      value: 3,
    });
    props.view.pdf = { ...props.view.pdf, marginCm: 4 };
    await settle();
    expect(buttons()[1]?.disabled).toBe(true);
    props.view.pdf = { ...props.view.pdf, marginCm: 1 };
    await settle();
    expect(buttons()[0]?.disabled).toBe(true);
  });

  // covers: AC-28, AC-29
  it("sends page numbers and open after export", async () => {
    const { props } = await openModal();
    await goTo("Eksport PDF");
    const switches = [...document.querySelectorAll('[role="switch"]')];
    expect(switches).toHaveLength(2);
    switches[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "pdf_numbers",
      value: false,
    });
    switches[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "pdf_open",
      value: true,
    });
  });
});

describe("Pakiety Typst", () => {
  const cached = [
    { namespace: "preview", name: "cetz", version: "0.3.0", bytes: 2048 },
    { namespace: "preview", name: "tablex", version: "0.0.8", bytes: 512 },
  ];

  // covers: AC-31
  it("sends packages_online through its switch", async () => {
    const { props } = await openModal();
    await goTo("Pakiety Typst");
    byName('[role="switch"]', copy.packagesOnline).click();
    expect(props.onSetting).toHaveBeenLastCalledWith({
      key: "packages_online",
      value: false,
    });
  });

  // covers: AC-32
  it("lists each package as namespace, name and version", async () => {
    await openModal({ onListPackages: vi.fn(async () => cached) });
    await goTo("Pakiety Typst");
    await settle();
    const items = [...document.querySelectorAll(".pk li")].map((item) =>
      item.firstChild?.textContent?.trim(),
    );
    expect(items).toEqual(["@preview/cetz:0.3.0", "@preview/tablex:0.0.8"]);
  });

  // covers: AC-32
  it("says the cache is empty and disables the clear button", async () => {
    await openModal();
    await goTo("Pakiety Typst");
    await settle();
    expect(document.querySelector(".st-sec .st-note")?.textContent).toContain(
      "Pamięć pakietów jest pusta.",
    );
    expect(
      byName<HTMLButtonElement>("button", copy.packagesClear).disabled,
    ).toBe(true);
  });

  // covers: AC-32
  it("asks first, and clears nothing when the answer is no", async () => {
    const { props } = await openModal({
      onListPackages: vi.fn(async () => cached),
    });
    await goTo("Pakiety Typst");
    await settle();
    byName("button", copy.packagesClear).click();
    await settle();
    const ask = document.querySelector('[role="alertdialog"]');
    expect(ask?.textContent).toContain("Wyczyścić pamięć pakietów?");
    // The safe answer holds the focus.
    expect(accessibleName(document.activeElement as Element)).toBe(copy.cancel);
    byName("button", copy.cancel).click();
    await settle();
    expect(props.onClearPackages).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });

  // covers: AC-32
  it("clears after a yes, reports the freed size, and reloads the list", async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce(cached)
      .mockResolvedValueOnce([]);
    const { props } = await openModal({
      onListPackages: list,
      onClearPackages: vi.fn(async () => 1_572_864),
    });
    await goTo("Pakiety Typst");
    await settle();
    byName("button", copy.packagesClear).click();
    await settle();
    const yes = [
      ...document.querySelectorAll('[role="alertdialog"] button'),
    ][0];
    (yes as HTMLButtonElement).click();
    await settle();
    expect(props.onClearPackages).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledTimes(2);
    const status = [...document.querySelectorAll('[role="status"]')].map(
      (node) => node.textContent,
    );
    expect(status.join(" ")).toContain("1,5");
    expect(document.querySelector(".pk")).toBeNull();
  });

  // covers: AC-32
  it("reads the list again each time the modal opens on this section", async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(cached);
    const { props } = await openModal({ onListPackages: list });
    await goTo("Pakiety Typst");
    await settle();
    expect(list).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".pk")).toBeNull();
    props.open = false;
    await settle();
    props.open = true;
    await settle();
    expect(list).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll(".pk li")).toHaveLength(2);
  });

  // covers: AC-32
  it("shows why a clear failed instead of a freed size", async () => {
    await openModal({
      onListPackages: vi.fn(async () => cached),
      onClearPackages: vi.fn(async () => {
        throw new Error("access denied");
      }),
    });
    await goTo("Pakiety Typst");
    await settle();
    byName("button", copy.packagesClear).click();
    await settle();
    (
      document.querySelector('[role="alertdialog"] button') as HTMLButtonElement
    ).click();
    await settle();
    const alert = [...document.querySelectorAll('[role="alert"]')]
      .map((node) => node.textContent)
      .join(" ");
    expect(alert).toContain("access denied");
  });

  // covers: AC-32
  it("shows why the list could not be read", async () => {
    await openModal({
      onListPackages: vi.fn(async () => {
        throw new Error("no cache folder");
      }),
    });
    await goTo("Pakiety Typst");
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "no cache folder",
    );
  });
});

describe("Pliki i foldery", () => {
  // covers: AC-33
  it("shows the drafts folder in use and the settings file path", async () => {
    await openModal();
    await goTo("Pliki i foldery");
    await settle();
    const paths = [...document.querySelectorAll(".st-path")].map(
      (node) => node.textContent,
    );
    expect(paths).toEqual(["C:\\Data\\drafts", "C:\\Config\\settings.json"]);
  });

  // covers: AC-33
  it("reports how many drafts moved, and says nothing when the picker is cancelled", async () => {
    const change = vi.fn().mockResolvedValueOnce(3).mockResolvedValueOnce(null);
    await openModal({ onChangeDraftsDir: change });
    await goTo("Pliki i foldery");
    const button = () =>
      document.querySelector(".st-set .btn.secondary") as HTMLButtonElement;
    button().click();
    await settle();
    const done = document.querySelector('.st-sec [role="status"]');
    expect(done?.textContent).toMatch(/3/);
    button().click();
    await settle();
    expect(document.querySelector('.st-sec [role="status"]')).toBeNull();
    expect(document.querySelector('.st-sec [role="alert"]')).toBeNull();
  });

  // covers: AC-34
  it("shows why a refused change did not happen", async () => {
    await openModal({
      onChangeDraftsDir: vi.fn(async () => {
        throw new Error("DraftNameTaken: notatka.typ");
      }),
    });
    await goTo("Pliki i foldery");
    (
      document.querySelector(".st-set .btn.secondary") as HTMLButtonElement
    ).click();
    await settle();
    const alert = document.querySelector('.st-sec [role="alert"]');
    expect(alert?.textContent?.trim()).not.toBe("");
    expect(alert?.textContent).toContain("notatka.typ");
    expect(document.querySelector('.st-sec [role="status"]')).toBeNull();
  });

  // covers: AC-33
  it("says why a folder that holds notes or is too wide was refused", async () => {
    const cases: [string, string][] = [
      [
        "drafts-dir-has-notes: wyklad.typ",
        copy.filesDraftsHasNotes("wyklad.typ"),
      ],
      ["drafts-dir-too-wide: C:\\", copy.filesDraftsTooWide],
      [
        "drafts-link-refused: C:/d/untitled.assets/x",
        copy.filesDraftsLink("C:/d/untitled.assets/x"),
      ],
    ];
    for (const [error, shown] of cases) {
      await openModal({
        onChangeDraftsDir: vi.fn(async () => {
          throw new Error(error);
        }),
      });
      await goTo("Pliki i foldery");
      (
        document.querySelector(".st-set .btn.secondary") as HTMLButtonElement
      ).click();
      await settle();
      const alert = document.querySelector('.st-sec [role="alert"]');
      expect(alert?.textContent?.trim(), error).toBe(shown);
      mounted?.unmount();
      mounted = null;
      document.body.innerHTML = "";
    }
  });

  // covers: AC-36
  it("shows the raw settings text read only, and rereads it on each opening", async () => {
    const read = vi.fn(async () => ({
      path: "C:\\Config\\settings.json",
      text: '{ "locale": "pl", "ai_enabled": true }',
      exists: true,
    }));
    await openModal({ onReadSettingsFile: read });
    await goTo("Pliki i foldery");
    await settle();
    expect(read).toHaveBeenCalledTimes(1);
    const toggle = byName<HTMLButtonElement>("button", copy.filesShow);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    toggle.click();
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
    const pre = document.querySelector("#st-settings-file pre");
    expect(pre?.textContent).toBe('{ "locale": "pl", "ai_enabled": true }');
    expect(pre?.tagName).toBe("PRE");
    expect(document.querySelector("#st-settings-file textarea")).toBeNull();
    expect(byName("button", copy.filesHide).getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  // covers: AC-35
  it("keeps each path and its button in one row, so a long path wraps in its own box", async () => {
    await openModal();
    await goTo("Pliki i foldery");
    await settle();
    const rows = document.querySelectorAll(".st-pathrow");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.querySelector("button")).not.toBeNull();
      expect(row.querySelector("code.st-path, .st-note")).not.toBeNull();
    }
  });

  // covers: AC-36
  it("says the file does not exist yet instead of an empty box", async () => {
    await openModal({
      onReadSettingsFile: vi.fn(async () => ({
        path: "C:\\Config\\settings.json",
        text: "",
        exists: false,
      })),
    });
    await goTo("Pliki i foldery");
    await settle();
    byName("button", copy.filesShow).click();
    await settle();
    expect(document.querySelector("#st-settings-file pre")).toBeNull();
    expect(
      document.querySelectorAll("#st-settings-file .st-note").length,
    ).toBeGreaterThan(1);
  });

  // covers: AC-36
  it("shows why the file could not be read", async () => {
    await openModal({
      onReadSettingsFile: vi.fn(async () => {
        throw new Error("locked");
      }),
    });
    await goTo("Pliki i foldery");
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "locked",
    );
  });
});

describe("O programie", () => {
  // covers: AC-38
  it("shows the app version Tauri gave and the Typst version Rust gave", async () => {
    await openModal();
    await goTo("O programie");
    await settle();
    const text = document.querySelector(".st-main")?.textContent ?? "";
    expect(text).toContain("0.7.2");
    expect(text).toContain("0.15.1");
  });

  // covers: AC-38
  it("falls back to the plain app name when the version cannot be read", async () => {
    await openModal({
      onAppVersion: vi.fn(async () => {
        throw new Error("no tauri");
      }),
    });
    await goTo("O programie");
    await settle();
    const first = document.querySelector(".st-main .r b")?.textContent?.trim();
    expect(first).toBe("WYSITyp");
  });

  // covers: AC-38
  it("shows the current shortcut sheet key on its button and calls back on a click", async () => {
    const { props } = await openModal({ shortcutKeys: ["Ctrl", "Shift", "/"] });
    await goTo("O programie");
    const button = document.querySelector(
      ".st-main .btn.secondary",
    ) as HTMLButtonElement;
    expect(
      [...button.querySelectorAll("kbd")].map((k) => k.textContent),
    ).toEqual(["Ctrl", "Shift", "/"]);
    button.click();
    expect(props.onShowShortcuts).toHaveBeenCalledTimes(1);
  });
});

describe("a refused write", () => {
  // covers: AC-8
  it("shows the error in every section that has a form, as an alert", async () => {
    await openModal({ error: "Nie zapisano: Zły skrót." });
    for (const name of NAV_PL) {
      await goTo(name);
      const alerts = [...document.querySelectorAll(".st-main [role='alert']")];
      expect(alerts.length, name).toBeGreaterThanOrEqual(1);
      expect(alerts[0]?.textContent, name).toContain("Zły skrót");
    }
  });

  // covers: AC-8
  it("shows no alert while there is no error", async () => {
    await openModal();
    for (const name of NAV_PL) {
      await goTo(name);
      await settle();
      expect(
        document.querySelector(".st-main [role='alert']"),
        name,
      ).toBeNull();
    }
  });

  // covers: AC-8
  it("keeps a switch on the saved value until Rust returns a new one", async () => {
    const { props } = await openModal();
    await goTo("Edytor źródła");
    const sw = byName('[role="switch"]', copy.ligaturesLabel);
    sw.click();
    await settle();
    // Nothing was saved, so the view still says off.
    expect(sw.getAttribute("aria-checked")).toBe("false");
    props.error = "Nie zapisano";
    await settle();
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  // covers: spec 0015 AC-12
  it("shows the spellcheck switch under Edytor źródła › Pisanie and saves toggles", async () => {
    const { props } = await openModal();
    await goTo("Edytor źródła");
    const sw = byName('[role="switch"]', copy.spellcheck);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    sw.click();
    await settle();
    expect(props.onSetting).toHaveBeenCalledWith({
      key: "spellcheck",
      value: false,
    });
    props.view.prefs = { ...props.view.prefs, spellcheck: false };
    await settle();
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  // covers: spec 0015 AC-13
  it("mounts Personal dictionary under Edytor źródła and wires list, add, and remove callbacks", async () => {
    const onListDictionary = vi.fn(async () => ["WYSITyp"]);
    const onAddDictionaryWord = vi.fn(async (word: string) => [
      "WYSITyp",
      word,
    ]);
    const onRemoveDictionaryWord = vi.fn(async () => ["Typst"]);
    await openModal({
      onListDictionary,
      onAddDictionaryWord,
      onRemoveDictionaryWord,
    });
    await goTo("Edytor źródła");
    await settle();

    expect(onListDictionary).toHaveBeenCalled();
    expect(document.querySelector(".st-main [role='alert']")).toBeNull();
    expect(document.querySelector(".st-dict-word")?.textContent?.trim()).toBe(
      "WYSITyp",
    );

    const input = byName<HTMLInputElement>("input", copy.dictPlaceholder);
    input.value = "Typst";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    byName("button", copy.dictAdd).click();
    await settle();
    expect(onAddDictionaryWord).toHaveBeenCalledWith("Typst");

    byName("button", copy.dictRemove("WYSITyp")).click();
    await settle();
    expect(onRemoveDictionaryWord).toHaveBeenCalledWith("WYSITyp");
  });
});

describe("the live preview", () => {
  // covers: AC-5
  it("sits beside the section with a name and shows the page colour", async () => {
    const { props } = await openModal();
    const aside = document.querySelector("aside.st-pv");
    expect(aside).not.toBeNull();
    expect(accessibleName(aside as Element)).not.toBe("");
    expect(document.querySelector(".desk")?.getAttribute("data-page")).toBe(
      "beige",
    );
    props.view.shownPage = "oled";
    await settle();
    expect(document.querySelector(".desk")?.getAttribute("data-page")).toBe(
      "oled",
    );
  });

  // covers: AC-5
  it("follows size, line height, alignment, fonts, ligatures, and line numbers as they change", async () => {
    const { props } = await openModal();
    const paper = () => document.querySelector<HTMLElement>(".mini-paper");
    const source = () => document.querySelector<HTMLElement>(".src-prev");
    expect(paper()?.style.textAlign).toBe("left");
    expect(source()?.style.fontSize).toBe("13px");
    expect(source()?.querySelectorAll(".ln").length).toBeGreaterThan(0);

    props.look = {
      ...LOOK,
      align: "justify",
      lineHeight: 1.9,
      renderSize: 20,
      sourceSize: 18,
      ligatures: true,
      lineNumbers: false,
      renderFont: "Georgia",
      sourceFont: "Fira Code",
    };
    await settle();
    expect(paper()?.style.textAlign).toBe("justify");
    expect(paper()?.style.lineHeight).toBe("1.9");
    expect(parseFloat(paper()?.style.fontSize ?? "")).toBeCloseTo(20 * 0.78, 3);
    expect(paper()?.style.fontFamily).toContain("Georgia");
    expect(source()?.style.fontSize).toBe("18px");
    expect(source()?.style.fontFamily).toContain("Fira Code");
    expect(source()?.style.fontVariantLigatures).toBe("normal");
    expect(source()?.querySelectorAll(".ln")).toHaveLength(0);
  });

  // covers: AC-5
  it("is only a picture for a screen reader and runs no compile", async () => {
    await openModal();
    expect(document.querySelector(".mini")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    expect(
      document.querySelector(".src-prev")?.getAttribute("aria-hidden"),
    ).toBe("true");
  });

  // covers: spec 0020 AC-2
  it("shows illustrated fixed/float interface style cards and reveals autohide switches in float mode", async () => {
    const { props } = await openModal();
    await goTo("Wygląd");
    const radios = [
      ...document.querySelectorAll<HTMLButtonElement>(".uis button.ui-opt"),
    ];
    expect(radios).toHaveLength(2);
    expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
    expect(radios[1]!.getAttribute("aria-checked")).toBe("false");
    expect(radios[0]!.querySelector(".ui-pv.fixed")).not.toBeNull();
    expect(radios[1]!.querySelector(".ui-pv.float")).not.toBeNull();

    // Autohide switches stay hidden while uiStyle is "fixed".
    expect(document.querySelector("#st-top-auto-hint")).toBeNull();

    // Selecting "float" persists ui_style: "float" via onSetting.
    radios[1]!.click();
    await settle();
    expect(props.onSetting).toHaveBeenCalledWith({
      key: "ui_style",
      value: "float",
    });

    // Once uiStyle updates to "float", all four autohide switches appear and toggle cleanly.
    props.view.uiStyle = "float";
    await settle();
    expect(document.querySelector("#st-top-auto-hint")).not.toBeNull();
    expect(document.querySelector("#st-sb-auto-hint")).not.toBeNull();
    expect(document.querySelector("#st-status-auto-hint")).not.toBeNull();
    expect(document.querySelector("#st-vtb-auto-hint")).not.toBeNull();

    const switches = [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[aria-labelledby="st-ui-style"] button[role="switch"]',
      ),
    ];
    expect(switches).toHaveLength(4);
    expect(switches.map((s) => s.getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
      "false",
      "true",
    ]);

    switches[0]!.click();
    switches[1]!.click();
    switches[2]!.click();
    switches[3]!.click();
    await settle();
    expect(props.onSetting).toHaveBeenCalledWith({
      key: "top_autohide",
      value: true,
    });
    expect(props.onSetting).toHaveBeenCalledWith({
      key: "sb_autohide",
      value: true,
    });
    expect(props.onSetting).toHaveBeenCalledWith({
      key: "status_autohide",
      value: true,
    });
    expect(props.onSetting).toHaveBeenCalledWith({
      key: "vtb_autohide",
      value: false,
    });
  });
});
