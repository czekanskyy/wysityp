import subprocess, sys
ROOT = "<task worktree>"
B = [
 ("p1 spaces read", "page_map.rs", [("if run.gap || !run.text {", "if !run.text && !run.gap {")], "white_space_is_told"),
 ("p2 always crossed", "page_map.rs", [("run != Some(runs[at])));", "true));")], "down_in_one_column_of"),
 ("p3 lines only", "page_map.rs", [("sheet.letters.iter().all(|l| sheet.run(l).furniture)", "self.lines(page).iter().all(|line| line.furniture)")], "a_click_under_the_text_stays_when"),
 ("p4 overlap always", "page_map.rs", [("&& (!columned\n", "&& (false\n")], "a_blank_line_after_an_equation"),
 ("p5 current only", "page_map.rs", [("let other_column = stood.map", "let other_column = current.map(|_| 0).and(stood).map")], "down_from_a_blank_line_before"),
 ("p6 no pages from start", "page_map.rs", [("if prev.is_none() || page > before || apart {", "if page > before {")], "after_a_page_break_at_the_start"),
 ("p6 first line always", "page_map.rs", [("return Some((self.top_left(page, blank), None));", "return Some((self.top_left(page, 0 * blank), None));")], "two_blank_lines_between"),
 ("p6 colbreak a page", "page_map.rs", [("self.breaks_between(from, to).len() - end.saturating_sub(start)", "self.breaks_between(from, to).len() - 0 * end.saturating_sub(start)")], "between_a_column_break"),
 ("fraction same run", "page_map.rs", [("&& !same(line)", "")], "down_from_the_denominator"),
 ("centred same run", "page_map.rs", [("&& !same(line)", "")], "down_at_the_end_under"),
 ("footnote higher", "page_map.rs", [("if !up && place.is_some_and(higher) {", "if false && place.is_some_and(higher) {")], "down_from_the_last_footnote"),
 ("matrix: x lost", "page_map.rs", [("if crossed && other == page && self.syntax().columned {", "if other == page {")], "some_pairs_of_fragments"),
 ("matrix: two blanks", "page_map.rs", [("let step = f64::from(nth as u32 + 1);", "let step = f64::from(nth.min(0) as u32 + 1);")], "some_pairs_of_fragments"),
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
