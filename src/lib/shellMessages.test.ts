import { describe, expect, it } from "vitest";

import en from "../../messages/en.json";
import pl from "../../messages/pl.json";
import { m } from "../paraglide/messages.js";

const polish = pl as Record<string, string>;
const english = en as Record<string, string>;

// Every source file of the page that can call `m.some_key(`, tests excluded.
const sources = import.meta.glob(
  ["./**/*.svelte", "./**/*.ts", "!./**/*.test.ts", "../App.svelte"],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

const used = new Map<string, string[]>();
for (const [file, text] of Object.entries(sources)) {
  for (const match of text.matchAll(/\bm\.([a-z0-9_]+)\(/g)) {
    const name = match[1]!;
    used.set(name, [...(used.get(name) ?? []), file]);
  }
}

const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

// covers: AC-38
describe("shell copy", () => {
  it("finds the page sources it checks", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    expect(used.size).toBeGreaterThan(100);
    expect([...used.keys()]).toContain("tb_more");
    expect([...used.keys()]).toContain("st_words_few");
  });

  it("defines every key the page calls in Polish and in English", () => {
    const missing: string[] = [];
    for (const [name, files] of used) {
      if (!(name in polish)) missing.push(`pl ${name} (${files[0]})`);
      if (!(name in english)) missing.push(`en ${name} (${files[0]})`);
    }
    expect(missing).toEqual([]);
  });

  it("gives every call the same placeholders in both languages", () => {
    for (const name of used.keys()) {
      if (!(name in polish) || !(name in english)) continue;
      expect(placeholders(english[name]!), name).toEqual(
        placeholders(polish[name]!),
      );
    }
  });

  it("has no empty string in either language", () => {
    for (const [name, text] of Object.entries(polish)) {
      if (name === "$schema") continue;
      expect(text.trim(), `pl ${name}`).not.toBe("");
    }
    for (const [name, text] of Object.entries(english)) {
      if (name === "$schema") continue;
      expect(text.trim(), `en ${name}`).not.toBe("");
    }
  });

  it("has the same key set in both files", () => {
    const keys = (messages: Record<string, string>) =>
      Object.keys(messages)
        .filter((name) => name !== "$schema")
        .sort();
    expect(keys(english)).toEqual(keys(polish));
  });

  it("draws the toolbar section names and the status words from real keys", () => {
    for (const name of [
      "tb_sec_para",
      "tb_sec_chars",
      "tb_sec_lists",
      "tb_sec_math",
      "tb_sec_insert",
      "tb_more",
      "tb_rest",
      "tb_full",
      "st_saved",
      "st_unsaved",
      "st_saving",
      "st_conflict",
      "st_failed",
      "st_words_one",
      "st_words_few",
      "st_words_many",
    ]) {
      expect(polish[name], `pl ${name}`).toBeTruthy();
      expect(english[name], `en ${name}`).toBeTruthy();
    }
  });

  it("uses the Polish word forms with a count placeholder", () => {
    for (const name of ["st_words_one", "st_words_few", "st_words_many"]) {
      expect(polish[name]).toContain("{count}");
      expect(english[name]).toContain("{count}");
    }
  });

  // covers: spec 0012 AC-19, AC-20, AC-21, AC-23, AC-25, AC-26
  it("defines every spec 0012 page view and problems panel copy key in Polish and English with matching placeholders", () => {
    const spec0012Keys: Record<string, string[]> = {
      split_resize_label: [],
      split_resize_title: [],
      pv_toolbar_label: [],
      pv_fit_width: [],
      pv_fit_page: [],
      pv_zoom_in: [],
      pv_zoom_out: [],
      pv_zoom_menu: [],
      pv_outside: [],
      pv_round: [],
      pv_page_of: ["current", "total"],
      float_tb_label: [],
      float_tb_edit_source: [],
      toggle_problems: [],
      pb_title: [],
      pb_expand: [],
      pb_collapse: [],
      pb_close: [],
      pb_resize_label: [],
      pb_resize_title: [],
      pb_scope: ["count"],
      pb_empty_open: [],
      pb_empty_none: [],
      pb_included_file: ["file"],
      diag_location: ["column", "line"],
      diag_reassurance: [],
      diag_go: [],
    };

    for (const [name, expectedPlaceholders] of Object.entries(spec0012Keys)) {
      expect(polish[name]?.trim(), `pl ${name}`).toBeTruthy();
      expect(english[name]?.trim(), `en ${name}`).toBeTruthy();
      expect(placeholders(polish[name]!), `pl placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
      expect(placeholders(english[name]!), `en placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
    }

    // pb_expand, pb_collapse, and pb_close store base text without ({key}) so cleared shortcuts omit it.
    for (const name of ["pb_expand", "pb_collapse", "pb_close"]) {
      expect(polish[name], `pl ${name}`).not.toContain("{key}");
      expect(english[name], `en ${name}`).not.toContain("{key}");
    }
  });

  // covers: spec 0014 AC-15
  it("defines every spec 0014 smart suggestion copy key in Polish and English with literal backslash in suggest_latex_from", () => {
    const spec0014Keys: Record<string, string[]> = {
      trigger_suggest: [],
      settings_autocomplete: [],
      settings_autocomplete_hint: [],
      suggest_listbox_label: [],
      suggest_kind_snippet: [],
      suggest_kind_func: [],
      suggest_kind_keyword: [],
      suggest_kind_operator: [],
      suggest_kind_symbol: [],
      suggest_kind_heading: [],
      suggest_kind_figure: [],
      suggest_kind_label: [],
      suggest_untitled_figure: [],
      suggest_auto_label_hint: ["line", "slug"],
      suggest_from_file: ["file", "line"],
      suggest_latex_from: ["alias"],
    };

    for (const [name, expectedPlaceholders] of Object.entries(spec0014Keys)) {
      expect(polish[name]?.trim(), `pl ${name}`).toBeTruthy();
      expect(english[name]?.trim(), `en ${name}`).toBeTruthy();
      expect(placeholders(polish[name]!), `pl placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
      expect(placeholders(english[name]!), `en placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
    }

    // Paraglide renders the literal leading backslash before `{alias}` in both locales.
    expect(m.suggest_latex_from({ alias: "alpha" }, { locale: "pl" })).toBe(
      "Alias LaTeX: \\alpha",
    );
    expect(m.suggest_latex_from({ alias: "alpha" }, { locale: "en" })).toBe(
      "LaTeX alias: \\alpha",
    );
  });

  // covers: spec 0015 AC-16
  it("defines every spec 0015 spell checking copy key in Polish and English with matching placeholders", () => {
    const spec0015Keys: Record<string, string[]> = {
      spell_fix: [],
      spell_menu_label: [],
      spell_loading: [],
      spell_no_suggestions: [],
      spell_add_dict: [],
      spell_ignore_session: [],
      spell_add_failed: [],
      settings_spellcheck: [],
      settings_spellcheck_hint: [],
      settings_dict_heading: [],
      settings_dict_hint: [],
      settings_dict_placeholder: [],
      settings_dict_add: [],
      settings_dict_empty: [],
      settings_dict_list: [],
      settings_dict_remove: ["word"],
      settings_dict_bad_word: [],
      settings_dict_load_failed: [],
      settings_dict_save_failed: [],
    };

    for (const [name, expectedPlaceholders] of Object.entries(spec0015Keys)) {
      expect(polish[name]?.trim(), `pl ${name}`).toBeTruthy();
      expect(english[name]?.trim(), `en ${name}`).toBeTruthy();
      expect(placeholders(polish[name]!), `pl placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
      expect(placeholders(english[name]!), `en placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
    }

    expect(m.settings_dict_remove({ word: "WYSITyp" }, { locale: "pl" })).toBe(
      "Usuń „WYSITyp” ze słownika",
    );
    expect(m.settings_dict_remove({ word: "WYSITyp" }, { locale: "en" })).toBe(
      "Remove “WYSITyp” from dictionary",
    );
  });

  // covers: spec 0016 AC-20
  it("defines every spec 0016 tables, links, and images copy key in Polish and English with matching placeholders", () => {
    const spec0016Keys: Record<string, string[]> = {
      link_title_insert: [],
      link_title_edit: [],
      link_sub: [],
      link_url_label: [],
      link_url_placeholder: [],
      link_text_label: [],
      link_text_placeholder: [],
      link_code_label: [],
      dlg_code_label: [],
      link_hint: [],
      link_insert: [],
      link_save: [],
      link_err_empty: [],
      link_err_invalid: [],
      img_title: [],
      img_sub: [],
      img_list_label: [],
      img_loading: [],
      img_empty: [],
      img_pick_disk: [],
      img_badge_assets: [],
      img_width_label: [],
      img_width_custom: [],
      img_width_custom_label: [],
      img_width_custom_placeholder: [],
      img_caption_label: [],
      img_caption_placeholder: [],
      img_preview_label: [],
      img_preview_empty: [],
      img_err_width: [],
      img_err_select: [],
      img_hint: [],
      img_insert: [],
      tbl_title: [],
      tbl_sub: [],
      tbl_size_heading: [],
      tbl_grid_label: [],
      tbl_size_readout: ["cols", "rows"],
      tbl_rows_label: [],
      tbl_cols_label: [],
      tbl_header_row: [],
      tbl_header_col: [],
      tbl_borders_heading: [],
      tbl_border_grid: [],
      tbl_border_horizontal: [],
      tbl_border_none: [],
      tbl_preview_heading: [],
      tbl_preview_more: [],
      tbl_col_label: ["n"],
      tbl_row_label: ["n"],
      tbl_hint: [],
      tbl_insert: ["cols", "rows"],
      tbl_bar_label: [],
      tbl_add_row: [],
      tbl_remove_row: [],
      tbl_add_col: [],
      tbl_remove_col: [],
      tbl_toggle_header: [],
      tbl_show_source: [],
      tbl_cell_label: ["col", "row"],
    };

    for (const [name, expectedPlaceholders] of Object.entries(spec0016Keys)) {
      expect(polish[name]?.trim(), `pl ${name}`).toBeTruthy();
      expect(english[name]?.trim(), `en ${name}`).toBeTruthy();
      expect(placeholders(polish[name]!), `pl placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
      expect(placeholders(english[name]!), `en placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
    }

    expect(m.tbl_insert({ rows: 4, cols: 3 }, { locale: "pl" })).toBe(
      "Wstaw tabelę 4 × 3",
    );
    expect(m.tbl_insert({ rows: 4, cols: 3 }, { locale: "en" })).toBe(
      "Insert table 4 × 3",
    );
    expect(m.tbl_cell_label({ row: 2, col: 3 }, { locale: "pl" })).toBe(
      "Wiersz 2, kolumna 3",
    );
    expect(m.tbl_cell_label({ row: 2, col: 3 }, { locale: "en" })).toBe(
      "Row 2, column 3",
    );
  });

  // covers: spec 0017 AC-12
  it("defines every spec 0017 search screen copy key in Polish and English with matching placeholders", () => {
    const spec0017Keys: Record<string, string[]> = {
      search_empty: [],
      search_searching: [],
      search_clear: [],
      search_prev: [],
      search_next: [],
      search_collapse_all: [],
      search_expand_all: [],
      search_no_folder: [],
      search_summary_one_one: ["count", "files"],
      search_summary_few_one: ["count", "files"],
      search_summary_many_one: ["count", "files"],
      search_summary_few_many: ["count", "files"],
      search_summary_many_many: ["count", "files"],
      search_summary_cap_one: ["count", "files"],
      search_summary_cap_many: ["count", "files"],
    };

    for (const [name, expectedPlaceholders] of Object.entries(spec0017Keys)) {
      expect(polish[name]?.trim(), `pl ${name}`).toBeTruthy();
      expect(english[name]?.trim(), `en ${name}`).toBeTruthy();
      expect(placeholders(polish[name]!), `pl placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
      expect(placeholders(english[name]!), `en placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
    }

    expect(
      m.search_summary_few_many({ count: 3, files: 2 }, { locale: "pl" }),
    ).toBe("3 wyniki w 2 notatkach");
    expect(
      m.search_summary_few_many({ count: 3, files: 2 }, { locale: "en" }),
    ).toBe("3 matches in 2 notes");
  });

  // covers: spec 0018 AC-10
  it("defines every spec 0018 recent folders copy key in Polish and English with matching placeholders", () => {
    const spec0018Keys: Record<string, string[]> = {
      recent_folders_head: [],
      recent_folder_missing: ["name"],
    };

    for (const [name, expectedPlaceholders] of Object.entries(spec0018Keys)) {
      expect(polish[name]?.trim(), `pl ${name}`).toBeTruthy();
      expect(english[name]?.trim(), `en ${name}`).toBeTruthy();
      expect(placeholders(polish[name]!), `pl placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
      expect(placeholders(english[name]!), `en placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
    }

    expect(
      m.recent_folder_missing({ name: "Semestr 2" }, { locale: "pl" }),
    ).toBe("Folder „Semestr 2” nie istnieje i został usunięty z ostatnich.");
    expect(
      m.recent_folder_missing({ name: "Semestr 2" }, { locale: "en" }),
    ).toBe(
      "Folder “Semestr 2” no longer exists and was removed from recent folders.",
    );
  });

  // covers: spec 0019 AC-9
  it("defines every spec 0019 duplicate and show in explorer copy key in Polish and English with matching placeholders", () => {
    const spec0019Keys: Record<string, string[]> = {
      menu_duplicate: [],
      menu_reveal_explorer: [],
      duplicate_created: ["name"],
      duplicate_failed: [],
      reveal_failed: [],
    };

    for (const [name, expectedPlaceholders] of Object.entries(spec0019Keys)) {
      expect(polish[name]?.trim(), `pl ${name}`).toBeTruthy();
      expect(english[name]?.trim(), `en ${name}`).toBeTruthy();
      expect(placeholders(polish[name]!), `pl placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
      expect(placeholders(english[name]!), `en placeholders ${name}`).toEqual(
        expectedPlaceholders,
      );
    }

    expect(
      m.duplicate_created({ name: "wyklad-kopia.typ" }, { locale: "pl" }),
    ).toBe("Utworzono wyklad-kopia.typ");
    expect(
      m.duplicate_created({ name: "wyklad-copy.typ" }, { locale: "en" }),
    ).toBe("Created wyklad-copy.typ");
  });
});

// covers: spec 0027 criterion 6
describe("the removed source only view", () => {
  it("leaves no message of its own and keeps the other source messages", () => {
    for (const [language, messages] of [
      ["pl", polish],
      ["en", english],
    ] as const) {
      const removed = [
        "view_source",
        "view_source_mode",
        "settings_view_source",
      ].filter((key) => key in messages);
      expect(removed, language).toEqual([]);
      for (const kept of [
        "float_tb_edit_source",
        "tbl_show_source",
        "settings_preview_source",
      ]) {
        expect(messages, language).toHaveProperty(kept);
      }
    }
  });
});
