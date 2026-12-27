import subprocess, sys
ROOT = "<task worktree>"
B = [
 ("repeated hyphen", "page_map.rs", [("run.origin = Origin::Generated;\n                continue;", "continue;")], "a_hyphen_repeated_at"),
 ("break with no space", "page_map.rs", [("let Some(near) = near else {\n            return self", "let near = Option::<&PagePlace>::None.filter(|_| near.is_some());\n        let Some(near) = near else {\n            return self")], "up_goes_on_through"),
 ("footnote", "page_map.rs", [("self.syntax().footnoted(range.start, offset)", "false")], "beside_a_footnote"),
 ("picture", "page_map.rs", [("if let Some((_, page, picture)) = last {", "if let Some((_, page, picture)) = last.filter(|_| false) {")], "beside_a_picture"),
 ("shape", "page_map.rs", [("\"rect\" | \"square\" | \"circle\" | \"ellipse\" | \"line\"", "\"rect\" | \"square\" | \"circle\" | \"ellipse\"")], "before_a_rule"),
 ("blank column", "page_map.rs", [("if later {", "if false && later {")], "a_blank_line_starts"),
 ("centred move", "page_map.rs", [("|| run == Some(runs[at])", "|| false")], "meet_a_centred_line"),
 ("no lines", "page_map.rs", [("                return Some(self.text().len());\n            }\n            if lines.is_empty() {", "                if lines.is_empty() {\n                    return None;\n                }\n                return Some(self.text().len());\n            }\n            if lines.is_empty() {")], "with_no_lines"),
 ("lowest line", "page_map.rs", [("(a.0, a.1.baseline).partial_cmp(&(b.0, b.1.baseline))", "a.1.first.partial_cmp(&b.1.first)")], "takes_the_lowest_line"),
 ("url", "page_map.rs", [("SyntaxKind::Text | SyntaxKind::MathText | SyntaxKind::Link\n", "SyntaxKind::Text | SyntaxKind::MathText\n")], "inside_a_bare_url"),
 ("long line", "page_map.rs", [("self.cut |= under && drawn.is_none();", "")], "too_long_for_its"),
 ("definition break", "page_map.rs", [("thing.note.as_ref().filter(|_| thing.placed)", "thing.note.as_ref()"), (".written\n            .zip", ".reached\n            .zip")], "words_from_a_definition"),
 ("heading number", "page_map.rs", [(".filter(|node| !node.marker)?", "?")], "half_of_a_heading_number"),
 ("two breaks", "page_map.rs", [("(last.page + breaks.len())", "(last.page + 1)")], "after_two_page_breaks"),
 ("ligature", "page_map.rs", [("if inner.is_empty() {\n            return", "if true {\n            return")], "inside_a_ligature"),
 ("empty line Home", "page_map.rs", [("own.map(|at| &lines[at])", "current.map(|at| &lines[at])")], "stay_on_an_empty_line"),
 ("sorted ranges", "page_map.rs", [("merge(&mut syntax.moved);", "")], "sorted_and_apart"),
 ("marker budget", "page_map.rs", [("*left -= 1;\n            if !numbered", "if !numbered")], "charged_to_the_budget"),
 ("name stops", "page_map.rs", [(".filter(|_| run.text)\n                .map(ligature)", ".map(ligature)")], "a_name_that_draws"),
 ("curve budget", "page_map.rs", [("curve.0.len() > MAX_SEGMENTS || !charge(curve.0.len())", "curve.0.len() > MAX_SEGMENTS")], "testing_a_curve"),
 ("work", "page_map.rs", [("> self.work {", "> usize::MAX - 1 {")], "asks_too_much_work"),
 ("walk budget", "page_map.rs", [("if self.sheets().get(page)?.cut {", "if false && self.sheets().get(page)?.cut {")], "past_the_walk_budget"),
 ("segments", "page_map.rs", [("curve.0.len() > MAX_SEGMENTS ||", "curve.0.len() > usize::MAX - 1 ||")], "too_many_segments"),
 ("end of note", "page_map.rs", [("if self.sheets().get(page)?.cut {", "if self.sheets().get(page)?.cut || self.clickable(page).is_empty() && !self.text().is_empty() {")], "answers_the_end_of_the_note"),
 ("sweep: footnote entry", "page_map.rs", [("let entry = syntax.footnoted(range.start, usize::MAX);", "let entry = false;")], "whole_lecture"),
 ("same picture", "page_pixels.rs", [("(kept.hash == hash\n", "(false\n")], "drawn_again_from"),
 ("closed lookup", "typst_engine.rs", [(".filter(|now| Arc::ptr_eq(now, &shown))", ".or_else(|| Some(shown.clone()))")], "closed_while_it_ran"),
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
