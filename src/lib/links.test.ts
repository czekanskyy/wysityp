import { describe, expect, it } from "vitest";
import {
  detectLinkContext,
  escapeContentBrackets,
  escapeTypstString,
  formatLinkMarkup,
  isValidLinkUrl,
  unescapeContentBrackets,
} from "./links";
import { classifySpans } from "./spans";

// covers: spec 0016 AC-2, AC-3, AC-19
describe("isValidLinkUrl", () => {
  it("accepts https, http, and mailto schemes case insensitively with non-empty targets", () => {
    expect(isValidLinkUrl("https://typst.app")).toBe(true);
    expect(isValidLinkUrl("HTTP://localhost:8080/path?x=1#top")).toBe(true);
    expect(isValidLinkUrl("mailto:jan@pwr.edu.pl")).toBe(true);
    expect(isValidLinkUrl("  HTTPS://example.com  ")).toBe(true);
  });

  it("rejects empty, scheme-only, disallowed schemes, whitespace, control chars, and > 2000 UTF-8 bytes", () => {
    expect(isValidLinkUrl("")).toBe(false);
    expect(isValidLinkUrl("   ")).toBe(false);
    expect(isValidLinkUrl("https://")).toBe(false);
    expect(isValidLinkUrl("http://")).toBe(false);
    expect(isValidLinkUrl("mailto:")).toBe(false);
    expect(isValidLinkUrl("javascript:alert(1)")).toBe(false);
    expect(isValidLinkUrl("file:///c:/a.typ")).toBe(false);
    expect(isValidLinkUrl("ftp://example.com")).toBe(false);
    expect(isValidLinkUrl("https://bad host.com")).toBe(false);
    expect(isValidLinkUrl("https://example.com/\tpath")).toBe(false);
    expect(isValidLinkUrl("https://example.com/\u0007")).toBe(false);
    expect(isValidLinkUrl("https://example.com/\u007f")).toBe(false);

    const exact = `https://a.pl/${"a".repeat(2000 - "https://a.pl/".length)}`;
    expect(new TextEncoder().encode(exact).byteLength).toBe(2000);
    expect(isValidLinkUrl(exact)).toBe(true);
    expect(isValidLinkUrl(`${exact}b`)).toBe(false);

    // Multi-byte UTF-8 counts bytes, not UTF-16 code units.
    const multiByte = `https://a.pl/${"ą".repeat(1000)}`;
    expect(multiByte.length).toBeLessThan(2000);
    expect(new TextEncoder().encode(multiByte).byteLength).toBeGreaterThan(
      2000,
    );
    expect(isValidLinkUrl(multiByte)).toBe(false);
  });
});

describe("link escaping and formatting", () => {
  it("escapes Typst string quotes and backslashes", () => {
    expect(escapeTypstString('https://a.pl/"q"\\x')).toBe(
      'https://a.pl/\\"q\\"\\\\x',
    );
  });

  it("escapes brackets and trailing odd backslashes and round-trips cleanly", () => {
    expect(escapeContentBrackets("tablica [1]")).toBe("tablica \\[1\\]");
    expect(escapeContentBrackets("koniec\\")).toBe("koniec\\\\");
    expect(escapeContentBrackets("dwa\\\\")).toBe("dwa\\\\");
    expect(escapeContentBrackets("trzy\\\\\\")).toBe("trzy\\\\\\\\");
    expect(escapeContentBrackets("a\\\\[b]")).toBe("a\\\\\\[b\\]");
    expect(escapeContentBrackets("a\\[b\\]")).toBe("a\\[b\\]");

    for (const sample of ["tablica [1]", "a\\\\[b]", "zwykły tekst"]) {
      const escaped = escapeContentBrackets(sample);
      expect(unescapeContentBrackets(escaped)).toBe(sample);
    }
  });

  it("formats labeled and label-free Typst links", () => {
    expect(formatLinkMarkup("https://typst.app", "Dokumentacja")).toBe(
      '#link("https://typst.app")[Dokumentacja]',
    );
    expect(formatLinkMarkup("https://typst.app", "")).toBe(
      '#link("https://typst.app")',
    );
    expect(formatLinkMarkup("  https://typst.app  ", "   ")).toBe(
      '#link("https://typst.app")',
    );
    expect(formatLinkMarkup("https://a.pl", "wzór [1]\\")).toBe(
      '#link("https://a.pl")[wzór \\[1\\]\\\\]',
    );
  });
});

describe("detectLinkContext", () => {
  it("opens in edit mode inside #link(url)[text] and unescapes brackets", () => {
    const source = 'Zobacz #link("https://typst.app")[docs \\[1\\]] teraz.';
    const spans = classifySpans(source, 0, source.length).spans;
    const pos = source.indexOf("docs") + 2;
    expect(detectLinkContext(source, pos, pos, spans)).toEqual({
      mode: "edit",
      replaceFrom: source.indexOf("#link"),
      replaceTo: source.indexOf(" teraz."),
      initialUrl: "https://typst.app",
      initialText: "docs [1]",
    });
  });

  it("opens in edit mode inside label-free #link(url)", () => {
    const source = 'Zobacz #link("https://typst.app") teraz.';
    const spans = classifySpans(source, 0, source.length).spans;
    const pos = source.indexOf("typst");
    expect(detectLinkContext(source, pos, pos, spans)).toEqual({
      mode: "edit",
      replaceFrom: source.indexOf("#link"),
      replaceTo: source.indexOf(" teraz."),
      initialUrl: "https://typst.app",
      initialText: "",
    });
  });

  it("opens in edit mode inside a bare URL", () => {
    const source = "Zobacz https://typst.app/docs. Koniec.";
    const spans = classifySpans(source, 0, source.length).spans;
    const pos = source.indexOf("docs");
    expect(detectLinkContext(source, pos, pos, spans)).toEqual({
      mode: "edit",
      replaceFrom: source.indexOf("https://"),
      replaceTo: source.indexOf(". Koniec."),
      initialUrl: "https://typst.app/docs",
      initialText: "",
    });
  });

  it("prefills URL or text in insert mode from selection, or starts blank", () => {
    const urlText = "Kliknij mailto:jan@pwr.edu.pl tu";
    const mailFrom = urlText.indexOf("mailto:");
    const mailTo = urlText.indexOf(" tu");
    expect(detectLinkContext(urlText, mailFrom, mailTo, [])).toEqual({
      mode: "edit",
      replaceFrom: mailFrom,
      replaceTo: mailTo,
      initialUrl: "mailto:jan@pwr.edu.pl",
      initialText: "",
    });

    const partialUrl = "Zobacz https://";
    const pFrom = partialUrl.indexOf("https://");
    expect(detectLinkContext(partialUrl, pFrom, partialUrl.length, [])).toEqual(
      {
        mode: "insert",
        replaceFrom: pFrom,
        replaceTo: partialUrl.length,
        initialUrl: "https://",
        initialText: "",
      },
    );

    const prose = "Zobacz dokumentację Typst.";
    const wordFrom = prose.indexOf("dokumentację");
    const wordTo = prose.indexOf(".");
    expect(detectLinkContext(prose, wordFrom, wordTo, [])).toEqual({
      mode: "insert",
      replaceFrom: wordFrom,
      replaceTo: wordTo,
      initialUrl: "",
      initialText: "dokumentację Typst",
    });

    expect(detectLinkContext(prose, 0, 0, [])).toEqual({
      mode: "insert",
      replaceFrom: 0,
      replaceTo: 0,
      initialUrl: "",
      initialText: "",
    });
  });
});
