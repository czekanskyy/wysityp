---
name: release
description: Releases this Tauri desktop app (version bump, notes, a tag that starts the release workflow, a draft GitHub release with the Windows installer). Use when a version is ready to ship; the user publishes the draft.
argument-hint: "<version>"
disable-model-invocation: true
---

# Release the desktop app

Version: $ARGUMENTS

The release workflow (`.github/workflows/release.yml`, below) builds the Windows NSIS installer and
uploads it into a draft GitHub release. This skill prepares the version and starts the workflow; the
user reads the draft and publishes it. It never publishes a release, never prints or writes a secret,
and never builds a bundle by hand.

The workflow file does not exist yet. The first release adds it, as its own pull request (a change
to the release workflow is T3), before anything below.

## 1. Preconditions, in order; stop at the first that fails

1. `git fetch --tags`; the version is new and a plain `MAJOR.MINOR.PATCH` (no prerelease part: the
   workflow marks every draft as a full release), higher than the last `app-v*` tag
   (`git tag --list 'app-v*' --sort=-v:refname`).
2. A clean tree, and `.github/workflows/release.yml` is on `origin/main`.

## 2. Prepare the version

1. On a `chore/` branch from `main`, set the version in `src-tauri/tauri.conf.json`,
   `src-tauri/Cargo.toml` and `package.json` (all three the same), and run `cargo check` in
   `src-tauri/` so `Cargo.lock` takes it (`--locked` fails until it does).
2. Write the release notes (`CHANGELOG.md`, newest first): what changed for the user, not commit
   titles.
3. Open a pull request into `main` (gate, review). The user merges it.

## 3. Tag the tested tip

1. `git fetch`, then `<tip>` = `git rev-parse origin/main`. The three files at `<tip>` hold the
   version (`git show <tip>:src-tauri/tauri.conf.json` and the others); otherwise stop: the bump has
   not reached `main` yet.
2. `<tip>` is tested: the gate status (`gate.statusContext` in `.claude/workflow.json`, `local-gate`
   by default) is `success` on `<tip>` itself, or on the head of the pull request merged as
   `<tip>` (the entry of `gh api repos/{owner}/{repo}/commits/<tip>/pulls` whose `merge_commit_sha` is
   `<tip>`) when both have the same tree (`git rev-parse <tip>^{tree}` and `<head>^{tree}`): a
   squash merge of a head that held the target branch keeps its tree. Read the status with
   `gh api repos/{owner}/{repo}/commits/<tip>/status` (`gh` fills in `{owner}` and `{repo}`); any
   tier's `success` counts, and the report names the tier from its description. Neither: stop and
   say the gate is owed on `<tip>`: the developer runs superflow's `gate.mjs --tier T3 --post-status`
   on a checkout of it. Never run the gate here.
3. `git tag app-v<version> <tip>`, then `git push origin app-v<version>`: the push starts the
   workflow, which builds that tag into a draft release.

## 4. The workflow

Every action is pinned by commit SHA, with the tag or branch it matches in a comment: a tag can
move, a SHA cannot. Bump one only to a SHA you checked against the action's release, and update the
comment. The Bun version matches the one in `.github/workflows/ci.yml`. The app has no updater and no
code signing; adding either changes this workflow and is T3.

```yaml
name: release
on:
  push:
    tags: ['app-v*']

jobs:
  release:
    permissions:
      contents: write
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0
        with:
          bun-version: 1.4.4
      # Pinned to a commit of its master branch, so the toolchain is named here.
      - uses: dtolnay/rust-toolchain@d915a31d3cb64096b97269d1c7dd6373c82e7d31 # master, 2026-12-10
        with:
          toolchain: stable
      - name: Frontend dependencies
        run: bun install --frozen-lockfile
      - uses: tauri-apps/tauri-action@1deb371b0cd8bd54025b384f1cd735e725c4060f # action-v1.0.0
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        with:
          tagName: app-v__VERSION__
          releaseName: 'WYSITyp v__VERSION__'
          releaseBody: 'See CHANGELOG.md.'
          releaseDraft: true
          prerelease: false
```

## 5. Check the draft

When the job is green (`gh run watch`, `gh run view <id> --json jobs`): the draft release holds the
NSIS installer (`.exe`). Report what is there and what is missing; the user publishes it. A failed
job: report its log lines; never rerun with changed secrets or settings.

## 6. Report

```
Version: <version>   Tag: app-v<version>   Gate: <tier> on <short sha>   Run: <url>
Draft release: <url>   Bundle: <installer file | missing>
Next: the user reads and publishes the draft.
```
