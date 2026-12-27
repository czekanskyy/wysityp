import subprocess, sys
ROOT = "<task worktree>"
B = [
 ("p1 expected not held to covered", "page_map.rs", [(".filter(|_| expected >= drawn.covered)", "")], "matches_side_by_side"),
 ("p1 no search", "page_map.rs", [(".or_else(|| self.search(drawn.covered, end, core))\n", "\n")], "a_click_far_into_a_very_long"),
 ("5.1 no columned gate", "page_map.rs", [("stood.filter(|_| self.syntax().columned)", "stood")], "down_at_the_end_of_a_table"),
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
