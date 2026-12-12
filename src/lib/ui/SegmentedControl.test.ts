// @vitest-environment jsdom
// Spec 0004: the segmented control (the view switch and the settings choices)
// and the shared Toolbar that holds one. One tab stop, arrows move and
// select, and nothing changes while the caller marks the control busy.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import SegmentedControl from "./SegmentedControl.svelte";
import Toolbar from "./Toolbar.svelte";
import {
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "./testSupport.svelte";
import type { SegmentOptions, ToolbarItem } from "./types";

let mounted: Mounted | null = null;

beforeAll(() => installBrowserGaps());

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = "";
});

const views: SegmentOptions = [
  { value: "rendered", label: "Strona" },
  { value: "source", label: "Źródło" },
  { value: "split", label: "Podział" },
];

function radios(scope: ParentNode = document): HTMLButtonElement[] {
  return [...scope.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
}

function checked(scope: ParentNode = document): string[] {
  return radios(scope)
    .filter((radio) => radio.getAttribute("aria-checked") === "true")
    .map((radio) => radio.textContent?.trim() ?? "");
}

function mountSwitch(value = "rendered", busy = false) {
  const onchange = vi.fn();
  const props = reactive({
    label: "Widok",
    options: views,
    value,
    busy,
    onchange,
  });
  mounted = render(SegmentedControl, props);
  return { props, onchange };
}

describe("SegmentedControl", () => {
  // covers: AC-5 API table, a named radiogroup with one radio selected
  it("is a named radiogroup with exactly one checked radio and one tab stop", () => {
    mountSwitch("source");
    const group = document.querySelector('[role="radiogroup"]');
    expect(group?.getAttribute("aria-label")).toBe("Widok");
    expect(checked()).toEqual(["Źródło"]);
    const stops = radios().filter((radio) => radio.tabIndex === 0);
    expect(stops.map((radio) => radio.textContent?.trim())).toEqual(["Źródło"]);
    // covers: AC-6, every option label repeats itself in title
    expect(radios().map((radio) => radio.title)).toEqual([
      "Strona",
      "Źródło",
      "Podział",
    ]);
  });

  it("selects a clicked option, calls onchange once, and updates the bound value", async () => {
    const { props, onchange } = mountSwitch();
    radios()[2]!.click();
    await settle();
    expect(onchange).toHaveBeenCalledExactlyOnceWith("split");
    expect(props.value).toBe("split");
    expect(checked()).toEqual(["Podział"]);
  });

  it("does not call onchange for a click on the option already selected", () => {
    const { onchange } = mountSwitch();
    radios()[0]!.click();
    expect(onchange).not.toHaveBeenCalled();
  });

  // covers: keyboard, Left and Right move and select, Home and End go to the ends
  it("moves the selection with the arrows, wrapping, and jumps with Home and End", async () => {
    const { props, onchange } = mountSwitch();
    key(radios()[0]!, "ArrowRight");
    await settle();
    expect(props.value).toBe("source");
    key(radios()[1]!, "End");
    await settle();
    expect(props.value).toBe("split");
    key(radios()[2]!, "ArrowRight");
    await settle();
    expect(props.value).toBe("rendered");
    key(radios()[0]!, "ArrowLeft");
    await settle();
    expect(props.value).toBe("split");
    key(radios()[2]!, "Home");
    await settle();
    expect(props.value).toBe("rendered");
    expect(onchange.mock.calls.map(([value]) => value)).toEqual([
      "source",
      "split",
      "rendered",
      "split",
      "rendered",
    ]);
  });

  // covers: state transitions, busy blocks clicks and arrows
  it("ignores clicks and arrows while busy", async () => {
    const { props, onchange } = mountSwitch("rendered", true);
    expect(
      document.querySelector('[role="radiogroup"]')?.getAttribute("aria-busy"),
    ).toBe("true");
    radios()[1]!.click();
    key(radios()[0]!, "ArrowRight");
    key(radios()[0]!, "End");
    await settle();
    expect(onchange).not.toHaveBeenCalled();
    expect(props.value).toBe("rendered");
    expect(checked()).toEqual(["Strona"]);
  });

  it("keeps the old selection when onchange refuses the new value", async () => {
    const props = reactive({
      label: "Motyw",
      options: views,
      value: "rendered",
      onchange: (): false => false,
    });
    mounted = render(SegmentedControl, props);
    radios()[1]!.click();
    key(radios()[0]!, "ArrowRight");
    await settle();
    expect(props.value).toBe("rendered");
    expect(checked()).toEqual(["Strona"]);
  });

  it("names an icon only option from its label", () => {
    const props = reactive({
      label: "Motyw",
      options: [
        { value: "light", label: "Jasny", icon: "light", iconOnly: true },
        { value: "dark", label: "Ciemny", icon: "dark", iconOnly: true },
      ] as const,
      value: "dark",
    });
    mounted = render(SegmentedControl, props);
    expect(radios().map((radio) => radio.getAttribute("aria-label"))).toEqual([
      "Jasny",
      "Ciemny",
    ]);
    expect(radios()[0]?.textContent?.trim()).toBe("");
  });

  // A keyboard user presses Right: the selection moves, so focus has to move
  // with it, or the focus ring and a screen reader stay on an option that is
  // no longer checked and is no longer in the tab order (tabindex -1).
  it("moves focus onto the newly selected option", async () => {
    mountSwitch();
    radios()[0]!.focus();
    key(radios()[0]!, "ArrowRight");
    await settle();
    expect(document.activeElement).toBe(radios()[1]);
  });

  it("keeps focus on the checked option when the change is refused", async () => {
    const { onchange } = mountSwitch();
    onchange.mockReturnValue(false);
    radios()[0]!.focus();
    key(radios()[0]!, "ArrowRight");
    await settle();
    expect(document.activeElement).toBe(radios()[0]);
    expect(radios()[0]?.getAttribute("aria-checked")).toBe("true");
  });
});

describe("Toolbar", () => {
  const items: ToolbarItem[] = [
    { id: "bold", label: "Pogrubienie", icon: "bold" },
    { id: "italic", label: "Kursywa", icon: "italic", disabled: true },
    { id: "heading", label: "Nagłówek", icon: "heading", pressed: true },
    { id: "quote", label: "Cytat", icon: "quote" },
  ];

  function mountToolbar() {
    const onAction = vi.fn();
    const onViewChange = vi.fn();
    mounted = render(Toolbar, {
      label: "Formatowanie",
      items,
      onAction,
      viewOptions: views,
      viewValue: "rendered",
      onViewChange,
    });
    const row = [
      ...document.querySelectorAll<HTMLButtonElement>(".toolbar-items button"),
    ];
    return { onAction, onViewChange, row };
  }

  // covers: keyboard, one tab stop for the row, arrows skip disabled items
  it("keeps one tab stop in the item row and moves it with the arrows, skipping disabled items", async () => {
    const { row, onAction } = mountToolbar();
    expect(
      document.querySelector('[role="toolbar"]')?.getAttribute("aria-label"),
    ).toBe("Formatowanie");
    expect(row.map((button) => button.tabIndex)).toEqual([0, -1, -1, -1]);
    expect(row[2]?.getAttribute("aria-pressed")).toBe("true");

    row[0]!.focus();
    key(row[0]!, "ArrowRight");
    await settle();
    expect(document.activeElement).toBe(row[2]);
    key(row[2]!, "End");
    await settle();
    expect(document.activeElement).toBe(row[3]);
    key(row[3]!, "ArrowRight");
    await settle();
    expect(document.activeElement).toBe(row[0]);
    key(row[0]!, "ArrowLeft");
    await settle();
    expect(document.activeElement).toBe(row[3]);
    key(row[3]!, "Home");
    await settle();
    expect(document.activeElement).toBe(row[0]);

    row[3]!.click();
    expect(onAction).toHaveBeenCalledExactlyOnceWith("quote");
  });

  // covers: keyboard, the view switch handles its own arrows
  it("lets the view switch take its own arrows without moving the item row", async () => {
    const { row, onViewChange } = mountToolbar();
    row[0]!.focus();
    const viewRadios = radios(document.querySelector('[role="toolbar"]')!);
    key(viewRadios[0]!, "ArrowRight");
    await settle();
    expect(onViewChange).toHaveBeenCalledExactlyOnceWith("source");
    expect(row.map((button) => button.tabIndex)).toEqual([0, -1, -1, -1]);
  });
});
