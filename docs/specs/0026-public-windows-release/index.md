# 0026. Public Windows release

**Date**: 2026-12-12
**Status**: Proposed

## Summary

This spec turns WYSITyp into an app any student can download from a public GitHub release: a release workflow builds the per student NSIS installer from a version tag, attaches checksums and a signed update manifest, and leaves a draft release for the owner to publish. Updates use the Tauri updater behind two Rust commands, the check is off until the student turns it on or clicks a button, every update is verified against a public key compiled into the app, and every open note is saved before the installer runs. Notes stay safe because none ever lives in the install folder, the app copies its config files aside on the first launch of a new version, and the uninstaller moves drafts to Documents instead of deleting them. A bilingual guide written as a Typst note opens offline from inside the app and walks the student through a first lecture note, and an offline Licences dialog shows the MIT licence and every third party notice.

## Open questions for the owner

Every choice below was made overnight on the owner's behalf. Each one names what was chosen, the main alternative, and why. Anything that costs money or needs an account is listed here and is not assumed done.

1. **Code signing provider.** Chosen: ship the first public release unsigned, then apply to SignPath Foundation (free certificates for open source projects) and switch signing on through `bundle.windows.signCommand` once approved. Alternative: buy Certum Open Source Code Signing (about €69 a year, cloud key through SimplySign, harder to drive from CI) or a commercial OV certificate (about €150 to €300 a year). Why: SignPath costs nothing, signs from GitHub Actions, and its terms ask for a project that is already released, so an unsigned first release is a precondition anyway. Azure Artifact Signing is not an option for an individual in Poland (individual identities must be in the United States or Canada). Needs the owner: a SignPath application, MFA on every account involved, and a short code signing policy page in the README naming SignPath. Until then Windows SmartScreen shows "Windows protected your PC" on every new version.
2. **Update check default.** Chosen: off. A fresh install never contacts the network for updates; the student turns on "Check for updates when the app starts" in Settings › Prywatność, or clicks "Check now" in Settings › O programie. Alternative: ask once on first launch, or on by default. Why: the Privacy page promises the app works offline and collects nothing, and a check that is off until chosen keeps that promise with no small print.
3. **Updater signing key.** Chosen: one password protected minisign key pair made with `tauri signer generate`; the public key is committed in `tauri.conf.json`; the private key and its password live in the owner's password manager, an offline backup, and two GitHub Actions secrets. Alternative: none that avoids the risk. Why: a lost private key means no installed copy can ever update again, so the owner must create it, back it up twice, and add the secrets. No release with updater artifacts can be built before that.
4. **Distribution channel and website.** Chosen: GitHub Releases on `github.com/czekanskyy/wysityp`, with the install guide in `README.md` and `README.pl.md`. No domain, no website. Alternative: a domain with a small landing page (yearly cost). Why: free, already the project's home, and `releases/latest/download/latest.json` gives a stable update URL without a server.
5. **winget.** Chosen: not in the first release; submit a manifest to `microsoft/winget-pkgs` after the first stable version, first by hand, later with `komac` from the release workflow. Alternative: submit from day one. Why: it needs a GitHub token with rights to open pull requests from the owner's account, and acceptance of an unsigned installer must be checked at submission time.
6. **Microsoft Store.** Chosen: deferred. Individual Partner Center registration has been free since September 2025, but the Store requires an EXE or MSI installer to be signed with a certificate from a trusted authority, so it waits on question 1. Alternative: an MSIX package, which the Store signs itself. Why: Tauri does not build MSIX, and an MSIX install changes where the app and its data live.
7. **First public version number.** Chosen: `1.0.0`, preceded by `1.0.0-beta.N` prereleases for testers. Alternative: start public life at `0.x`. Why: the feature list is complete enough that `1.0.0` tells students it is ready for real notes, and SemVer prereleases give a clean path to it.
8. **ARM64 build.** Chosen: x64 only. Alternative: also build `aarch64-pc-windows-msvc`. Why: it doubles release build time and nobody on the project can test on ARM hardware yet; x64 runs under emulation on Windows 11 ARM.
9. **WebView2 install mode.** Chosen: Tauri's default `downloadBootstrapper` (no extra size). Alternative: `embedBootstrapper` (about 1.8 MB more) or `offlineInstaller` (about 127 MB more) for machines with no internet during install. Why: WebView2 ships with Windows 11 and every supported Windows 10, so the bootstrapper almost never runs.
10. **Drafts when uninstalling.** Chosen: keep the drafts folder where it is (`%APPDATA%\app.wysityp\drafts`, spec 0007) and add an uninstaller hook that moves any drafts to `Documents\WYSITyp drafts` before the student's "Delete app data" choice removes the app data folder. Alternative: move the default drafts folder to `Documents\WYSITyp` for everyone, which changes spec 0007 and needs a move on first launch. Why: smaller change, and only drafts are at risk because every other note lives where the student put it.
11. **Changelog language.** Chosen: `CHANGELOG.md` in English (developer facing); each GitHub release body carries a `## Polski` and a `## English` section, and the in app update dialog shows the section for the app language. Alternative: a bilingual changelog file. Why: one source per audience, and students see notes in their own language where it matters.
12. **Where students report problems.** Chosen: GitHub Issues, linked from the guide and Settings › O programie. Alternative: a contact email address. Why: no new account for the owner; the cost is that a student needs a GitHub account to report.
13. **Amending the network invariant.** Chosen: `AGENTS.md` and the Privacy page are updated to allow a second network use, the update check, only when the student turned it on or clicked "Check now". Alternative: no update check at all, students update by downloading by hand. Why: the scope asks for safe updates, and a check the student starts is the smallest change to the promise.

