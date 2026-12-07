// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { m } from "../../paraglide/messages.js";
import { closeTopLayer, openLayerCount } from "../layers";
import { applyLocale, initLocale } from "../locale";
import type { Session } from "../state/session.svelte";
import { parseSimpleTable } from "../tables";
import {
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "../ui/testSupport.svelte";
import TableDialog from "./TableDialog.svelte";

let mounted: Mounted | null = null;

beforeAll(() => {
  installBrowserGaps();
  initLocale("pl");
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  while (closeTopLayer()) {
    // Clear layers.
  }
  vi.restoreAllMocks();
  applyLocale("pl");
});

function setup(over: Record<string, unknown> = {}) {
  mounted?.unmount();
  const session = reactive({
    locale: "pl",
    tableDialogOpen: false,
    insertTable: vi.fn((markup: string, caretOffset?: number) => {
      void markup;
      void caretOffset;
      session.tableDialogOpen = false;
    }),
    closeTableDialog: vi.fn(() => {
      session.tableDialogOpen = false;
    }),
    ...over,
  });
  mounted = render(TableDialog, { session: session as unknown as Session });
  return session;
}

async function open(over: Record<string, unknown> = {}) {
  const session = setup(over);
  session.tableDialogOpen = true;
  await settle();
  return session;
}

function dialog(): HTMLDialogElement {
  return document.querySelector<HTMLDialogElement>("dialog.dlg.tbl")!;
}

function cell(r: number, c: number): HTMLButtonElement {
  return dialog().querySelector<HTMLButtonElement>(
    `button.tc[data-r="${r}"][data-c="${c}"]`,
  )!;
}

function button(label: string): HTMLButtonElement {
  const found = [
    ...dialog().querySelectorAll<HTMLButtonElement>("button"),
  ].find(
    (el) =>
      el.textContent?.trim() === label ||
      el.getAttribute("aria-label") === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

function codebox(): HTMLElement {
  return dialog().querySelector<HTMLElement>("pre.codebox")!;
}

// covers: spec 0016 AC-10, AC-11, AC-12, AC-19, AC-20
describe("TableDialog", () => {
  it("renders an 8x10 grid with transient hover preview reverting on pointerleave until click locks dimensions", async () => {
    await open();
    expect(dialog().open).toBe(true);
    expect(dialog().querySelectorAll("button.tc")).toHaveLength(80);
    expect(dialog().querySelector(".tbl-size")?.textContent).toBe(
      m.tbl_size_readout({ rows: 4, cols: 3 }),
    );
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);

    // Pointer hover previews 6x5 transiently.
    cell(6, 5).dispatchEvent(new Event("pointerenter"));
    await settle();
    expect(dialog().querySelector(".tbl-size")?.textContent).toBe(
      m.tbl_size_readout({ rows: 6, cols: 5 }),
    );
    expect(
      dialog().querySelectorAll('button.tc[aria-selected="true"]'),
    ).toHaveLength(30);
    expect(codebox().textContent).toContain("columns: 5,");

    // Pointer leave reverts back to locked 4x3.
    dialog().querySelector(".tgrid")!.dispatchEvent(new Event("pointerleave"));
    await settle();
    expect(dialog().querySelector(".tbl-size")?.textContent).toBe(
      m.tbl_size_readout({ rows: 4, cols: 3 }),
    );
    expect(codebox().textContent).toContain("columns: 3,");

    // Clicking locks 5x4 even after pointerleave.
    cell(5, 4).click();
    dialog().querySelector(".tgrid")!.dispatchEvent(new Event("pointerleave"));
    await settle();
    expect(dialog().querySelector(".tbl-size")?.textContent).toBe(
      m.tbl_size_readout({ rows: 5, cols: 4 }),
    );
  });

  it("supports keyboard arrow navigation on the grid and Enter to insert", async () => {
    const session = await open();
    const start = cell(4, 3);
    start.focus();
    key(start, "ArrowRight");
    await settle();
    key(cell(4, 4), "ArrowDown");
    await settle();
    expect(dialog().querySelector(".tbl-size")?.textContent).toBe(
      m.tbl_size_readout({ rows: 5, cols: 4 }),
    );

    key(cell(5, 4), "Enter");
    await settle();
    expect(session.insertTable).toHaveBeenCalledTimes(1);
    const [markup, offset] = session.insertTable.mock.calls[0]!;
    expect(parseSimpleTable(markup)).not.toBeNull();
    expect(markup).toContain("columns: 4,");
    expect(offset).toBeGreaterThan(0);
  });

  it("syncs numeric inputs (1..40 x 1..12), caps preview at 6x6 with overflow note, and toggles options and borders", async () => {
    const session = await open();
    const rowsInput = dialog().querySelector<HTMLInputElement>(
      'input[type="number"][max="40"]',
    )!;
    const colsInput = dialog().querySelector<HTMLInputElement>(
      'input[type="number"][max="12"]',
    )!;

    rowsInput.value = "10";
    rowsInput.dispatchEvent(new Event("input", { bubbles: true }));
    colsInput.value = "8";
    colsInput.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();

    // Preview table is capped at 6x6 with an overflow note.
    expect(dialog().querySelectorAll(".tbl-prev tr")).toHaveLength(6);
    expect(
      dialog().querySelectorAll(
        ".tbl-prev tr:first-child th, .tbl-prev tr:first-child td",
      ),
    ).toHaveLength(6);
    expect(dialog().querySelector(".tbl-more")?.textContent).toBe(
      m.tbl_preview_more(),
    );
    expect(button(m.tbl_insert({ rows: 10, cols: 8 }))).toBeTruthy();

    // Out-of-range inputs clamp to 1..40 and 1..12.
    rowsInput.value = "99";
    rowsInput.dispatchEvent(new Event("input", { bubbles: true }));
    colsInput.value = "25";
    colsInput.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(rowsInput.value).toBe("40");
    expect(colsInput.value).toBe("12");

    // Reset to 3x2, enable headerCol, switch border to horizontal.
    rowsInput.value = "3";
    rowsInput.dispatchEvent(new Event("input", { bubbles: true }));
    colsInput.value = "2";
    colsInput.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(dialog().querySelector(".tbl-more")).toBeNull();

    const checkboxes = [
      ...dialog().querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ];
    expect(checkboxes[0]!.checked).toBe(true);
    expect(checkboxes[1]!.checked).toBe(false);
    checkboxes[1]!.checked = true;
    checkboxes[1]!.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();

    const horizBtn = [
      ...dialog().querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    ].find((el) => el.textContent?.trim() === m.tbl_border_horizontal())!;
    horizBtn.click();
    await settle();

    expect(codebox().textContent).toContain("stroke: (x: none),");
    expect(codebox().textContent).toContain("[*W. 1*]");
    expect(
      dialog().querySelector(".tbl-prev")?.classList.contains("b-horizontal"),
    ).toBe(true);

    button(m.tbl_insert({ rows: 3, cols: 2 })).click();
    await settle();
    expect(session.insertTable).toHaveBeenCalledTimes(1);
    const [markup] = session.insertTable.mock.calls[0]!;
    expect(markup).toContain("stroke: (x: none),");
    expect(markup).toContain("table.header([*Kol. 1*], [*Kol. 2*]),");
    expect(markup).toContain("[*W. 1*], [],");
  });

  it("updates copy live on locale change and closes cleanly on Escape", async () => {
    const session = await open();
    applyLocale("en");
    session.locale = "en";
    await settle();

    expect(dialog().querySelector(".dlg-title h2")?.textContent).toBe(
      "Insert table",
    );
    expect(codebox().textContent).toContain("[*Col. 1*]");
    expect(button("Insert table 4 × 3")).toBeTruthy();

    expect(openLayerCount()).toBe(1);
    const esc = key(dialog(), "Escape");
    await settle();
    expect(esc.defaultPrevented).toBe(true);
    expect(session.closeTableDialog).toHaveBeenCalledTimes(1);
  });

  it("clamps grid arrows at 1x1 and 8x10, clamps low numeric inputs, restores blank input on blur, supports none border / headerRow off / double-click insert, and closes on Cancel", async () => {
    const session = await open();

    // ArrowUp / ArrowLeft clamp at (1, 1); ArrowDown / ArrowRight clamp at (8, 10).
    cell(1, 1).click();
    await settle();
    key(cell(1, 1), "ArrowUp");
    key(cell(1, 1), "ArrowLeft");
    await settle();
    expect(dialog().querySelector(".tbl-size")?.textContent).toBe(
      m.tbl_size_readout({ rows: 1, cols: 1 }),
    );

    cell(8, 10).click();
    await settle();
    key(cell(8, 10), "ArrowDown");
    key(cell(8, 10), "ArrowRight");
    await settle();
    expect(dialog().querySelector(".tbl-size")?.textContent).toBe(
      m.tbl_size_readout({ rows: 8, cols: 10 }),
    );

    // Low numeric inputs clamp to 1, and blurring empty input restores the locked count.
    const rowsInput = dialog().querySelector<HTMLInputElement>(
      'input[type="number"][max="40"]',
    )!;
    const colsInput = dialog().querySelector<HTMLInputElement>(
      'input[type="number"][max="12"]',
    )!;
    rowsInput.value = "0";
    rowsInput.dispatchEvent(new Event("input", { bubbles: true }));
    colsInput.value = "-4";
    colsInput.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(rowsInput.value).toBe("1");
    expect(colsInput.value).toBe("1");

    rowsInput.value = "";
    rowsInput.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    rowsInput.dispatchEvent(new FocusEvent("blur"));
    await settle();
    expect(rowsInput.value).toBe("1");

    // Unchecking headerRow removes table.header; border "none" emits stroke: none.
    const [headerRowBox] = [
      ...dialog().querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ];
    headerRowBox!.checked = false;
    headerRowBox!.dispatchEvent(new Event("change", { bubbles: true }));
    const noneBtn = [
      ...dialog().querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    ].find((el) => el.textContent?.trim() === m.tbl_border_none())!;
    noneBtn.click();
    await settle();
    expect(codebox().textContent).not.toContain("table.header(");
    expect(codebox().textContent).toContain("stroke: none,");
    expect(
      dialog().querySelector(".tbl-prev")?.classList.contains("b-none"),
    ).toBe(true);
    expect(dialog().querySelectorAll(".tbl-prev th")).toHaveLength(0);

    // Cancel closes without inserting.
    button(m.cancel()).click();
    await settle();
    expect(session.closeTableDialog).toHaveBeenCalledTimes(1);
    expect(session.insertTable).not.toHaveBeenCalled();

    // Double-clicking a grid cell locks its size and inserts immediately.
    const dblSession = await open();
    cell(2, 3).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await settle();
    expect(dblSession.insertTable).toHaveBeenCalledTimes(1);
    expect(dblSession.insertTable.mock.calls[0]?.[0]).toContain("columns: 3,");
  });
});
