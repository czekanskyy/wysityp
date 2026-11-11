import { m } from "../paraglide/messages.js";
import { sizeParts } from "./packages";

/** Every string the settings modal shows, read in the current language. */
export function settingsCopy() {
  return {
    title: m.settings_label(),
    navLabel: m.settings_nav_label(),
    close: m.settings_close(),
    closeTitle: m.settings_close_title(),
    closeKey: m.settings_close_key(),
    groupApp: m.settings_group_app(),
    groupWriting: m.settings_group_writing(),
    groupFiles: m.settings_group_files(),
    saveFailed: m.save_failed(),

    general: m.settings_general(),
    generalLead: m.settings_general_lead(),
    languageHeading: m.language(),
    localeLabel: m.settings_locale_label(),
    localeHint: m.settings_locale_hint(),
    languagePl: m.language_pl(),
    languageEn: m.language_en(),
    tabsHeading: m.settings_tabs(),
    restoreTabs: m.settings_restore_tabs(),
    restoreTabsHint: m.settings_restore_tabs_hint(),

    appearance: m.settings_appearance(),
    appearanceLead: m.settings_appearance_lead(),
    themeHeading: m.settings_theme(),
    themeLabel: m.theme_label(),
    themeHint: (dark: boolean) =>
      m.settings_theme_hint({
        now: dark ? m.settings_now_dark() : m.settings_now_light(),
      }),
    themeSystem: m.theme_system(),
    themeLight: m.theme_light(),
    themeDark: m.theme_dark(),
    accentLabel: m.settings_accent(),
    accents: {
      blue: m.settings_accent_blue(),
      teal: m.settings_accent_teal(),
      violet: m.settings_accent_violet(),
      amber: m.settings_accent_amber(),
      green: m.settings_accent_green(),
    },
    uiSizeLabel: m.settings_ui_size(),
    uiSizes: {
      s: m.settings_ui_size_s(),
      m: m.settings_ui_size_m(),
      l: m.settings_ui_size_l(),
    },
    uiSizeHint: m.settings_ui_size_hint(),
    pageColorHeading: m.page_color_label(),
    pages: {
      white: m.settings_page_white(),
      beige: m.settings_page_beige(),
      graphite: m.settings_page_graphite(),
      oled: m.settings_page_oled(),
    },
    pageFollow: m.settings_page_follow(),
    pageFollowHint: m.settings_page_follow_hint(),
    pageNote: m.settings_page_note(),

    keys: m.settings_keys(),
    keysLead: m.settings_keys_lead(),
    keysFilter: m.settings_keys_filter(),
    keysChanged: (count: number) =>
      m.settings_keys_changed({ count: String(count) }),
    keysReset: m.settings_keys_reset(),
    keysDefault: (key: string) => m.settings_keys_default({ key }),
    keysNone: m.settings_keys_none(),
    keysUndo: m.settings_keys_undo(),
    keysChange: m.settings_keys_change(),
    keysPress: m.settings_keys_press(),
    keysNoMatch: m.settings_keys_no_match(),
    keysNeedsModifier: m.settings_keys_needs_modifier(),
    keysReserved: m.settings_keys_reserved(),
    keysMoved: (key: string, action: string) =>
      m.settings_keys_moved({ key, action }),

    editor: m.settings_editor(),
    editorLead: m.settings_editor_lead(),
    fontHeading: m.settings_font(),
    sourceFontLabel: m.source_font_label(),
    sourceFontHint: m.settings_source_font_hint(),
    page: m.settings_page(),
    pageLead: m.settings_page_lead(),
    textHeading: m.settings_text(),
    renderFontLabel: m.render_font_label(),
    renderFontHint: m.settings_render_font_hint(),
    sourceSizeLabel: m.settings_source_size(),
    ligaturesLabel: m.settings_ligatures(),
    ligaturesHint: m.settings_ligatures_hint(),
    typingHeading: m.settings_typing(),
    startViewLabel: m.settings_start_view(),
    views: {
      source: m.settings_view_source(),
      split: m.settings_view_split(),
      rendered: m.settings_view_page(),
    },
    lineNumbers: m.settings_line_numbers(),
    wrap: m.settings_wrap(),
    autopair: m.settings_autopair(),
    autopairHint: m.settings_autopair_hint(),
    listContinue: m.settings_list_continue(),
    listContinueHint: m.settings_list_continue_hint(),
    savingHeading: m.settings_saving(),
    autosave: m.settings_autosave(),
    autosaveHint: m.settings_autosave_hint(),
    autosaveDelay: m.settings_autosave_delay(),
    autosaveAfter: (seconds: string) => m.settings_autosave_after({ seconds }),
    renderSizeLabel: m.settings_render_size(),
    lineHeightLabel: m.settings_line_height(),
    alignLabel: m.settings_align(),
    alignLeft: m.settings_align_left(),
    alignJustify: m.settings_align_justify(),
    stepLess: m.settings_step_less(),
    stepMore: m.settings_step_more(),
    px: (value: number) => m.settings_px({ value }),
    cm: (value: string) => m.settings_cm({ value }),

    pdf: m.settings_pdf(),
    pdfLead: m.settings_pdf_lead(),
    pdfPaper: m.settings_pdf_paper(),
    pdfPaperHint: m.settings_pdf_paper_hint(),
    pdfPapers: {
      A4: m.settings_pdf_paper_a4(),
      A5: m.settings_pdf_paper_a5(),
      Letter: m.settings_pdf_paper_letter(),
    },
    pdfMargin: m.settings_pdf_margin(),
    pdfNumbers: m.settings_pdf_numbers(),
    pdfNumbersHint: m.settings_pdf_numbers_hint(),
    pdfOpen: m.settings_pdf_open(),
    pdfOpenHint: m.settings_pdf_open_hint(),
    pdfNote: m.settings_pdf_note(),
    packages: m.settings_packages(),
    packagesLead: m.settings_packages_lead(),
    packagesOnline: m.settings_packages_online(),
    packagesOnlineHint: m.settings_packages_online_hint(),
    packagesDownloaded: m.settings_packages_downloaded(),
    packagesList: m.settings_packages_list(),
    packagesEmpty: m.settings_packages_empty(),
    packagesLoading: m.settings_packages_loading(),
    packagesFolder: m.settings_packages_folder(),
    packagesClear: m.settings_packages_clear(),
    packagesClearTitle: m.settings_packages_clear_title(),
    packagesClearText: m.settings_packages_clear_text(),
    packagesClearOk: m.settings_packages_clear_ok(),
    packagesCleared: (size: string) => m.settings_packages_cleared({ size }),
    packagesListFailed: m.settings_packages_list_failed(),
    packagesClearFailed: m.settings_packages_clear_failed(),
    cancel: m.cancel(),
    /** A byte count as the reader writes it: `1,8 MB`, `640 KB`, `12 B`. */
    size: (bytes: number | null | undefined, locale: "pl" | "en") => {
      const { unit, value } = sizeParts(bytes, locale);
      if (unit === "mb") return m.settings_size_mb({ value });
      if (unit === "kb") return m.settings_size_kb({ value });
      return m.settings_size_b({ value });
    },
    fontOther: m.font_other(),
    fontOtherHint: m.font_other_hint(),

    previewCaption: m.settings_preview_caption(),
    previewSource: m.settings_preview_source(),
    sample: {
      folder: m.settings_sample_folder(),
      noteA: m.settings_sample_note_a(),
      noteB: m.settings_sample_note_b(),
      noteC: m.settings_sample_note_c(),
      noteD: m.settings_sample_note_d(),
      title: m.settings_sample_title(),
      theorem: m.settings_sample_theorem(),
      theoremName: m.settings_sample_theorem_name(),
      radius: m.settings_sample_radius(),
      satisfies: m.settings_sample_satisfies(),
      converges: m.settings_sample_converges(),
      diverges: m.settings_sample_diverges(),
      edge: m.settings_sample_edge(),
      exam: m.settings_sample_exam(),
      item: m.settings_sample_item(),
      comment: m.settings_sample_comment(),
    },
  };
}

export type SettingsCopy = ReturnType<typeof settingsCopy>;

/** Splits a hint on backticks. Odd parts are field names shown as code. */
export function hintParts(text: string): { text: string; code: boolean }[] {
  return text
    .split("`")
    .map((part, index) => ({ text: part, code: index % 2 === 1 }))
    .filter((part) => part.text !== "");
}