## Requirements

**User stories**:
- As a student who has never seen the project, I want to download one installer from a public page, run it without an administrator account, and open WYSITyp in my language.
- As a student, I want to learn the app from a guide that opens inside it, works offline, and walks me through my first lecture note in Polish or English.
- As a student, I want to choose whether the app looks for updates, and when it finds one, install it with one click knowing that no note of mine can be lost or changed.
- As a student, I want to see the app's licence and every third party licence without going online.
- As the maintainer, I want one tag push to build, check and stage a release, so that publishing is a review and a click.

**Acceptance criteria**:

- **AC-1 (Release workflow)**: Pushing a tag `vX.Y.Z` or `vX.Y.Z-pre.N` runs `.github/workflows/release.yml` on `windows-latest`. It fails before building when the tag is not `v` plus the version in `package.json`, or when `CHANGELOG.md` has no section for that version. It then runs every check from `ci.yml`, builds the x64 NSIS installer, and creates a draft GitHub release named `WYSITyp X.Y.Z` holding the installer, its `.sig` updater signature, `latest.json`, `SHA256SUMS.txt`, and the generated licence list. A tag with a `-` part is marked prerelease. Nothing is published without the owner clicking Publish.
- **AC-2 (Installer)**: The installer needs no administrator rights, installs to `%LOCALAPPDATA%\WYSITyp`, adds a Start menu entry and an entry in Settings › Apps, and shows Polish text on a Polish Windows and English otherwise. It never writes inside a notes folder, the drafts folder, or the config folder.
- **AC-3 (One version)**: `package.json` holds the version. `tauri.conf.json` reads it from there, `Cargo.toml` repeats it, and a Vitest test fails when the two files disagree. Settings › O programie shows that version.
- **AC-4 (Update check off by default)**: A new settings key `update_check` (boolean, default `false`) decides whether the app checks once per launch. With it off, and no click on "Check now", the app makes no network request other than a Typst package download.
- **AC-5 (What a check sends)**: A check is one HTTPS GET of `https://github.com/czekanskyy/wysityp/releases/latest/download/latest.json` (following GitHub's redirect). The URL carries no app version, no target, no identifier and no query. No cookie, no install ID, and no extra header is sent or stored. The User-Agent is the updater library's fixed string, which names the library and not the app version.
- **AC-6 (Startup and manual checks)**: With `update_check` on, Rust checks once, about ten seconds after launch, and only tells the page when a newer version exists; a failed startup check is logged and otherwise silent. "Check now" in Settings › O programie always works, whatever `update_check` says, and ends with one of three plain answers: up to date, version X is ready (with its notes), or the check failed (with the reason).
- **AC-7 (Install an update safely)**: "Install and restart" first runs the same save path as closing the window. If any open note cannot be saved (a disk conflict, a refused write, a failed save) the install stops, the note stays open, and the dialog says which note blocks it. Only then does Rust download the installer, verify it against the public key built into the app, and run it in passive mode with `/UPDATE`. A bad signature, a broken download, or no network leaves the installed app, its config and every note exactly as they were, and shows an error. After the install the app starts again by itself.
- **AC-8 (Notes untouched by install, update and uninstall)**: No note, draft, image, or `metadata.json` entry lives in the install folder. Installing, updating, or uninstalling never changes or deletes a file in an opened folder, a loose note, or a custom `drafts_dir`.
- **AC-9 (Config snapshot)**: On the first launch of a version different from `last_run_version`, Rust copies `settings.json`, `metadata.json`, and `dictionary.txt` (those that exist) to `{config}/backups/{previous version}/` before any other write to the config folder, keeps the three newest snapshot folders, then writes the running version to `last_run_version`. A failed snapshot is logged and does not stop the app.
- **AC-10 (Settings stay readable)**: A new version reads a settings file written by any earlier public version with no change to the file. Keys are never renamed or reused with a new meaning; a change of meaning gets a new key, with the old key read as a fallback. A fixture file from each public release is kept under `src-tauri/tests/fixtures/settings/` and parsed in a Rust test.
- **AC-11 (Uninstall keeps drafts)**: When the student ticks "Delete app data" in the uninstaller and the uninstall is not part of an update, any `.typ` files in `%APPDATA%\app.wysityp\drafts` (and their `.assets` folders) are moved to `Documents\WYSITyp drafts` (a numbered name when that folder exists) before the app data folder is removed. Without the tick, nothing is removed.
- **AC-12 (Guide in the app)**: A `Pierwsze kroki` / `Getting started` action, reachable from the command palette, the Welcome page, and Settings › O programie, opens the bundled guide in the app language as a draft named `pierwsze-kroki.typ` or `getting-started.typ`. If that draft already exists it opens the existing file instead of replacing it. The guide works offline, imports no Typst package, compiles with bundled fonts only, and teaches: opening a folder for a subject, a new note from the Lecture template, headings, lists, math, a table and an image, autosave and plain `.typ` files, PDF export, the palette, updates and privacy, and where to report a problem.
- **AC-13 (Install guide online)**: `README.md` (English) and `README.pl.md` (Polish) explain, for a student: where to download, what the SmartScreen warning means and how to pass it ("More info", then "Run anyway") while the app is unsigned, how to check `SHA256SUMS.txt`, how updates work, how to uninstall, and where notes, drafts and settings live.
- **AC-14 (Licences offline)**: A "Licences" / "Licencje" button in Settings › O programie opens a dialog showing `LICENSE`, `THIRD-PARTY-NOTICES.md`, and the generated licence list, all bundled with the installer and read by Rust, with no network use.
- **AC-15 (Complete notices)**: `THIRD-PARTY-NOTICES.md` covers Typst, every font the app or the Typst engine ships (Inter, JetBrains Mono, Libertinus Serif, New Computer Modern, New Computer Modern Math, DejaVu Sans Mono), both dictionaries, and `spellbook`. The release build generates the licence texts of every Rust crate and page package; it fails when a crate's licence is outside the accepted list.
- **AC-16 (Honest privacy text)**: The About updates row and the Privacy page say, in both languages, that the app contacts GitHub only to download a Typst package or to look for an update the student asked for, and what that request contains.
- **AC-17 (Rehearsed release)**: Before each stable release the owner installs the previous stable version in Windows Sandbox, writes notes and a draft, updates through the app, and confirms every note file is byte for byte unchanged, following `RELEASING.md`.

## Decision

**Chosen option**: GitHub Releases with a per student NSIS installer built by `tauri-apps/tauri-action` from a version tag into a draft release; an opt in, Rust owned update check with the Tauri updater plugin, a static `latest.json`, and minisign verification; note safety through a config snapshot, a settings compatibility rule, and an uninstaller hook that keeps drafts; an offline bilingual guide written as a Typst draft; bundled licence texts with a generated dependency list. Code signing, winget and the Microsoft Store are deferred to the open questions.

**Implementation skills**: `tauri-v2` (`local`, `.agents/skills/tauri-v2/`) · `svelte-core-bestpractices` (`local`, `.agents/skills/svelte-core-bestpractices/`) · `vitest` (`local`, `.agents/skills/vitest/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

### Settings keys

| Key | Type | Default | Written by | Check |
| --- | --- | --- | --- | --- |
| `update_check` | boolean | `false` | `set_setting` (Settings › Prywatność toggle) | Not a boolean: read as `false`, left on disk |
| `last_run_version` | string | absent | Rust at startup only, never through `set_setting` | Not a SemVer string: treated as absent, a snapshot is taken |

Both follow spec 0010: an illegal value is left on disk, every write keeps unknown keys.

### Files on the student's disk

| Path | Holds | Touched by install, update, uninstall |
| --- | --- | --- |
| `%LOCALAPPDATA%\WYSITyp\` | `wysityp.exe`, uninstaller, bundled resources (licence texts) | Replaced on install and update, removed on uninstall |
| `%APPDATA%\app.wysityp\` | `settings.json`, `metadata.json`, `dictionary.txt`, `wysityp.log`, `backups\`, `drafts\` | Never on install or update. Removed on uninstall only with "Delete app data" ticked, after drafts are moved (AC-11) |
| `%APPDATA%\app.wysityp\backups\{version}\` | Snapshot of the three config files from that version | Written by the app (AC-9), three newest kept |
| Opened folders, loose notes, custom `drafts_dir` | The student's notes | Never |

### Update manifest

`latest.json`, made by `tauri-action` with `uploadUpdaterJson: true` and `updaterJsonPreferNsis: true`:

```json
{
  "version": "1.0.1",
  "notes": "## Polski\n...\n\n## English\n...",
  "pub_date": "2027-02-01T10:00:00Z",
  "platforms": {
    "windows-x86_64": { "signature": "<minisign signature>", "url": "https://github.com/czekanskyy/wysityp/releases/download/v1.0.1/WYSITyp_1.0.1_x64-setup.exe" }
  }
}
```

The `/releases/latest/` URL ignores drafts and prereleases, so beta testers get prereleases only by downloading them by hand.

### Tauri commands

| Command | Arguments | Returns | Notes |
| --- | --- | --- | --- |
| `check_for_update` | none | `UpdateCheck`: `UpToDate`, `Available { version, notes }`, or `Failed { reason }` | Rust calls the updater with the configured endpoint. `notes` is the release body section matching the settings `locale` (`## Polski` or `## English`), or the whole body when a section is missing. The found update is kept in Rust managed state. |
| `install_update` | `version: String`, `progress: Channel<u64>` | `Result<(), AppError>` | Refuses unless `version` equals the update Rust found. Downloads, verifies the signature, runs the installer; the app exits. The page calls it only after its save path succeeded (AC-7). |
| `open_guide` | none | the opened draft as `NoteRef` | Creates `pierwsze-kroki.typ` or `getting-started.typ` in the drafts folder from the bundled text when absent, then opens it through the normal draft path. |
| `read_licences` | none | `Licences { app, notices, generated }` | Reads the three bundled texts from the resource folder. |

Event `update-available` carries `{ version }` from the startup check to the page, which shows one quiet toast with a "Show" button that opens the update dialog.

The updater plugin is registered in Rust only. `capabilities/default.json` grants no `updater:` permission, so the page cannot call the plugin directly or choose a URL. `releaseConfig.test.ts` asserts that absence.

### Configuration

`src-tauri/tauri.conf.json` gains:

- `"version": "../package.json"`.
- `bundle.createUpdaterArtifacts: true`, `bundle.publisher`, `bundle.copyright`, `bundle.homepage`, `bundle.license: "MIT"`, `bundle.shortDescription`, `bundle.longDescription`.
- `bundle.resources` for `LICENSE`, `THIRD-PARTY-NOTICES.md`, and the generated `THIRD-PARTY-LICENSES.html` (generated at release build, not committed; a stub with one line is used for local builds).
- `bundle.windows.nsis`: `installMode: "currentUser"` (unchanged), `languages: ["English", "Polish"]`, `displayLanguageSelector: false`, `installerHooks: "windows/hooks.nsh"`. No licence page.
- `plugins.updater`: `pubkey` (the owner's public key), `endpoints` with the one URL from AC-5, `windows.installMode: "passive"`.

The page CSP stays as it is: the check runs in Rust, and `connect-src` keeps allowing only the app and IPC.

`src-tauri/Cargo.toml` gains `tauri-plugin-updater`, a real `description`, `authors = ["Dominik Czekański"]`, `license = "MIT"`, and `repository`.

`src-tauri/windows/hooks.nsh` defines `NSIS_HOOK_PREUNINSTALL`. The template runs it at the start of `Section Uninstall`, before it removes `$APPDATA\app.wysityp`. The hook acts only when `$DeleteAppDataCheckboxState = 1` and `$UpdateMode <> 1`, and moves the drafts as AC-11 says. It must be in the very first public installer, because a later manual upgrade runs the uninstaller of the version already installed.

GitHub Actions secrets, all set by the owner: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. `GITHUB_TOKEN` is the built in token. Code signing secrets come later with question 1.

### Release workflow

`.github/workflows/release.yml`, triggered on `push` of tags `v*`, one job on `windows-latest` with `permissions: contents: write` (the CI workflow keeps `contents: read`):

1. Check the tag against `package.json` and look for the version heading in `CHANGELOG.md`.
2. The same setup and checks as `ci.yml`.
3. Generate `THIRD-PARTY-LICENSES.html` with `cargo-about` (Rust, accepted licence list in `src-tauri/about.toml`) and `rollup-plugin-license` output from the page build.
4. `tauri-apps/tauri-action@v1`, pinned to a commit SHA, with `tagName: ${{ github.ref_name }}`, `releaseName: "WYSITyp __VERSION__"`, `releaseDraft: true`, `prerelease` when the tag has a `-`, `uploadUpdaterJson: true`, `updaterJsonPreferNsis: true`, and the release body taken from the matching `CHANGELOG.md` section plus a Polish section the owner edits in the draft.
5. Upload `SHA256SUMS.txt` for every asset.

Signing plugs in later as `bundle.windows.signCommand`, which Tauri runs on the app binary and the installer; the updater signature is made after it, so both coexist.

### Guide

`src-tauri/guide/guide.pl.typ` and `guide.en.typ`, compiled in with `include_str!` like the templates. The guide is a real note: the student reads it rendered on the page, sees the source by switching view, and may edit it freely, since it is their own draft. Closing it unchanged deletes the draft (spec 0007), and the next "Getting started" brings a fresh copy. A Rust test compiles both files with the bundled fonts and no package access. Strings for the action, the Welcome card, and the About row go into both message files.

### Value sourcing

| Value | Source |
| --- | --- |
| App version | `package.json`, read by Tauri through `tauri.conf.json`, shown from Tauri `getVersion` |
| Update endpoint and public key | `tauri.conf.json` `plugins.updater`, compiled into the binary |
| Update notes | GitHub release body, split by the settings `locale` in Rust |
| Previous version for the snapshot | `last_run_version` in `settings.json` |
| Guide text | `src-tauri/guide/guide.{locale}.typ`, chosen by the settings `locale` |
| Licence texts | Bundled resources, read by Rust |

### Key invariants

- Typst source is the truth; no release step, update or uninstall rewrites a note.
- The page never chooses a URL, a file path, or an installer. Rust installs only the update it fetched and verified itself.
- The only network uses are a Typst package download while `packages_online` is on, and an update check the student turned on or started.
- A note that cannot be saved blocks an update; an update never discards unsaved text.
- Settings keys are added, never renamed or repurposed.
- Every new string exists in `messages/pl.json` and `messages/en.json`.

### Security model

- **Update authenticity**: every installer the app runs is checked against the minisign public key compiled into the app, on top of TLS. A takeover of the GitHub account alone cannot push an update without the private key.
- **Key custody**: the private key never enters the repository; it exists only in the owner's password manager, an offline backup, and the two Actions secrets, which are exposed only to the tag triggered release job and never to pull request runs.
- **Narrow page surface**: no `updater:` capability, two Rust commands with no URL or path arguments, release notes shown as plain text (never as HTML).
- **Supply chain**: third party actions pinned to commit SHAs; `bun install --frozen-lockfile` and the committed `Cargo.lock`; checksums published with every release.
- **Privacy**: the check reveals to GitHub the student's IP address and that some copy of WYSITyp is checking; it reveals no version and no identifier. The Privacy page says so.

### Critical test scenarios

- The version test fails when `Cargo.toml` and `package.json` differ.
- `releaseConfig.test.ts`: `bundle.targets` is `["nsis"]`, `installMode` is `currentUser`, `createUpdaterArtifacts` is on, the updater endpoint is exactly the AC-5 URL with no `{{` variables, the public key is present, no capability grants `updater:`, and the CSP `connect-src` is unchanged.
- Settings: `update_check` missing, `"yes"`, or `1` reads as `false`; `set_setting("update_check", true)` keeps unknown keys; `last_run_version` cannot be written through `set_setting`.
- Snapshot: a version change copies the three files before the first write; the fourth snapshot removes the oldest; a missing `metadata.json` is skipped; a read only config folder logs and starts the app.
- Settings fixtures from each public release parse with no write.
- Notes split: a body with both sections returns the right one for each locale; a body with neither returns the whole text.
- `install_update` with a version that differs from the found update is refused; with no found update is refused.
- Page: "Install and restart" with a note in conflict does not call `install_update` and names the note; with all notes saved it calls it once.
- Guide: both files compile offline with no package import; `open_guide` twice opens the same draft; an edited guide draft is not overwritten.
- NSIS hook, by hand in Windows Sandbox: uninstall with the box ticked keeps drafts in `Documents\WYSITyp drafts`; uninstall without the tick keeps everything; an update keeps everything.
- End to end rehearsal per AC-17.

## Build plan

Skateboard order: first a release a student can install, then make updating it safe, then teach it, then complete the paperwork.

1. **Installable release** (AC-1, AC-2, AC-3, AC-8, AC-11, AC-13): version test and `tauri.conf.json` version link, Cargo metadata, NSIS languages and the uninstall hook, `release.yml` without updater artifacts yet, `SHA256SUMS.txt`, `CHANGELOG.md`, `README.md` and `README.pl.md` install guide, `RELEASING.md`. Ship `1.0.0-beta.1` as an unsigned draft, then a prerelease for testers.
2. **Note safety** (AC-9, AC-10): `last_run_version`, the config snapshot, the settings compatibility rule written into spec 0010's key table notes, the first settings fixture.
3. **Opt in updates** (AC-4, AC-5, AC-6, AC-7, AC-16): owner generates the key and secrets (question 3); updater plugin, `check_for_update`, `install_update`, the toggle, the About "Check now" row and update dialog, the save before install path, privacy strings, `createUpdaterArtifacts` and `latest.json` in the workflow. Beta testers on `beta.1` update once by hand.
4. **Guide** (AC-12): both guide files, `open_guide`, palette action, Welcome card, About row, compile test.
5. **Licences** (AC-14, AC-15): notices completed, `cargo-about` and page licence generation in the release workflow, `read_licences`, the Licences dialog.
6. **First public release** (AC-17, AC-2): rehearsal in Windows Sandbox from the last beta, then `v1.0.0` published by the owner.

Later, outside this spec's done line: code signing (question 1), winget (question 5), Microsoft Store (question 6), ARM64 (question 8).

## Consequences

- A student can install from a public page with no administrator account and no account of any kind.
- Updates are one click and verified, and an unsaved or conflicting note blocks them instead of being lost.
- A bad config write in a new version can be undone from the snapshot folder.
- The guide is a real note, so learning the app and taking the first note are the same act.
- Until code signing is settled, every new version shows a SmartScreen warning and Smart App Control on Windows 11 may block the installer outright; the install guide has to explain it, and some students will give up there.
- Losing the updater private key strands every installed copy on its version; recovery is a manual reinstall announced through the README.
- A student who turns the check on tells GitHub their IP address once per launch; the promise "the app never connects to the network" becomes "only when you ask it to".
- The release job holds a write token and the signing key secrets, so it is a new target to protect.
- Manual steps remain for the owner: editing the Polish release notes, publishing each draft, and the rehearsal.

## Follow-up

- `/sync`: amend the `AGENTS.md` invariant "The only network use in this stack is fetching a Typst package" to add the update check the student turned on or started; add `update_check` and `last_run_version` to the settings description; add the release workflow and the new commands.
- Spec 0001: the installer row's "Signing and updates are decided in the public release work" is now answered here, except signing.
- Spec 0010: the dropped "Sprawdź teraz" and "Licencje" buttons are built by this spec; its Follow-up "A licence dialog for the Licencje button" closes.
- Scope feature 17: the main session updates the scope.
- A short spec for code signing once question 1 is answered (provider, `signCommand`, policy page, CI secrets).
- A winget manifest and its automation once question 5 is answered.
