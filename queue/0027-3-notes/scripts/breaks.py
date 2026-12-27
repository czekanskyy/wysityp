import subprocess, sys
ROOT = "<task worktree>"
B = [
 ("heading number", "page_map.rs", [("run.origin = Origin::Generated;", "")], "a_heading_number_is_on"),
 ("small line", "page_map.rs", [("line.size.min(size)\n", "line.size.max(size)\n")], "a_small_line_under"),
 ("pushed apart", "page_map.rs", [("thing.bounds.right >= line.bounds.left - size && !broken", "thing.bounds.right >= line.bounds.left - size && thing.bounds.left <= line.bounds.right + size && !broken")], "a_line_pushed_apart"),
 ("nearest click", "page_map.rs", [("(above * UPRIGHT).hypot(aside)", "above")], "a_click_on_nothing_takes"),
 ("walk budget", "page_map.rs", [("take(self.left)", "take(usize::MAX)")], "past_the_walk_budget"),
 ("segments", "page_map.rs", [("curve.0.len() > MAX_SEGMENTS", "curve.0.len() > usize::MAX - 1")], "too_many_segments"),
 ("failed try count", "page_pixels.rs", [("self.count(buffers, true);\n                }", "let _ = buffers;\n                }")], "each_failed_try_is_counted"),
 ("failed try pixels", "page_pixels.rs", [("*answer += pixel_count(page, density);\n", ""), ("Some((width, height, rgba)) => {\n", "Some((width, height, rgba)) => {\n*answer += pixel_count(page, density);\n")], "pixels_of_failed_tries"),
 ("no dedupe", "page_pixels.rs", [("if before.contains(&density) {", "if false {")], "tried_once"),
 ("no remembered try", "page_pixels.rs", [("std::iter::once(first).chain(others)", "std::iter::once(0).chain((1..TRIES.len()).filter(|_| first < 9))"), ("filter(|&part| part != first)", "filter(|&part| part != 0)")], "drawn_again_from"),
 ("tile reason", "page_pixels.rs", [("rendered |= refused == Refused::Nothing;", "rendered |= false && refused == Refused::Nothing;")], "tile_under_one_pixel"),
 ("BOM", "page_map.rs", [("offset.saturating_add(self.0)", "offset")], "byte_order_mark"),
 ("folder case", "typst_engine.rs", [("forward.to_ascii_lowercase()", "forward.clone()")], "a_folder_is_closed_whatever"),
 ("late typeset", "typst_engine.rs", [("return Err(AppError::StaleRevision);\n        }\n        result.timings", "}\n        result.timings")], "lib closed"),
 ("poisoned lock", "commands.rs", [("forget_relative());\n    let gated", "forget_relative());\n    let forgot = Ok::<(), String>(forgot?);\n    let gated")], "poisoned_baseline_lock"),
 ("range bound", "page_map.rs", [("if ranges.len() > MAX_RANGES {", "if ranges.len() > usize::MAX - 1 {")], "too_many_ranges"),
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
