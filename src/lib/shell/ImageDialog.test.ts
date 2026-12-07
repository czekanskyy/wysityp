// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { NoteImageBytes, NoteImageEntry } from "../../bindings";
import { m } from "../../paraglide/messages.js";
import { closeTopLayer, openLayerCount } from "../layers";
import { applyLocale, initLocale } from "../locale";
import type { Session } from "../state/session.svelte";
import {
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "../ui/testSupport.svelte";
import ImageDialog from "./ImageDialog.svelte";

let mounted: Mounted | null = null;
const createdUrls: string[] = [];
const revokedUrls: string[] = [];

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
  createdUrls.length = 0;
  revokedUrls.length = 0;
  vi.restoreAllMocks();
  applyLocale("pl");
});

const SAMPLE_ENTRIES: NoteImageEntry[] = [
  {
    relative_path: "lec1.assets/plot.png",
    file_name: "plot.png",
    byte_len: 184 * 1024,
    in_note_assets: true,
  },
  {
    relative_path: "/img/shared.webp",
    file_name: "shared.webp",
    byte_len: 2202010,
    in_note_assets: false,
  },
];

function stubBlobUrls() {
  let seq = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    const url = `blob:img-${++seq}`;
    createdUrls.push(url);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
    revokedUrls.push(url);
  });
}

function setup(over: Record<string, unknown> = {}) {
  mounted?.unmount();
  const session = reactive({
    locale: "pl",
    imageDialogOpen: false,
    canAttachImage: true,
    listNoteImages: vi.fn(async () => SAMPLE_ENTRIES),
    pickNoteImage: vi.fn(async (): Promise<NoteImageEntry | null> => null),
    readNoteImage: vi.fn(async (): Promise<NoteImageBytes> => ({
      bytes: [137, 80, 78, 71],
      mime: "image/png",
    })),
    insertImage: vi.fn((markup: string) => {
      void markup;
      session.imageDialogOpen = false;
    }),
    closeImageDialog: vi.fn(() => {
      session.imageDialogOpen = false;
    }),
    ...over,
  });
  mounted = render(ImageDialog, { session: session as unknown as Session });
  return session;
}

async function open(over: Record<string, unknown> = {}) {
  const session = setup(over);
  session.imageDialogOpen = true;
  await settle();
  await Promise.resolve();
  await settle();
  return session;
}

