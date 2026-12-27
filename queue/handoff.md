# Handoff: spec 0027, task 3 (Rust side of the typeset page)

Saved 2026-12-27. Written so that the work can go on from another machine with only this repository.
This file and `queue/0027-3-notes/` live on the branch `chore/0027-3-handoff` only. Never merge that branch and
never bring `queue/` into the feature branch. Delete it once the pull request of task 3 is merged.

## Start on a new machine

```sh
git clone https://github.com/czekanskyy/wysityp.git
cd wysityp
git switch chore/0027-3-handoff      # read queue/ here
git worktree add ../wysityp-0027-3 feat/typeset-page-rust-side      # work, build and gate here
cd ../wysityp-0027-3
bun install
```

Needed: the superflow plugin 1.0.5 (pinned in `.claude/settings.json`), bun, the Rust toolchain with `rustfmt` and
`clippy`, `gh` logged in, the Codex CLI logged in. The first Rust build starts from nothing.

The earlier subagents do not exist there: start a new `superflow:implementer` and new reviewers, and give them the
notes. In the notes, `<task worktree>`, `<plugin root>`, `<scratchpad>` and `<home>` stand for folders of the old
machine. The scripts need those paths filled in.

## Where it stands

- Branch `feat/typeset-page-rust-side`, head `feaa6e6`, pushed. `origin/main` was `a3bb149`. No PR yet.
- The fixes of `0027-3-notes/fixes-round5.md` are committed: 22 commits, `3ff206b` to `feaa6e6`, only `page_map.rs`.
  The implementer was stopped before its report; its test runs are in `reports/implementer-round5-runs.md`.
- Checks the implementer ran on `feaa6e6`: 572 Rust tests passed, 3 ignored; Vitest 1500 passed; fmt, clippy,
  check, lint and format:check passed; the spike: 27 tests passed, clippy passed.
- Not run on `feaa6e6`: the gate (last green one is `3e819dd`), a review, the release timing, the proof.
- The matrix test (`#[ignore]`, 2088 notes, about 13 min in debug) last gave 301 broken rules (`mx6.txt`), 130 of
  them from quotes. Two exemptions were added after that run (`2623d22`) and it was not run again.

## What the user decided

- Fix every important and cheap finding without asking, then the gate and a review of the fixes only, at most twice
  more. This is the first of the two. After that open the PR in any case and list in it what is left.
- Only task 3. Tasks 4 to 10 of spec 0027 are frozen (D2 of spec 0028).
- The agent never merges and never pushes `main`: bring the PR to a green gate and CI, then give the user the link
  and `gh pr merge <n> --squash --match-head-commit <sha>`, with no `--delete-branch`.
- Talk to the user in Polish. Documents, commits and the PR are in English, with no tool attribution and no em-dash.
- Logic stays in modules with no Tauri in them; `commands.rs` holds thin commands. `src/bindings.ts` is generated.
- Never touch the real app data (`app.wysityp`).
- `spikes/slint-gate/` includes six files of `src-tauri/src/` by `#[path]`. After a change to `error.rs`,
  `packages.rs`, `page_guard.rs`, `page_map.rs`, `page_pixels.rs` or `typst_engine.rs` run there
  `cargo test --locked` and `cargo clippy --all-targets --locked -- -D warnings`. Only the smallest edit it needs to
  build is allowed there, and none in `gate.md`. PR #28 works in that folder. If it merges first, rebase and repeat
  the gate and the proof.

## Next steps

1. Rebase if `origin/main` moved past `a3bb149`, then repeat the spike checks.
2. Run the matrix once: `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib every_pair_of_fragments
   -- --ignored --nocapture`. Sort what is left into faults and known limits.
3. In the task worktree run the gate: `node "<plugin root>/scripts/gate.mjs" --tier T2 --base origin/main
   --post-status`. Then the release timing: `cargo test --release --locked --manifest-path src-tauri/Cargo.toml
   --lib typeset_latency_on -- --ignored --nocapture`.
4. Review `3e819dd..HEAD`: page map, security and Codex (model `astra`, effort high). Fix what is important, at most
   one more round. Review worktrees need a file `.agent-scope`, kept out of git by a line in `.git/info/exclude`.
5. `superflow:prove` with `docs/specs/0027-typeset-page-editing.md 3`: criteria 16, 17, 18, 19, 20, 22, 25, 34, 35,
   44, and that a page the renderer refuses is shown or says why. Then the PR, `link_pull_request`, `prove` again
   with the PR number, and green CI.
6. Change the spec only if behaviour changed. Every new commit needs a new gate.
7. The final report in Polish, in the superflow format. Weekly usage could not be read: write "usage unreadable".

## For the pull request

Title: `feat: finish the Rust side of the typeset page`. Sections: "What this does", "Why", "How", "Checks",
"Notes for the reviewer", then "Proof". Base the text on `description-r5.md` (assumptions, known limits) and
`draft-description.md` (first red runs, table of breaks).

Review history, with the reports in `0027-3-notes/reports/`. Codex worked in every round after the first, so the
PR is not "single-family".

| Round | Head | Result | Fixed in |
| --- | --- | --- | --- |
| 1 | `b71bc37` | changes; Codex was out of credits | up to `87a3d5c` |
| 2 | `87a3d5c` | engine approved; page map, security, Codex: changes | up to `0c592b8` |
| 3 | `0c592b8` | changes, 15 points | `253516e` to `e339ec0` |
| 3, narrow check | `9160efc` | 3 important, 5 small | up to `3e819dd` |
| 4, full (files `r5`) | `3e819dd` | engine: no code blocker; page map, security, Codex: changes | `3ff206b` to `feaa6e6` |

Release timing on the heavy fixture, caret median: `b71bc37` 16 to 20 ms, `87a3d5c` 3.0 to 3.4, `0c592b8` 4.0 to 4.8,
`9160efc` 4.1 to 5.9 (busy machine), `3e819dd` 3.8 to 4.0. At `3e819dd` the compile median is 25 to 28 ms and the
whole call 41 to 47.5 ms (p95 46 to 80).

Rejected findings, with evidence:

- Recursion of `index`: a debug Typst compile itself overflows a 2 MB stack at about 2,700 nested terms, before
  `index` runs.
- Retries against the pixel budget of an answer: at most four tries, evicted between tries, and an answer carries one
  picture per page. A page can be left for the next request.

Red runs: the first test commit `36a521c` gave 404 passed, 62 failed on assertions, 2 ignored. Flaws of the history:
the first test of `adf9ccf` still fails until `bab984c`, and `4be950b` has a wrong title. The PR is squashed.

Files outside the row of task 3: `error.rs` (`StaleRevision`, `TooManyRects`), `PagePrototype.svelte` (follows the
signatures), and the smallest edits in `spikes/slint-gate/src/caret.rs` and `spikes/slint-gate/src/page/worker.rs`.

Follow-ups, besides the known limits (check each against `feaa6e6` first):

- a page once drawn by a later density try keeps starting from it
- the prototype page sends `settled: true` for typing compiles
- pages are left out when retries use up the pixel budget (`fill()` in the prototype stops early)
- `render_note` diagnostics are shifted by 3 bytes for a note with a BOM (it was so before)
- the x of a blank line between a column break and a page break

## Prompt to resume

Continue `/superflow:build` for task 3 of `docs/specs/0027-typeset-page-editing.md`. Read `queue/handoff.md` and
`queue/0027-3-notes/` on the branch `chore/0027-3-handoff` first.
