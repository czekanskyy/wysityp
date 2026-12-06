// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { actionCopy } from "../actionLabels";
import { paletteCommands } from "../actions";
import { initLocale } from "../locale";
import CommandPalette from "./CommandPalette.svelte";
import {
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "./testSupport.svelte";

type Props = Parameters<typeof CommandPalette>[1];

let mounted: Mounted | null = null;

beforeAll(() => {
  installBrowserGaps();
  Element.prototype.scrollIntoView ??= () => {};
  initLocale("pl");
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = "";
});

// covers: spec 0014 AC-14
describe("CommandPalette with trigger-suggest", () => {
  it("lists trigger-suggest with Ctrl+Space, filters it, and runs it without double-closing when onRun returns true", async () => {
    const copy = actionCopy();
    const commands = paletteCommands(copy.labels, copy.groups);
    const onOpenChange = vi.fn();
    const onRun = vi.fn((id: string) => id === "trigger-suggest");

    const props = reactive<Props>({
      commands,
      label: "Paleta poleceń",
      placeholder: "Szukaj poleceń…",
      emptyText: "Brak wyników",
      hints: [],
      open: true,
      onOpenChange,
      onRun,
    });
    mounted = render(CommandPalette, props);
    await settle();

    const input = document.querySelector<HTMLInputElement>(".palette-input")!;
    expect(input.getAttribute("role")).toBe("combobox");

    input.value = "podpowiedzi";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();

    const options = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ];
    expect(options).toHaveLength(1);
    expect(options[0]?.textContent).toContain("Pokaż podpowiedzi");
    const kbds = [...options[0]!.querySelectorAll("kbd")].map(
      (node) => node.textContent,
    );
    expect(kbds).toEqual(["Ctrl", "Space"]);

    // Enter runs `trigger-suggest`; because onRun returns true (Session closes palette before rAF),
    // CommandPalette does not redundantly invoke onOpenChange(false).
    const dialog = document.querySelector<HTMLDialogElement>("dialog.palette")!;
    key(dialog, "Enter");
    expect(onRun).toHaveBeenCalledWith("trigger-suggest");
    expect(onOpenChange).not.toHaveBeenCalled();

    // Filtering by another action whose onRun returns false still calls onOpenChange(false).
    input.value = "Ustawienia";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    key(dialog, "Enter");
    expect(onRun).toHaveBeenCalledWith("settings");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
