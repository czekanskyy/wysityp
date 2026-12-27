import subprocess, sys
ROOT = "<task worktree>"
B = [
 ("p1 expected not held to covered", "page_map.rs", [(".filter(|_| expected >= drawn.covered)", "")], "after_a_show_rule"),
 ("p1 no second drawing", "page_map.rs", [(".or_else(|| self.search(start, end, core));", ";")], "a_heading_with_a_match"),
 ("p1 no search", "page_map.rs", [(".or_else(|| self.search(drawn.covered, end, core))\n", "\n")], "a_click_far_into_a_very_long"),
 ("p1 case kept", "page_map.rs", [("c.to_uppercase().flat_map(char::to_lowercase)", "std::iter::once(c)")], "recased_text_answers_the_letter"),
 ("p2 no call", "page_map.rs", [("noted && inside(&mine, start) || drawn_between", "drawn_between")], "a_blank_line_after_a_call"),
 ("p2 no window", "page_map.rs", [("|| drawn_between((page, index)))", ")")], "a_blank_line_after_an_outline"),
 ("p2 next not left out", "page_map.rs", [("&& !later\n", "\n")], "whole_lecture"),
 ("p3 no spaces", "page_map.rs", [("if !gap.contains('\\n') {", "if false {")], "a_space_after_a_closing_marker"),
 ("p4 read at start", "page_map.rs", [("next: 0,\n", "next: 0 * {\n                #[cfg(test)]\n                SPANS_READ.set(SPANS_READ.get() + 500);\n                1\n            },\n")], "a_list_reads_an_item"),
 ("5.1 no columned gate", "page_map.rs", [("stood.filter(|_| self.syntax().columned)", "stood")], "down_at_the_end_of_a_table"),
 ("5.2 run only", "page_map.rs", [("apart && run != Some(runs[at])", "run != Some(runs[at]) || apart && false")], "uneven_table_in_columns"),
 ("5.3 tops", "page_map.rs", [("place.y + below) < (from.page, baseline - 2.0)", "place.y + below * 0.0) < (from.page, from.y - 2.0)")], "small_word_before_a_big"),
 ("5.4 no top", "page_map.rs", [("top.unwrap_or(margin) + ASCENDER", "margin + ASCENDER + 0.0 * top.unwrap_or(0.0)")], "an_empty_note_starts_at"),
 ("5.5 columns", "page_map.rs", [("first.leaf_text() == \"columns\"", "first.leaf_text() == \"column\"")], "a_show_rule_with_columns"),
 ("5.6 never closes", "page_map.rs", [("None => close(&mut open, rects),", "None => {}")], "leaves_out_the_words"),
 ("5.6 whole ligature", "page_map.rs", [("if inner.is_empty() {\n                        return (bounds.left", "if true {\n                        return (bounds.left")], "inside_a_ligature_takes"),
 ("5.7 capped", "page_map.rs", [("(last as usize).saturating_add(1).min(count)", "(last as usize).saturating_add(1).min(count).min(32)")], "all_the_pages_asked"),
 ("5.8 no held line", "page_map.rs", [("if let Some(line) = held {", "if let Some(line) = held.filter(|_| false) {")], "home_works_after"),
 ("table cell is a column", "page_map.rs", [("&& !cell(current, line)", "")], "down_under_a_table_of"),
 ("closing line", "page_map.rs", [("if !closed.is_empty() {", "if false {")], "closing_line_of_a_block"),
]
for name, f, pairs, flt in B:
    p = f"{ROOT}/src-tauri/src/{f}"
    orig = open(p, "rb").read()
    s = orig.decode("utf-8").replace("\r\n", "\n")
    missing = [a for a, _ in pairs if a not in s]
    if missing:
        print(name, "NOMATCH", missing); continue
    for a, b in pairs:
        s = s.replace(a, b)
    open(p, "wb").write(s.encode("utf-8"))
    try:
        args = ["cargo", "test", "--locked", "--manifest-path", f"{ROOT}/src-tauri/Cargo.toml", "--lib"]
        args.append(flt.split()[-1])
        r = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace")
        out = r.stdout
        failed = [l for l in out.splitlines() if l.endswith("FAILED") and l.startswith("test ")]
        summary = [l for l in out.splitlines() if l.startswith("test result")]
        print(name, "RED" if failed else ("COMPILE" if r.returncode and not summary else "SURVIVED"), [l.split()[1] for l in failed], summary[:1] if not failed else "", flush=True)
        if r.returncode and not summary: print(r.stderr[-1500:])
    finally:
        open(p, "wb").write(orig)
