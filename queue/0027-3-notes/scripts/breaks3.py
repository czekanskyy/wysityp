import subprocess, sys
ROOT = "<task worktree>"
B = [
 ("shape", "page_map.rs", [("\"rect\" | \"square\" | \"circle\" | \"ellipse\" | \"line\"", "\"rect\" | \"square\" | \"circle\" | \"ellipse\"")], "before_a_rule"),
 ("walk budget", "page_map.rs", [("if self.sheets().get(page)?.cut {", "if false && self.sheets().get(page)?.cut {")], "past_the_walk_budget"),
 ("lowest line", "page_map.rs", [("(a.0, a.1.baseline)\n                    .partial_cmp(&(b.0, b.1.baseline))", "a.1.first\n                    .partial_cmp(&b.1.first)")], "takes_the_lowest_line"),
 ("same picture", "page_pixels.rs", [("(kept.hash == hash || ", "(")], "drawn_again_from"),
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
