import subprocess, sys
ROOT = "<task worktree>"
B = [
 ("p6 no pages from start", "page_map.rs", [("let page = (before + self.syntax().pages_between(reached, offset)).min(pages - 1);", "let page = (before + usize::from(prev.is_some()) * self.syntax().pages_between(reached, offset)).min(pages - 1);")], "after_a_page_break_at_the_start"),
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
