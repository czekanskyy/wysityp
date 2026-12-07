// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { m } from "../../paraglide/messages.js";
import { closeTopLayer, openLayerCount } from "../layers";
import type { LinkContext } from "../links";
import { applyLocale, initLocale } from "../locale";
import type { Session } from "../state/session.svelte";
import {
  accessibleName,
  installBrowserGaps,
  key,
  reactive,
  render,
  settle,
  type Mounted,
} from "../ui/testSupport.svelte";
import LinkDialog from "./LinkDialog.svelte";

let mounted: Mounted | null = null;

beforeAll(() => {
  installBrowserGaps();
  initLocale("pl");
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  while (closeTopLayer()) {
    // Clear any remaining layers.
  }
  applyLocale("pl");
});

function setup(over: Record<string, unknown> = {}) {
  mounted?.unmount();
  const session = reactive({
    locale: "pl",
    linkDialogOpen: false,
    linkContext: null as LinkContext | null,
    applyLink: vi.fn((url: string, text: string) => {
      void url;
      void text;
      session.linkDialogOpen = false;
      session.linkContext = null;
    }),
    closeLinkDialog: vi.fn(() => {
      session.linkDialogOpen = false;
      session.linkContext = null;
    }),
    ...over,
  });
  mounted = render(LinkDialog, { session: session as unknown as Session });
  return session;
}

async function open(ctx: LinkContext, over: Record<string, unknown> = {}) {
  const session = setup({ linkContext: ctx, ...over });
  session.linkDialogOpen = true;
  await settle();
  return session;
}

function dialog(): HTMLDialogElement {
  return document.querySelector<HTMLDialogElement>("dialog.dlg.ins-link")!;
}

function inputs(): [HTMLInputElement, HTMLInputElement] {
  const list = [
    ...dialog().querySelectorAll<HTMLInputElement>("input.dlg-input"),
  ];
  if (list.length !== 2)
    throw new Error(`expected 2 inputs, got ${list.length}`);
  return [list[0]!, list[1]!];
}

