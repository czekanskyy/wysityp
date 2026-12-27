import subprocess, sys
ROOT = "<task worktree>"
B = [
 ("empty item's turn", "page_map.rs", [("empties.next_if(|empty| empty.0 <= index)", "empties.next_if(|_| index == drawn)"), ("letter_of(empty, after)", "letter_of(empty, empty + after * 0)")], "takes_the_lowest_line"),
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
