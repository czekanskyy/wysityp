/**
 * Helpers for the component tests. They run in jsdom, which has no native
 * `<dialog>` methods, no `scrollTo`, and no accessible name lookup, so this
 * file fills in the few pieces a settings test needs.
 */
import { flushSync, mount, unmount, type Component } from "svelte";

/** Props the test can change after the mount. The component sees each change. */
export function reactive<T extends object>(initial: T): T {
  const state = $state(initial);
  return state;
}

/** Gives jsdom the `<dialog>` and scroll methods a browser has. */
export function installBrowserGaps(): void {
  const dialog = HTMLDialogElement.prototype;
  if (!dialog.showModal) {
    dialog.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
  }
  if (!dialog.close) {
    dialog.close = function close(this: HTMLDialogElement) {
      if (!this.open) return;
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  }
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = () => undefined;
  }
}

export type Mounted = {
  host: HTMLElement;
  unmount: () => void;
};

/** Mounts a component into the document body, with its effects already run. */
export function render<P extends Record<string, unknown>>(
  component: Component<P>,
  props: P,
): Mounted {
  const host = document.createElement("div");
  document.body.append(host);
  const instance = mount(component, { target: host, props });
  flushSync();
  return {
    host,
    unmount: () => {
      void unmount(instance);
      host.remove();
    },
  };
}

/** Lets queued microtasks and zero delay timers run. */
export async function settle(): Promise<void> {
  flushSync();
  await new Promise((resolve) => setTimeout(resolve, 0));
  flushSync();
}

function textOf(id: string, scope: Document): string {
  return scope.getElementById(id)?.textContent?.trim() ?? "";
}

/**
 * The accessible name of an element, as far as a test needs it: a label
 * attribute, a label element, the element's own text, then its title.
 */
export function accessibleName(element: Element): string {
  const label = element.getAttribute("aria-label");
  if (label?.trim()) return label.trim();
  const ids = element.getAttribute("aria-labelledby");
  if (ids) {
    const named = ids
      .split(/\s+/)
      .map((id) => textOf(id, element.ownerDocument))
      .join(" ")
      .trim();
    if (named) return named;
  }
  const id = element.getAttribute("id");
  if (id) {
    const forLabel = [...element.ownerDocument.querySelectorAll("label")].find(
      (candidate) => candidate.htmlFor === id,
    );
    if (forLabel?.textContent?.trim()) return forLabel.textContent.trim();
  }
  const wrapping = element.closest("label");
  if (wrapping?.textContent?.trim()) return wrapping.textContent.trim();
  const own = element.textContent?.trim();
  if (own && !(element instanceof HTMLSelectElement)) return own;
  return element.getAttribute("title")?.trim() ?? "";
}

export function key(
  target: Element | Window,
  name: string,
  init: KeyboardEventInit = {},
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}