function codebox(): HTMLElement {
  return dialog().querySelector<HTMLElement>("pre.codebox")!;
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

async function typeInto(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}

// covers: spec 0016 AC-2, AC-3, AC-19, AC-20
describe("LinkDialog", () => {
  it("stays closed until opened and shows insert mode with autofocus and zero alerts", async () => {
    setup();
    await settle();
    expect(dialog().open).toBe(false);
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);

    await open({
      mode: "insert",
      replaceFrom: 0,
      replaceTo: 0,
      initialUrl: "",
      initialText: "",
    });
    expect(dialog().open).toBe(true);
    expect(dialog().querySelector(".dlg-title h2")?.textContent).toBe(
      m.link_title_insert(),
    );
    expect(dialog().querySelector(".dlg-title p")?.textContent).toBe(
      m.link_sub(),
    );
    expect(dialog().querySelector(".dlg-hint")?.textContent).toBe(
      m.link_hint(),
    );
    const [urlInput, textInput] = inputs();
    expect(document.activeElement).toBe(urlInput);
    expect(accessibleName(urlInput)).toBe(m.link_url_label());
    expect(accessibleName(textInput)).toBe(m.link_text_label());
    expect(codebox().textContent).toBe('#link("https://")');
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(button(m.link_insert())).toBeTruthy();
    expect(button(m.cancel())).toBeTruthy();
  });

  it("validates URLs with inline [role=alert] mounted only when invalid", async () => {
    const session = await open({
      mode: "insert",
      replaceFrom: 0,
      replaceTo: 0,
      initialUrl: "",
      initialText: "",
    });
    const [urlInput] = inputs();

    // Empty submission shows empty error.
    button(m.link_insert()).click();
    await settle();
    expect(session.applyLink).not.toHaveBeenCalled();
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      m.link_err_empty(),
    );
    expect(urlInput.getAttribute("aria-invalid")).toBe("true");

    // Disallowed scheme shows invalid error.
    await typeInto(urlInput, "javascript:alert(1)");
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      m.link_err_invalid(),
    );

    // Valid URL immediately unmounts [role="alert"].
    await typeInto(urlInput, "https://typst.app");
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(urlInput.hasAttribute("aria-invalid")).toBe(false);

    button(m.link_insert()).click();
    await settle();
    expect(session.applyLink).toHaveBeenCalledWith("https://typst.app", "");
  });

  it("updates live Typst code preview as text text nodes and submits on Enter", async () => {
    const session = await open({
      mode: "insert",
      replaceFrom: 0,
      replaceTo: 5,
      initialUrl: "",
      initialText: "<b>Typst</b>",
    });
    const [urlInput, textInput] = inputs();
    expect(textInput.value).toBe("<b>Typst</b>");
    expect(codebox().querySelector("b")).toBeNull();
    expect(codebox().textContent).toBe('#link("https://")[<b>Typst</b>]');

    await typeInto(urlInput, "https://typst.app/docs");
    expect(codebox().textContent).toBe(
      '#link("https://typst.app/docs")[<b>Typst</b>]',
    );

    const enter = key(textInput, "Enter");
    await settle();
    expect(enter.defaultPrevented).toBe(true);
    expect(session.applyLink).toHaveBeenCalledWith(
      "https://typst.app/docs",
      "<b>Typst</b>",
    );
  });

  it("opens in edit mode with Save button and prefilled URL and text", async () => {
    const session = await open({
      mode: "edit",
      replaceFrom: 7,
      replaceTo: 40,
      initialUrl: "https://typst.app",
      initialText: "Docs",
    });
    expect(dialog().querySelector(".dlg-title h2")?.textContent).toBe(
      m.link_title_edit(),
    );
    const [urlInput, textInput] = inputs();
    expect(urlInput.value).toBe("https://typst.app");
    expect(textInput.value).toBe("Docs");
    expect(codebox().textContent).toBe('#link("https://typst.app")[Docs]');
    button(m.link_save()).click();
    await settle();
    expect(session.applyLink).toHaveBeenCalledWith("https://typst.app", "Docs");
  });

  it("closes on Esc and switches copy live when locale changes", async () => {
    const session = await open({
      mode: "insert",
      replaceFrom: 0,
      replaceTo: 0,
      initialUrl: "",
      initialText: "",
    });
    expect(openLayerCount()).toBe(1);

    applyLocale("en");
    session.locale = "en";
    await settle();
    expect(dialog().querySelector(".dlg-title h2")?.textContent).toBe(
      "Insert link",
    );
    expect(button("Insert link")).toBeTruthy();

    const esc = key(inputs()[0], "Escape");
    await settle();
    expect(esc.defaultPrevented).toBe(true);
    expect(session.closeLinkDialog).toHaveBeenCalledTimes(1);
    expect(dialog().open).toBe(false);
    expect(openLayerCount()).toBe(0);
  });

  it("links validation alert via aria-describedby, ignores composing/Ctrl+Enter, resets errors on reopen, and closes on Cancel", async () => {
    const session = await open({
      mode: "insert",
      replaceFrom: 0,
      replaceTo: 0,
      initialUrl: "",
      initialText: "",
    });
    const [urlInput, textInput] = inputs();

    // Composing Enter and Ctrl+Enter do not submit.
    urlInput.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    textInput.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await settle();
    expect(session.applyLink).not.toHaveBeenCalled();
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);

    // Invalid submit mounts alert linked via aria-describedby.
    button(m.link_insert()).click();
    await settle();
    const alert = dialog().querySelector<HTMLElement>('[role="alert"]')!;
    expect(alert).not.toBeNull();
    expect(alert.id).not.toBe("");
    expect(urlInput.getAttribute("aria-describedby")).toBe(alert.id);

    // Cancel closes without applying.
    button(m.cancel()).click();
    await settle();
    expect(session.closeLinkDialog).toHaveBeenCalledTimes(1);
    expect(session.applyLink).not.toHaveBeenCalled();

    // Reopening starts clean with zero alerts and renders XSS URL/text as text nodes only.
    session.linkContext = {
      mode: "insert",
      replaceFrom: 0,
      replaceTo: 0,
      initialUrl: "https://example.com/<b>x</b>",
      initialText: "zażółć [1] <img src=x onerror=alert(1)>",
    };
    session.linkDialogOpen = true;
    await settle();
    expect(dialog().querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(codebox().querySelector("b, img, script")).toBeNull();
    expect(codebox().textContent).toBe(
      '#link("https://example.com/<b>x</b>")[zażółć \\[1\\] <img src=x onerror=alert(1)>]',
    );
  });
});