function dialog(): HTMLDialogElement {
  return document.querySelector<HTMLDialogElement>("dialog.dlg.ins-img")!;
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

// covers: spec 0016 AC-5, AC-8, AC-19, AC-20
describe("ImageDialog", () => {
  it("shows image_needs_note and disables picker/insert on template tabs", async () => {
    const session = await open({ canAttachImage: false });
    expect(dialog().open).toBe(true);
    expect(session.listNoteImages).not.toHaveBeenCalled();
    expect(dialog().querySelector(".img-needs-note")?.textContent).toBe(
      m.image_needs_note(),
    );
    expect(button(m.img_insert()).disabled).toBe(true);
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);
  });

  it("lists note images, loads lazy preview thumbnails, and revokes blob URLs on change and close", async () => {
    stubBlobUrls();
    const session = await open();
    const rows = [
      ...dialog().querySelectorAll<HTMLButtonElement>("button.img-row"),
    ];
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("lec1.assets/plot.png");
    expect(rows[0]?.textContent).toContain(m.img_badge_assets());
    expect(rows[0]?.textContent).toContain("184 KB");
    expect(rows[1]?.textContent).toContain("/img/shared.webp");
    expect(rows[1]?.textContent).toContain("2.1 MB");
    expect(createdUrls).toEqual(["blob:img-1"]);
    expect(dialog().querySelector<HTMLImageElement>(".img-prev img")?.src).toBe(
      "blob:img-1",
    );
    expect(codebox().textContent).toBe(
      '#image("lec1.assets/plot.png", width: 70%)',
    );
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);

    // Selecting the second row revokes the first blob URL.
    rows[1]!.click();
    await settle();
    await Promise.resolve();
    await settle();
    expect(revokedUrls).toContain("blob:img-1");
    expect(createdUrls).toEqual(["blob:img-1", "blob:img-2"]);
    expect(codebox().textContent).toBe(
      '#image("/img/shared.webp", width: 70%)',
    );

    // Closing the dialog revokes the active preview blob URL.
    session.closeImageDialog();
    await settle();
    expect(revokedUrls).toContain("blob:img-2");
  });

  it("wires disk picker, validates custom width, updates caption preview, and inserts markup", async () => {
    stubBlobUrls();
    const picked: NoteImageEntry = {
      relative_path: "lec1.assets/picked.jpg",
      file_name: "picked.jpg",
      byte_len: 500,
      in_note_assets: true,
    };
    const session = await open({
      pickNoteImage: vi.fn(async () => picked),
    });

    button(m.img_pick_disk()).click();
    await settle();
    await Promise.resolve();
    await settle();
    expect(session.pickNoteImage).toHaveBeenCalledTimes(1);
    expect(codebox().textContent).toBe(
      '#image("lec1.assets/picked.jpg", width: 70%)',
    );

    // Switch width to custom and test invalid -> valid transition.
    const select = dialog().querySelector<HTMLSelectElement>("select")!;
    select.value = "__custom__";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();

    const customInput = dialog().querySelector<HTMLInputElement>(
      `input[placeholder="${m.img_width_custom_placeholder()}"]`,
    )!;
    customInput.value = "-5cm";
    customInput.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      m.img_err_width(),
    );
    button(m.img_insert()).click();
    await settle();
    expect(session.insertImage).not.toHaveBeenCalled();

    customInput.value = "12cm";
    customInput.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);

    // Add caption -> switches to #figure(...) rendered as text node.
    const capInput = dialog().querySelector<HTMLInputElement>(
      `input[placeholder="${m.img_caption_placeholder()}"]`,
    )!;
    capInput.value = "<b>Wykres</b>";
    capInput.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(codebox().querySelector("b")).toBeNull();
    expect(codebox().textContent).toBe(
      '#figure(image("lec1.assets/picked.jpg", width: 12cm), caption: [<b>Wykres</b>])',
    );

    button(m.img_insert()).click();
    await settle();
    expect(session.insertImage).toHaveBeenCalledWith(
      '#figure(image("lec1.assets/picked.jpg", width: 12cm), caption: [<b>Wykres</b>])',
    );
  });

  it("renders listNoteImages and pickNoteImage failures in inline [role=alert] and updates copy on locale change", async () => {
    const session = await open({
      listNoteImages: vi.fn(async () => {
        throw new Error("image-refused: disk failure");
      }),
      pickNoteImage: vi.fn(async () => {
        throw new Error("image-refused: file is larger than 20 MB");
      }),
    });
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      m.image_refused(),
    );

    button(m.img_pick_disk()).click();
    await settle();
    await Promise.resolve();
    await settle();
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(1);

    applyLocale("en");
    session.locale = "en";
    await settle();
    expect(dialog().querySelector(".dlg-title h2")?.textContent).toBe(
      "Insert image",
    );
    expect(button("Choose from disk…")).toBeTruthy();

    expect(openLayerCount()).toBe(1);
    const esc = key(dialog(), "Escape");
    await settle();
    expect(esc.defaultPrevented).toBe(true);
    expect(session.closeImageDialog).toHaveBeenCalledTimes(1);
  });

  it("handles empty list selection error, cancelled disk pick, double-click insert, aria-describedby on invalid width, and blob URL revocation on unmount and stale async resolve", async () => {
    stubBlobUrls();

    // 1. Empty list shows empty copy, zero alerts initially, and inline select error on submit.
    const emptySession = await open({
      listNoteImages: vi.fn(async () => []),
      pickNoteImage: vi.fn(async () => null),
    });
    expect(dialog().querySelector(".img-empty")?.textContent).toBe(
      m.img_empty(),
    );
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);

    // Cancelled disk pick leaves no error and does not insert.
    button(m.img_pick_disk()).click();
    await settle();
    await Promise.resolve();
    await settle();
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);

    // Clicking insert with no selected image shows inline select error.
    button(m.img_insert()).click();
    await settle();
    expect(emptySession.insertImage).not.toHaveBeenCalled();
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      m.img_err_select(),
    );

    // 2. Unmounting while thumbnail is active revokes the blob URL.
    await open();
    expect(createdUrls.length).toBeGreaterThanOrEqual(1);
    const activeUrl = createdUrls.at(-1)!;
    mounted?.unmount();
    mounted = null;
    expect(revokedUrls).toContain(activeUrl);

    // 3. Stale readNoteImage resolving after dialog closes revokes its blob URL immediately.
    let resolvePreview!: (value: NoteImageBytes) => void;
    const delayedSession = await open({
      readNoteImage: vi.fn(
        () =>
          new Promise<NoteImageBytes>((resolve) => {
            resolvePreview = resolve;
          }),
      ),
    });
    delayedSession.closeImageDialog();
    await settle();
    const beforeCount = createdUrls.length;
    resolvePreview({ bytes: [1, 2, 3], mime: "image/png" });
    await Promise.resolve();
    await settle();
    expect(createdUrls.length).toBe(beforeCount);

    // 4. Custom width alert links via aria-describedby, and double-clicking a row inserts directly.
    const dblSession = await open();
    const select = dialog().querySelector<HTMLSelectElement>("select")!;
    select.value = "__custom__";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    const customInput = dialog().querySelector<HTMLInputElement>(
      `input[placeholder="${m.img_width_custom_placeholder()}"]`,
    )!;
    customInput.value = "0%";
    customInput.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    const widthAlert = dialog().querySelector<HTMLElement>('[role="alert"]')!;
    expect(widthAlert.id).not.toBe("");
    expect(customInput.getAttribute("aria-invalid")).toBe("true");
    expect(customInput.getAttribute("aria-describedby")).toBe(widthAlert.id);

    select.value = "50%";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);

    const rows = [
      ...dialog().querySelectorAll<HTMLButtonElement>("button.img-row"),
    ];
    rows[1]!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await settle();
    expect(dblSession.insertImage).toHaveBeenCalledWith(
      '#image("/img/shared.webp", width: 50%)',
    );
  });

  it("drops stale pickNoteImage replies across close/reopen and merges out-of-order listNoteImages with picked entry", async () => {
    stubBlobUrls();

    let resolveList!: (entries: NoteImageEntry[]) => void;
    let resolvePick!: (entry: NoteImageEntry | null) => void;
    const pickedEntry: NoteImageEntry = {
      relative_path: "lec1.assets/fresh.png",
      file_name: "fresh.png",
      byte_len: 4096,
      in_note_assets: true,
    };

    await open({
      listNoteImages: vi.fn(
        () =>
          new Promise<NoteImageEntry[]>((resolve) => {
            resolveList = resolve;
          }),
      ),
      pickNoteImage: vi.fn(
        () =>
          new Promise<NoteImageEntry | null>((resolve) => {
            resolvePick = resolve;
          }),
      ),
    });

    // 1. Trigger pickFromDisk while initial listNoteImages is still pending.
    button(m.img_pick_disk()).click();
    await settle();
    resolvePick(pickedEntry);
    await Promise.resolve();
    await settle();

    // Resolving initial listNoteImages afterward merges both entries and preserves the picked selection.
    resolveList(SAMPLE_ENTRIES);
    await Promise.resolve();
    await settle();

    const mergedPaths = [
      ...dialog().querySelectorAll<HTMLElement>("button.img-row .img-path"),
    ].map((el) => el.textContent);
    expect(mergedPaths).toEqual([
      "lec1.assets/fresh.png",
      "lec1.assets/plot.png",
      "/img/shared.webp",
    ]);
    const selectedRow = dialog().querySelector<HTMLButtonElement>(
      'button.img-row[aria-selected="true"] .img-path',
    );
    expect(selectedRow?.textContent).toBe("lec1.assets/fresh.png");

    // 2. A stale pickNoteImage resolving after close & reopen must not overwrite the new session state.
    let resolveStalePick!: (entry: NoteImageEntry | null) => void;
    const reopenSession = await open({
      pickNoteImage: vi.fn(
        () =>
          new Promise<NoteImageEntry | null>((resolve) => {
            resolveStalePick = resolve;
          }),
      ),
    });
    button(m.img_pick_disk()).click();
    await settle();

    reopenSession.imageDialogOpen = false;
    await settle();
    reopenSession.imageDialogOpen = true;
    await settle();

    resolveStalePick({
      relative_path: "lec1.assets/stale.png",
      file_name: "stale.png",
      byte_len: 1024,
      in_note_assets: true,
    });
    await Promise.resolve();
    await settle();

    const pathsAfterReopen = [
      ...dialog().querySelectorAll<HTMLElement>("button.img-row .img-path"),
    ].map((el) => el.textContent);
    expect(pathsAfterReopen).not.toContain("lec1.assets/stale.png");
    const activeAfterReopen = dialog().querySelector<HTMLButtonElement>(
      'button.img-row[aria-selected="true"] .img-path',
    );
    expect(activeAfterReopen?.textContent).toBe("lec1.assets/plot.png");
    expect(button(m.img_insert()).disabled).toBe(false);
  });
});
