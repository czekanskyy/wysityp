// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { initLocale } from "../locale";
import { settingsCopy } from "../settingsLabels";
import SettingsDictionary from "./SettingsDictionary.svelte";
import {
  accessibleName,
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "./testSupport.svelte";

type Props = Parameters<typeof SettingsDictionary>[1];

let mounted: Mounted | null = null;

beforeAll(() => {
  installBrowserGaps();
  initLocale("pl");
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = "";
});

async function show(over: Partial<Props> = {}) {
  const copy = settingsCopy();
  const props = reactive<Props>({
    copy,
    active: true,
    list: vi.fn(async () => []),
    add: vi.fn(async (word: string) => [word]),
    remove: vi.fn(async () => []),
    ...over,
  });
  mounted = render(SettingsDictionary, props);
  await settle();
  return { props, copy };
}

// covers: spec 0015 AC-13, AC-16
describe("SettingsDictionary", () => {
  it("loads on active, reloads on reopen, and renders zero alerts in the empty state", async () => {
    const list = vi
      .fn<() => Promise<string[]>>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(["O'Connor", "WYSITyp"]);
    const { props, copy } = await show({ list });

    expect(list).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain(copy.dictEmpty);
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(document.querySelector(".st-dict-list")).toBeNull();

    // Closing and reopening Settings reloads dictionary.txt.
    props.active = false;
    await settle();
    props.active = true;
    await settle();

    expect(list).toHaveBeenCalledTimes(2);
    const items = [...document.querySelectorAll(".st-dict-word")].map((el) =>
      el.textContent?.trim(),
    );
    expect(items).toEqual(["O'Connor", "WYSITyp"]);
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it("validates empty and invalid words inline, clears alert on input, and adds valid words on click or Enter", async () => {
    const add = vi
      .fn<(word: string) => Promise<string[]>>()
      .mockResolvedValueOnce(["O'Connor"])
      .mockResolvedValueOnce(["O'Connor", "zażółć"]);
    const { copy } = await show({ add });

    const input = document.querySelector<HTMLInputElement>(".st-dict-input")!;
    const addBtn = [...document.querySelectorAll("button")].find(
      (btn) => btn.textContent?.trim() === copy.dictAdd,
    )!;

    // Empty submission -> inline error without calling add.
    addBtn.click();
    await settle();
    expect(add).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      copy.dictBadWord,
    );

    // Editing clears the validation alert immediately.
    input.value = "two words";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(document.querySelector('[role="alert"]')).toBeNull();

    // Spaces/digits rejected client-side.
    key(input, "Enter");
    await settle();
    expect(add).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      copy.dictBadWord,
    );

    // Valid word with internal apostrophe added via button click.
    input.value = "  O'Connor  ";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    addBtn.click();
    await settle();
    expect(add).toHaveBeenCalledWith("O'Connor");
    expect(input.value).toBe("");
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(
      [...document.querySelectorAll(".st-dict-word")].map((el) =>
        el.textContent?.trim(),
      ),
    ).toEqual(["O'Connor"]);

    // Valid Polish word added via Enter key.
    input.value = "zażółć";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const enter = key(input, "Enter");
    expect(enter.defaultPrevented).toBe(true);
    await settle();
    expect(add).toHaveBeenLastCalledWith("zażółć");
    expect(
      [...document.querySelectorAll(".st-dict-word")].map((el) =>
        el.textContent?.trim(),
      ),
    ).toEqual(["O'Connor", "zażółć"]);
  });

  it("removes a word via its accessible Remove button and shows empty state when last word is removed", async () => {
    const remove = vi.fn(async () => []);
    const { copy } = await show({
      list: vi.fn(async () => ["WYSITyp"]),
      remove,
    });

    const removeBtn = [...document.querySelectorAll("button")].find(
      (btn) => accessibleName(btn) === copy.dictRemove("WYSITyp"),
    )!;
    expect(removeBtn).toBeDefined();
    removeBtn.click();
    await settle();

    expect(remove).toHaveBeenCalledWith("WYSITyp");
    expect(document.querySelector(".st-dict-list")).toBeNull();
    expect(document.body.textContent).toContain(copy.dictEmpty);
  });

  it("maps Rust bad-dictionary-word errors to localized copy and surfaces load/save I/O errors", async () => {
    const { copy } = await show({
      list: vi.fn(async () => {
        throw new Error("permission denied");
      }),
    });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      copy.dictLoadFailed,
    );
    mounted?.unmount();
    mounted = null;
    document.body.innerHTML = "";

    const add = vi
      .fn<(word: string) => Promise<string[]>>()
      .mockRejectedValueOnce(new Error("bad-dictionary-word: nope"))
      .mockRejectedValueOnce(new Error("disk full"));
    await show({ add });

    const input = document.querySelector<HTMLInputElement>(".st-dict-input")!;
    input.value = "validword";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    key(input, "Enter");
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      copy.dictBadWord,
    );

    key(input, "Enter");
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      copy.dictSaveFailed,
    );
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "disk full",
    );
  });

  it("skips loading while inactive, handles idempotent duplicates, surfaces remove errors, guards stale loads, and switches PL/EN copy", async () => {
    const list = vi.fn(async () => ["WYSITyp"]);
    const { props } = await show({ active: false, list });
    expect(list).not.toHaveBeenCalled();

    // Activating loads dictionary.txt.
    props.active = true;
    await settle();
    expect(list).toHaveBeenCalledTimes(1);

    // Idempotent duplicate submission clears input with zero alerts.
    const add = vi.fn(async () => ["WYSITyp"]);
    props.add = add;
    const input = document.querySelector<HTMLInputElement>(".st-dict-input")!;
    input.value = "wysityp";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    key(input, "Enter");
    await settle();
    expect(add).toHaveBeenCalledWith("wysityp");
    expect(input.value).toBe("");
    expect(document.querySelector('[role="alert"]')).toBeNull();

    // Failed remove surfaces dictSaveFailed alert and keeps word visible.
    props.remove = vi.fn(async () => {
      throw new Error("readonly");
    });
    const removeBtn = [...document.querySelectorAll("button")].find(
      (btn) => accessibleName(btn) === props.copy.dictRemove("WYSITyp"),
    )!;
    removeBtn.click();
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      props.copy.dictSaveFailed,
    );
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "readonly",
    );

    // Stale list() reply resolving after add() does not clobber the newer list.
    let resolveStaleList!: (words: string[]) => void;
    props.list = vi.fn(
      () =>
        new Promise<string[]>((resolve) => {
          resolveStaleList = resolve;
        }),
    );
    props.active = false;
    await settle();
    props.active = true;
    await settle();

    props.add = vi.fn(async () => ["Nowe", "WYSITyp"]);
    input.value = "Nowe";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    key(input, "Enter");
    await settle();
    resolveStaleList(["Stare"]);
    await settle();
    expect(
      [...document.querySelectorAll(".st-dict-word")].map((el) =>
        el.textContent?.trim(),
      ),
    ).toEqual(["Nowe", "WYSITyp"]);

    // Live locale switch PL -> EN updates heading, placeholder, and accessible Remove labels.
    initLocale("en");
    try {
      const enCopy = settingsCopy();
      props.copy = enCopy;
      await settle();
      expect(document.querySelector("#st-dict-heading")?.textContent).toBe(
        enCopy.dictHeading,
      );
      expect(input.placeholder).toBe(enCopy.dictPlaceholder);
      const enRemove = [...document.querySelectorAll("button")].find(
        (btn) => accessibleName(btn) === enCopy.dictRemove("WYSITyp"),
      );
      expect(enRemove).toBeDefined();
    } finally {
      initLocale("pl");
    }
  });
});
