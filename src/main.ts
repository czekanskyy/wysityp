import { mount } from "svelte";

import App from "./App.svelte";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/fonts.css";
import "./app.css";
import "./styles/ui.css";
import "./styles/editor.css";
import "./styles/settings.css";
import "./styles/shell.css";
import {
  applyDocumentAccent,
  applyDocumentAutohide,
  applyDocumentTheme,
  applyDocumentUiSize,
  applyDocumentUiStyle,
  asAccent,
  asPageColor,
  asTheme,
  asUiSize,
  asUiStyle,
  type StartupAppearance,
} from "./lib/appearance";
import { DEFAULT_RENDER_FONT, DEFAULT_SOURCE_FONT } from "./lib/fonts";
import { api } from "./lib/api";
import { initLocale } from "./lib/locale";

async function start() {
  // The typeset page prototype of spec 0027, task 2. The condition is false
  // in a build, so the bundler drops the import and the page with it.
  if (import.meta.env.DEV && import.meta.env.VITE_PAGE_PROTOTYPE) {
    const { default: PagePrototype } =
      await import("./lib/prototype/PagePrototype.svelte");
    const target = document.getElementById("app");
    if (!target) throw new Error("app root is missing");
    const bench = import.meta.env.VITE_PAGE_PROTOTYPE === "bench";
    mount(PagePrototype, { target, props: { bench } });
    return;
  }
  let locale = "pl";
  let startup: StartupAppearance;
  try {
    const settings = await api.getSettings();
    locale = settings.locale;
    startup = {
      theme: asTheme(settings.theme),
      pageColor: asPageColor(settings.page_color),
      pageFollow: settings.page_follow,
      accent: asAccent(settings.accent),
      uiSize: asUiSize(settings.ui_size),
      uiStyle: asUiStyle(settings.ui_style),
      autohide: {
        top: settings.top_autohide,
        sb: settings.sb_autohide,
        status: settings.status_autohide,
        vtb: settings.vtb_autohide,
      },
      restoreTabs: settings.restore_tabs,
      sourceFont: settings.source_font || DEFAULT_SOURCE_FONT,
      renderFont: settings.render_font || DEFAULT_RENDER_FONT,
      settings,
      error: "",
    };
    applyDocumentTheme(startup.theme);
    applyDocumentAccent(startup.accent);
    applyDocumentUiSize(startup.uiSize);
    applyDocumentUiStyle(startup.uiStyle ?? "fixed");
    applyDocumentAutohide(
      startup.autohide ?? { top: false, sb: false, status: false, vtb: true },
    );
  } catch (error) {
    startup = {
      theme: "system",
      pageColor: "white",
      pageFollow: false,
      accent: "blue",
      uiSize: "m",
      restoreTabs: true,
      sourceFont: DEFAULT_SOURCE_FONT,
      renderFont: DEFAULT_RENDER_FONT,
      settings: null,
      error: String(error),
    };
  }
  initLocale(locale);
  const target = document.getElementById("app");
  if (!target) throw new Error("app root is missing");
  mount(App, { target, props: { startup } });
}

void start();
