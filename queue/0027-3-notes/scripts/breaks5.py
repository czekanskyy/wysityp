import subprocess, sys
ROOT = "<task worktree>"
B = [
 ("1 wrapped space", "page_map.rs", [("if !starting.is_empty() {", "if false {")], "right_over_a_soft_wrap"),
 ("2 later pages", "page_map.rs", [("if lines.is_empty() {\n                    return self.clickable", "if true {\n                    return self.clickable")], "stays_on_it_when_later"),
 ("3 equation run", "page_map.rs", [("if broken || (up && !one) {", "if broken || up {")], "after_an_equation_with_a_fraction"),
 ("4 column run", "page_map.rs", [("if broken || (up && !one) {", "if up && !one {")], "starts_at_the_same_height"),
 ("5 two breaks", "page_map.rs", [("next = None;\n        }", "}")], "between_two_page_breaks"),
 ("6 footnote drawing", "page_map.rs", [("|| self.syntax().footnoted(own.start, offset)", "")], "drawing_in_a_footnote"),
 ("7 spaces", "page_map.rs", [("gap.len() as f64 * SPACE * size", "0.0")], "spaces_after_a_picture"),
 ("8 footnote hyphen", "page_map.rs", [("&mut footnote\n", "&mut body\n")], "not_taken_for_a_repeated"),
 ("9 lone hyphen", "page_map.rs", [("&& met.range.is_empty()", "")], "lone_hyphen"),
 ("10 block", "page_map.rs", [("within.unwrap_or_else", "None::<f64>.unwrap_or_else")], "indented_block"),
 ("11 counted once", "page_map.rs", [(".entry((range.start, range.end))", ".entry((range.start, self.counted.load(std::sync::atomic::Ordering::Relaxed)))")], "counted_once"),
 ("12 body size", "page_map.rs", [("max_by_key(|&(size, count)| (count, size))", "max_by_key(|&(size, _)| size)")], "commonest_size"),
 ("13 columns target", "page_map.rs", [("target.leaf_text() == \"page\"", "true"), ("_ => None,\n                        };", "_ => rule.children().next(),\n                        };")], "as_a_target_makes"),
 ("15 drawings work", "page_map.rs", [("sheet.letters.len() + sheet.pictures.len()", "sheet.letters.len()")], "drawings_count"),
 ("sweep: stands not kept", "page_map.rs", [("line.bounds.left > stands + 1.0 || line.bounds.right < stands - 1.0", "line.bounds.left > x + 1.0 || line.bounds.right < x - 1.0")], "whole_lecture"),
 ("sweep: kept place", "page_map.rs", [("if left && self.syntax().columned {", "if false && left {")], "whole_lecture"),
 ("sweep: column by break", "page_map.rs", [("(broken || line.baseline", "(line.baseline")], "whole_lecture"),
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
