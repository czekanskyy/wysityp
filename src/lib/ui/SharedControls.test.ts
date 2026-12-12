// @vitest-environment jsdom
// Spec 0004: the small shared controls (Button, IconButton, Kbd, TextField,
// Tag, Card, NotePage, Cover). Visible words come in through props, and every
// single line label repeats itself in `title` so a cut label stays readable.
import { createRawSnippet } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import Button from "./Button.svelte";
import Card from "./Card.svelte";
import Cover from "./Cover.svelte";
import IconButton from "./IconButton.svelte";
import Kbd from "./Kbd.svelte";
import NotePage from "./NotePage.svelte";
import Tag from "./Tag.svelte";
import TextField from "./TextField.svelte";
import {
  accessibleName,
  installBrowserGaps,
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
  document.body.innerHTML = "";
});

const longPolish =
  "Zapisz wszystkie zmiany w bieżącej notatce z wykładu z analizy";

function buttons(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>("button")];
}

describe("Button", () => {
  // covers: AC-6, a long label is one line and its title is the full label
  it("shows the label as text and repeats it in the title", () => {
    mounted = render(Button, { variant: "primary", label: longPolish });
    const [button] = buttons();
    expect(button?.textContent?.trim()).toBe(longPolish);
    expect(button?.title).toBe(longPolish);
    expect(button?.querySelector(".one-line")?.textContent).toBe(longPolish);
    expect(button?.type).toBe("button");
  });

  it("runs onclick once per click", () => {
    const onclick = vi.fn();
    mounted = render(Button, {
      variant: "secondary",
      label: "Zapisz",
      onclick,
    });
    buttons()[0]!.click();
    expect(onclick).toHaveBeenCalledTimes(1);
  });

  // covers: AC-5 state transitions, a busy button is disabled and never fires
  it("is disabled and aria-busy while busy, and does not fire onclick", () => {
    const onclick = vi.fn();
    mounted = render(Button, {
      variant: "primary",
      label: "Zapisz",
      busy: true,
      onclick,
    });
    const [button] = buttons();
    expect(button?.disabled).toBe(true);
    expect(button?.getAttribute("aria-busy")).toBe("true");
    button!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(onclick).not.toHaveBeenCalled();
  });

  it("does not fire onclick while disabled and is not marked busy", () => {
    const onclick = vi.fn();
    mounted = render(Button, {
      variant: "danger",
      label: "Usuń",
      disabled: true,
      onclick,
    });
    const [button] = buttons();
    expect(button?.disabled).toBe(true);
    expect(button?.getAttribute("aria-disabled")).toBe("true");
    expect(button?.hasAttribute("aria-busy")).toBe(false);
    button!.click();
    expect(onclick).not.toHaveBeenCalled();
  });

  it("fires again after busy ends", async () => {
    const onclick = vi.fn();
    const props = reactive({
      variant: "primary" as const,
      label: "Zapisz",
      busy: true,
      onclick,
    });
    mounted = render(Button, props);
    props.busy = false;
    await settle();
    const [button] = buttons();
    expect(button?.disabled).toBe(false);
    expect(button?.hasAttribute("aria-busy")).toBe(false);
    button!.click();
    expect(onclick).toHaveBeenCalledTimes(1);
  });
});

describe("IconButton", () => {
  // covers: AC-5 API table, the name comes from label, keys go in title
  it("names itself from the label and lists the shortcut in title and aria-keyshortcuts", () => {
    mounted = render(IconButton, {
      label: "Pogrubienie",
      icon: "bold",
      shortcut: ["Ctrl", "B"],
    });
    const [button] = buttons();
    expect(accessibleName(button!)).toBe("Pogrubienie");
    expect(button?.title).toBe("Pogrubienie (Ctrl+B)");
    expect(button?.getAttribute("aria-keyshortcuts")).toBe("Ctrl+B");
    expect(button?.querySelector("svg")).not.toBeNull();
  });

  it("uses the bare label as title and leaves aria-keyshortcuts off without a shortcut", () => {
    mounted = render(IconButton, { label: "Więcej", icon: "more" });
    const [button] = buttons();
    expect(button?.title).toBe("Więcej");
    expect(button?.hasAttribute("aria-keyshortcuts")).toBe(false);
    expect(button?.hasAttribute("aria-pressed")).toBe(false);
  });

  it("reports aria-pressed only when pressed is given", () => {
    mounted = render(IconButton, {
      label: "Kursywa",
      icon: "italic",
      pressed: false,
    });
    expect(buttons()[0]?.getAttribute("aria-pressed")).toBe("false");
    mounted.unmount();
    mounted = render(IconButton, {
      label: "Kursywa",
      icon: "italic",
      pressed: true,
    });
    expect(buttons()[0]?.getAttribute("aria-pressed")).toBe("true");
  });

  it("leaves the tab order and does not fire while disabled", () => {
    const onclick = vi.fn();
    mounted = render(IconButton, {
      label: "Cofnij",
      icon: "undo",
      disabled: true,
      onclick,
    });
    const [button] = buttons();
    expect(button?.tabIndex).toBe(-1);
    button!.click();
    expect(onclick).not.toHaveBeenCalled();
  });
});

