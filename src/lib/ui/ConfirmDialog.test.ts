// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import ConfirmDialog from "./ConfirmDialog.svelte";
import {
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "./testSupport.svelte";

let mounted: Mounted | null = null;

beforeAll(() => installBrowserGaps());
afterEach(() => {
  mounted?.unmount();
  mounted = null;
});

function open(danger: boolean) {
  const props = reactive({
    open: true,
    title: "Delete “a.typ”?",
    text: "You cannot undo this.",
    okLabel: "Delete",
    cancelLabel: "Cancel",
    danger,
    onconfirm: vi.fn(),
    oncancel: vi.fn(),
  });
  mounted = render(ConfirmDialog, props);
  return props;
}

describe("ConfirmDialog", () => {
  it("is an alert dialog with no close button, and Esc cancels it", async () => {
    const props = open(true);
    await settle();
    const dialog = document.querySelector("dialog.dlg");
    expect(dialog?.getAttribute("role")).toBe("alertdialog");
    expect(dialog?.hasAttribute("open")).toBe(true);
    expect(dialog?.querySelector(".ibtn")).toBeNull();
    expect(dialog?.querySelector(".dlg-ic.danger")).not.toBeNull();
    expect(dialog?.querySelector("button.btn.danger")).not.toBeNull();
    key(window, "Escape");
    expect(props.oncancel).toHaveBeenCalledTimes(1);
    expect(props.onconfirm).not.toHaveBeenCalled();
  });

  it("confirms with OK and cancels with Anuluj", async () => {
    const props = open(false);
    await settle();
    const buttons = [
      ...document.querySelectorAll<HTMLButtonElement>(".dlg-foot button"),
    ];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      "Cancel",
      "Delete",
    ]);
    buttons[1].click();
    expect(props.onconfirm).toHaveBeenCalledTimes(1);
    buttons[0].click();
    expect(props.oncancel).toHaveBeenCalledTimes(1);
  });
});
