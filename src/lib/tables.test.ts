import { describe, expect, it } from "vitest";

import {
  TABLE_MAX_COLS,
  TABLE_MAX_ROWS,
  addTableCol,
  addTableRow,
  buildTableMarkup,
  parseSimpleTable,
  removeTableCol,
  removeTableRow,
  serializeTable,
  setTableBorder,
  tableTotalRows,
  toggleTableHeader,
  updateTableCell,
  type TableBorderStyle,
} from "./tables";

// covers: spec 0016 AC-12, AC-13
describe("tables parser, serializer, builder, and mutators", () => {
  it("builds valid Typst tables for every border style and header combination and round-trips through parseSimpleTable", () => {
    const borders: TableBorderStyle[] = ["grid", "horizontal", "none"];
    const configs = [
      { rows: 1, cols: 1, headerRow: true, headerCol: false },
      { rows: 1, cols: 1, headerRow: false, headerCol: true },
      { rows: 4, cols: 3, headerRow: true, headerCol: false },
      { rows: 4, cols: 3, headerRow: true, headerCol: true },
      { rows: 3, cols: 2, headerRow: false, headerCol: false },
      { rows: 40, cols: 12, headerRow: true, headerCol: true },
    ];
    for (const border of borders) {
      for (const cfg of configs) {
        const built = buildTableMarkup({
          ...cfg,
          border,
          colLabel: (n) => `Kol. ${n}`,
          rowLabel: (n) => `W. ${n}`,
        });
        const parsed = parseSimpleTable(built.text);
        expect(parsed, `${border} ${cfg.rows}x${cfg.cols}`).not.toBeNull();
        expect(parsed!.cols).toBe(cfg.cols);
        expect(tableTotalRows(parsed!)).toBe(cfg.rows);
        expect(parsed!.border).toBe(border);
        expect(parsed!.header !== null).toBe(cfg.headerRow);
        expect(built.firstCellOffset).toBeGreaterThan(0);
        expect(built.firstCellOffset).toBeLessThan(built.text.length);
        expect(serializeTable(parsed!)).toBe(built.text);
      }
    }
  });

  it("clamps builder dimensions to 1..40 rows and 1..12 columns", () => {
    const small = buildTableMarkup({
      rows: 0,
      cols: -3,
      headerRow: false,
      headerCol: false,
      border: "grid",
      colLabel: (n) => `C${n}`,
      rowLabel: (n) => `R${n}`,
    });
    const parsedSmall = parseSimpleTable(small.text)!;
    expect(parsedSmall.cols).toBe(1);
    expect(tableTotalRows(parsedSmall)).toBe(1);

    const huge = buildTableMarkup({
      rows: 100,
      cols: 30,
      headerRow: true,
      headerCol: false,
      border: "none",
      colLabel: (n) => `C${n}`,
      rowLabel: (n) => `R${n}`,
    });
    const parsedHuge = parseSimpleTable(huge.text)!;
    expect(parsedHuge.cols).toBe(TABLE_MAX_COLS);
    expect(tableTotalRows(parsedHuge)).toBe(TABLE_MAX_ROWS);
  });

  it("parses tuple columns, custom stroke, align, string cells, and indentation while preserving them on serialize", () => {
    const source = [
      "  #table(",
      "    columns: (1fr, auto, 2.5cm),",
      "    stroke: 0.5pt + gray,",
      "    align: (left, center, right),",
      '    table.header([*A*], "B", [*C*]),',
      '    [x], "quoted \\"text\\"", [https://typst.app],',
      "  )",
    ].join("\n");

    const parsed = parseSimpleTable(source);
    expect(parsed).not.toBeNull();
    expect(parsed!.indent).toBe("  ");
    expect(parsed!.cols).toBe(3);
    expect(parsed!.columnSpecs).toEqual(["1fr", "auto", "2.5cm"]);
    expect(parsed!.customStroke).toBe("0.5pt + gray");
    expect(parsed!.alignExpr).toBe("(left, center, right)");
    expect(parsed!.header).toEqual([
      { kind: "content", text: "*A*" },
      { kind: "string", text: "B" },
      { kind: "content", text: "*C*" },
    ]);
    expect(parsed!.rows).toEqual([
      [
        { kind: "content", text: "x" },
        { kind: "string", text: 'quoted "text"' },
        { kind: "content", text: "https://typst.app" },
      ],
    ]);

    const out = serializeTable(parsed!);
    expect(out).toBe(source);
    expect(parseSimpleTable(out)).not.toBeNull();
  });

  it("parses a 1-column tuple (1fr,) and keeps trailing comma on serialize", () => {
    const source = "#table(\n  columns: (1fr,),\n  [one],\n)";
    const parsed = parseSimpleTable(source);
    expect(parsed).not.toBeNull();
    expect(parsed!.cols).toBe(1);
    expect(parsed!.columnSpecs).toEqual(["1fr"]);
    expect(serializeTable(parsed!)).toBe(source);
  });

  it("rejects complex, ragged, commented, blank-line, or out-of-bounds tables", () => {
    const cases: [string, string][] = [
      ["internal blank line", "#table(\n  columns: 2,\n\n  [a], [b],\n)"],
      [
        "table.cell with colspan",
        "#table(\n  columns: 2,\n  table.cell(colspan: 2)[wide],\n)",
      ],
      [
        "table.cell with rowspan",
        "#table(\n  columns: 2,\n  table.cell(rowspan: 2)[tall], [b],\n  [c],\n)",
      ],
      [
        "table.hline",
        "#table(\n  columns: 2,\n  [a], [b],\n  table.hline(),\n  [c], [d],\n)",
      ],
      [
        "table.vline",
        "#table(\n  columns: 2,\n  table.vline(),\n  [a], [b],\n)",
      ],
      [
        "table.footer",
        "#table(\n  columns: 2,\n  [a], [b],\n  table.footer([x], [y]),\n)",
      ],
      ["spread argument", "#table(\n  columns: 2,\n  ..cells,\n)"],
      [
        "loop argument",
        "#table(\n  columns: 2,\n  for i in range(4) { [i] },\n)",
      ],
      [
        "line comment inside table",
        "#table(\n  columns: 2, // cols\n  [a], [b],\n)",
      ],
      [
        "block comment inside table",
        "#table(\n  columns: 2,\n  /* note */ [a], [b],\n)",
      ],
      [
        "unsupported named arg fill",
        "#table(\n  columns: 2,\n  fill: luma(240),\n  [a], [b],\n)",
      ],
      [
        "stroke closure",
        "#table(\n  columns: 2,\n  stroke: (x, y) => if y == 0 { 1pt } else { none },\n  [a], [b],\n)",
      ],
      ["ragged body cells", "#table(\n  columns: 3,\n  [a], [b],\n)"],
      [
        "header col mismatch",
        "#table(\n  columns: 3,\n  table.header([a], [b]),\n  [1], [2], [3],\n)",
      ],
      [
        "too many columns (13)",
        `#table(\n  columns: 13,\n  ${Array.from({ length: 13 }, () => "[]").join(", ")},\n)`,
      ],
      [
        "too many rows (41)",
        `#table(\n  columns: 1,\n${Array.from({ length: 41 }, () => "  [],").join("\n")}\n)`,
      ],
      ["inline prefix on same line", "Tekst #table(columns: 1, [a])"],
      ["inline suffix on same line", "#table(columns: 1, [a]) dalej"],
      ["empty table call", "#table()"],
      ["zero total rows", "#table(\n  columns: 2,\n)"],
      ["zero columns", "#table(\n  columns: 0,\n  [a],\n)"],
      ["empty columns tuple", "#table(\n  columns: (),\n  [a],\n)"],
      ["bad tuple atom", "#table(\n  columns: (1fr, bad),\n  [a], [b],\n)"],
      [
        "duplicate columns arg",
        "#table(\n  columns: 2,\n  columns: 2,\n  [a], [b],\n)",
      ],
      [
        "duplicate stroke arg",
        "#table(\n  columns: 1,\n  stroke: none,\n  stroke: none,\n  [a],\n)",
      ],
      [
        "duplicate align arg",
        "#table(\n  columns: 1,\n  align: left,\n  align: right,\n  [a],\n)",
      ],
      [
        "unsupported named arg inset",
        "#table(\n  columns: 1,\n  inset: 6pt,\n  [a],\n)",
      ],
      [
        "unsupported named arg rows",
        "#table(\n  columns: 1,\n  rows: 2,\n  [a],\n)",
      ],
      [
        "align closure",
        "#table(\n  columns: 2,\n  align: (x, y) => left,\n  [a], [b],\n)",
      ],
      [
        "header after body cell",
        "#table(\n  columns: 1,\n  [a],\n  table.header([h]),\n)",
      ],
      [
        "second table.header",
        "#table(\n  columns: 1,\n  table.header([h1]),\n  table.header([h2]),\n)",
      ],
      [
        "named arg in table.header",
        "#table(\n  columns: 1,\n  table.header(repeat: false, [h]),\n)",
      ],
      ["empty table.header", "#table(\n  columns: 1,\n  table.header(),\n)"],
      ["consecutive commas", "#table(\n  columns: 2,\n  [a], , [b],\n)"],
      ["unclosed content bracket", "#table(\n  columns: 1,\n  [unclosed,\n)"],
      ["unclosed string quote", '#table(\n  columns: 1,\n  "unclosed,\n)'],
      ["unclosed paren", "#table(\n  columns: 1,\n  [a],\n"],
      ["unclosed backtick", "#table(\n  columns: 1,\n  [`unclosed],\n)"],
      ["identifier prefix mismatch", "#tablex(\n  columns: 1,\n  [a],\n)"],
    ];
    for (const [label, src] of cases) {
      expect(parseSimpleTable(src), label).toBeNull();
    }
  });

  it("parses omitted columns (default 1), horizontal stroke with trailing comma, string escapes, tab indent, and CRLF", () => {
    const omittedCols = "#table(\n  [solo],\n)";
    const parsedOmitted = parseSimpleTable(omittedCols);
    expect(parsedOmitted).not.toBeNull();
    expect(parsedOmitted!.cols).toBe(1);
    expect(parsedOmitted!.rows).toEqual([[{ kind: "content", text: "solo" }]]);

    const crlf = [
      "\t#table(",
      "\t  columns: (auto, 20%, 10mm, 12pt, 1in, 2em),",
      "\t  stroke: (x: none,),",
      '\t  "line1\\nline2\\t\\u{105}", [b], [c], [d], [e], [f],',
      "\t)",
    ].join("\r\n");
    const parsedCrlf = parseSimpleTable(crlf);
    expect(parsedCrlf).not.toBeNull();
    expect(parsedCrlf!.indent).toBe("\t");
    expect(parsedCrlf!.cols).toBe(6);
    expect(parsedCrlf!.border).toBe("horizontal");
    expect(parsedCrlf!.customStroke).toBeNull();
    expect(parsedCrlf!.rows[0]![0]).toEqual({
      kind: "string",
      text: "line1\nline2\tą",
    });
    expect(parseSimpleTable(serializeTable(parsedCrlf!))).not.toBeNull();
  });

  it("safely escapes arbitrary content and string cell values so serialize -> parse ALWAYS succeeds", () => {
    const base = parseSimpleTable('#table(\n  columns: 2,\n  [a], "b",\n)')!;
    const trickyInputs = [
      "",
      "*bold* _italic_ $x^2 + y^2$",
      "#text(fill: red)[balanced]",
      "[",
      "]",
      "[[",
      "]]",
      "[[[",
      "]]]",
      "a[b",
      "a]b",
      "][",
      "a[[b]",
      "a[b]]",
      "\\",
      "\\\\",
      "\\\\\\",
      "\\\\\\\\",
      "a\\",
      "a\\\\",
      "a\\\\\\",
      "a[\\",
      "a]\\",
      'quote "inside" content',
      '\\"escaped\\" quotes',
      "$sum_(k=1)^n alpha_k / 2$",
      "zażółć gęślą jaźń ŻÓŁĆ",
      "<script>alert(1)</script>",
      "<img src=x onerror=alert(1)>",
      "a // comment",
      "a /// triple slash",
      "a //* slash slash star",
      "http://///",
      "a /* block */",
      "a /*/* nested",
      "https://typst.app/docs",
      "raw `code` ok",
      "unclosed ` backtick",
      "double ``backtick` mix",
      "line1\n\nline2",
      "crlf1\r\n\r\ncrlf2",
    ];

    for (const sample of trickyInputs) {
      const withContent = updateTableCell(base, 0, 0, sample);
      const serializedContent = serializeTable(withContent);
      const reparsedContent = parseSimpleTable(serializedContent);
      expect(
        reparsedContent,
        `content: ${JSON.stringify(sample)}`,
      ).not.toBeNull();

      const withString = updateTableCell(base, 0, 1, sample);
      const serializedString = serializeTable(withString);
      const reparsedString = parseSimpleTable(serializedString);
      expect(
        reparsedString,
        `string: ${JSON.stringify(sample)}`,
      ).not.toBeNull();
      expect(reparsedString!.rows[0]![1]!.text).toBe(sample);
    }

    // Balanced markup inside content cells is preserved untouched.
    const preserved = updateTableCell(base, 0, 0, "#text(fill: red)[hi]");
    expect(serializeTable(preserved)).toContain("[#text(fill: red)[hi]]");

    // Non-identifier boundary check for http:// / https:// skips vs escaped comment slashes.
    for (const prefixedUrl of [
      "xhttp://example.com",
      "foo_https://example.com",
    ]) {
      const updated = updateTableCell(base, 0, 0, prefixedUrl);
      const serialized = serializeTable(updated);
      expect(serialized).toContain("\\//");
      expect(parseSimpleTable(serialized)?.rows[0]![0]!.text).toBe(
        prefixedUrl.replace("//", "\\//"),
      );
    }
    for (const boundedUrl of ["(https://example.com)", "see http://a.b"]) {
      const updated = updateTableCell(base, 0, 0, boundedUrl);
      const serialized = serializeTable(updated);
      expect(serialized).not.toContain("\\//");
      expect(parseSimpleTable(serialized)?.rows[0]![0]!.text).toBe(boundedUrl);
    }
  });

  it("supports row/col add/remove with clamping, header toggle with zero lost text, and border changes", () => {
    let tbl = parseSimpleTable(
      "#table(\n  columns: (1fr, 2fr),\n  stroke: 1pt + blue,\n  table.header([*H1*], [*H2*]),\n  [a], [b],\n)",
    )!;

    // Add & remove rows.
    tbl = addTableRow(tbl);
    expect(tableTotalRows(tbl)).toBe(3);
    tbl = removeTableRow(tbl);
    expect(tableTotalRows(tbl)).toBe(2);
    tbl = removeTableRow(tbl);
    expect(tableTotalRows(tbl)).toBe(1);
    // Clamped at 1 total row (cannot remove header when no body rows left).
    tbl = removeTableRow(tbl);
    expect(tableTotalRows(tbl)).toBe(1);

    // Toggle header demotes header to body row 0 with zero lost text.
    tbl = toggleTableHeader(tbl);
    expect(tbl.header).toBeNull();
    expect(tbl.rows).toEqual([
      [
        { kind: "content", text: "*H1*" },
        { kind: "content", text: "*H2*" },
      ],
    ]);

    // Toggle header promotes row 0 back into header with zero lost text.
    tbl = toggleTableHeader(tbl);
    expect(tbl.header).toEqual([
      { kind: "content", text: "*H1*" },
      { kind: "content", text: "*H2*" },
    ]);

    // Add & remove columns.
    tbl = addTableCol(tbl);
    expect(tbl.cols).toBe(3);
    expect(tbl.columnSpecs).toEqual(["1fr", "2fr", "2fr"]);
    tbl = removeTableCol(tbl);
    tbl = removeTableCol(tbl);
    expect(tbl.cols).toBe(1);
    expect(tbl.columnSpecs).toEqual(["1fr"]);
    // Clamped at 1 col.
    tbl = removeTableCol(tbl);
    expect(tbl.cols).toBe(1);

    // Changing border style clears customStroke.
    expect(tbl.customStroke).toBe("1pt + blue");
    tbl = setTableBorder(tbl, "horizontal");
    expect(tbl.border).toBe("horizontal");
    expect(tbl.customStroke).toBeNull();
    expect(serializeTable(tbl)).toContain("stroke: (x: none),");

    tbl = setTableBorder(tbl, "none");
    expect(serializeTable(tbl)).toContain("stroke: none,");

    tbl = setTableBorder(tbl, "grid");
    expect(serializeTable(tbl)).not.toContain("stroke:");

    // Clamp at 40 rows and 12 cols.
    let maxed = tbl;
    for (let i = 0; i < 45; i += 1) maxed = addTableRow(maxed);
    for (let i = 0; i < 20; i += 1) maxed = addTableCol(maxed);
    expect(tableTotalRows(maxed)).toBe(TABLE_MAX_ROWS);
    expect(maxed.cols).toBe(TABLE_MAX_COLS);
  });
});