describe("Kbd", () => {
  it("draws one kbd per key, in order", () => {
    mounted = render(Kbd, { keys: ["Ctrl", "Shift", "P"] });
    const keys = [...document.querySelectorAll("kbd")].map(
      (node) => node.textContent,
    );
    expect(keys).toEqual(["Ctrl", "Shift", "P"]);
  });

  // covers: AC-5 API table, empty keys renders nothing
  it("renders nothing for an empty list", () => {
    mounted = render(Kbd, { keys: [] });
    expect(mounted.host.innerHTML.replace(/<!---->/g, "").trim()).toBe("");
  });
});

describe("TextField", () => {
  function input(): HTMLInputElement {
    return document.querySelector<HTMLInputElement>("input")!;
  }

  // covers: AC-5 API table, a labelled input
  it("labels the input and keeps the label when it is visually hidden", () => {
    mounted = render(TextField, { label: "Szukaj notatek", hideLabel: true });
    expect(accessibleName(input())).toBe("Szukaj notatek");
    expect(input().hasAttribute("aria-invalid")).toBe(false);
    expect(input().hasAttribute("aria-describedby")).toBe(false);
  });

  it("links the hint and the error to the input and announces the error", () => {
    mounted = render(TextField, {
      label: "Nazwa",
      hint: "Bez ukośników.",
      error: "Ta nazwa jest zajęta.",
    });
    const field = input();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    const described = (field.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent?.trim());
    expect(described).toEqual(["Bez ukośników.", "Ta nazwa jest zajęta."]);
    const alert = document.querySelector('[role="alert"]');
    expect(alert?.textContent?.trim()).toBe("Ta nazwa jest zajęta.");
  });

  it("gives two fields on one screen different ids", () => {
    const first = render(TextField, { label: "Pierwsze" });
    const second = render(TextField, { label: "Drugie" });
    mounted = {
      host: first.host,
      unmount: () => {
        first.unmount();
        second.unmount();
      },
    };
    const [a, b] = [...document.querySelectorAll("input")];
    expect(a?.id).not.toBe(b?.id);
    expect(accessibleName(a!)).toBe("Pierwsze");
    expect(accessibleName(b!)).toBe("Drugie");
  });

  it("writes typed text back to the bound value", async () => {
    const props = reactive({ label: "Nazwa", value: "" });
    mounted = render(TextField, props);
    input().value = "Łódź";
    input().dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(props.value).toBe("Łódź");
  });
});

describe("Tag", () => {
  // covers: AC-5 API table, a chip without onclick is plain text
  it("is plain text with a title when it has no onclick", () => {
    mounted = render(Tag, { label: longPolish, color: "green" });
    expect(buttons()).toHaveLength(0);
    const text = document.querySelector(".tag-text");
    expect(text?.textContent).toBe(longPolish);
    expect(text?.getAttribute("title")).toBe(longPolish);
  });

  it("is a pressable button with onclick and pressed", () => {
    const onclick = vi.fn();
    mounted = render(Tag, {
      label: "Analiza",
      color: "blue",
      pressed: true,
      onclick,
    });
    const [chip] = buttons();
    expect(chip?.getAttribute("aria-pressed")).toBe("true");
    expect(chip?.title).toBe("Analiza");
    chip!.click();
    expect(onclick).toHaveBeenCalledTimes(1);
  });

  // covers: AC-5 API table, the remove control is never inside the chip button
  it("puts the remove button beside the chip button, not inside it", () => {
    const onclick = vi.fn();
    const onremove = vi.fn();
    mounted = render(Tag, {
      label: "Analiza",
      color: "red",
      onclick,
      onremove,
      removeLabel: "Usuń tag Analiza",
    });
    const [chip, remove] = buttons();
    expect(buttons()).toHaveLength(2);
    expect(chip?.contains(remove!)).toBe(false);
    expect(accessibleName(remove!)).toBe("Usuń tag Analiza");
    remove!.click();
    expect(onremove).toHaveBeenCalledTimes(1);
    expect(onclick).not.toHaveBeenCalled();
  });
});

describe("Card", () => {
  // covers: AC-5 API table, onclick without actions makes one button
  it("is one button with the title when it has onclick and no actions", () => {
    const onclick = vi.fn();
    mounted = render(Card, {
      title: longPolish,
      meta: "3 notatki",
      description: "Opis karty.",
      onclick,
    });
    const all = buttons();
    expect(all).toHaveLength(1);
    expect(all[0]?.title).toBe(longPolish);
    expect(all[0]?.textContent).toContain("Opis karty.");
    expect(document.querySelector(".card-meta")?.getAttribute("title")).toBe(
      "3 notatki",
    );
    all[0]!.click();
    expect(onclick).toHaveBeenCalledTimes(1);
  });

  it("makes the title its own button and keeps actions outside it", () => {
    const onclick = vi.fn();
    const onAction = vi.fn();
    const actions = createRawSnippet(() => ({
      render: () => `<button type="button" class="act">Usuń</button>`,
      setup: (node: Element) => {
        node.addEventListener("click", onAction);
      },
    }));
    mounted = render(Card, { title: "Wykład 3", onclick, actions });
    const title = document.querySelector<HTMLButtonElement>(
      "button.card-title-btn",
    )!;
    const action = document.querySelector<HTMLButtonElement>("button.act")!;
    expect(title.textContent?.trim()).toBe("Wykład 3");
    expect(title.contains(action)).toBe(false);
    expect(action.closest("button.card")).toBeNull();
    action.click();
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onclick).not.toHaveBeenCalled();
    title.click();
    expect(onclick).toHaveBeenCalledTimes(1);
  });

  it("is a static tile with neither onclick nor actions", () => {
    mounted = render(Card, { title: "Wykład 3", description: "Bez akcji." });
    expect(buttons()).toHaveLength(0);
    expect(document.querySelector(".card-title")?.getAttribute("title")).toBe(
      "Wykład 3",
    );
  });
});

describe("NotePage and Cover", () => {
  // covers: AC-3, AC-9, the page colour reaches data-page, white by default
  it("sets data-page to white by default and to the given page colour", () => {
    mounted = render(NotePage, {});
    expect(
      document.querySelector("article.note")?.getAttribute("data-page"),
    ).toBe("white");
    mounted.unmount();
    for (const page of ["beige", "graphite", "oled"] as const) {
      mounted = render(NotePage, { page });
      expect(
        document.querySelector("article.note")?.getAttribute("data-page"),
      ).toBe(page);
      mounted.unmount();
    }
    mounted = null;
  });

  it("follows a page colour change without a remount", async () => {
    const props = reactive<{ page: "white" | "graphite" }>({ page: "white" });
    mounted = render(NotePage, props);
    props.page = "graphite";
    await settle();
    expect(
      document.querySelector("article.note")?.getAttribute("data-page"),
    ).toBe("graphite");
  });

  it("draws the cover title, and the subtitle only when given", () => {
    mounted = render(Cover, { title: "Analiza matematyczna" });
    expect(document.querySelector(".cover-title")?.textContent).toBe(
      "Analiza matematyczna",
    );
    expect(document.querySelector(".cover-subtitle")).toBeNull();
    mounted.unmount();
    mounted = render(Cover, { title: "Analiza", subtitle: "Semestr 2" });
    expect(document.querySelector(".cover-subtitle")?.textContent).toBe(
      "Semestr 2",
    );
  });

  // covers: key invariant, components render text as text, never as HTML
  it("renders markup in a label as text", () => {
    const label = '<img src=x onerror="alert(1)">';
    mounted = render(Button, { variant: "ghost", label });
    expect(document.querySelector("img")).toBeNull();
    expect(buttons()[0]?.textContent?.trim()).toBe(label);
  });
});
