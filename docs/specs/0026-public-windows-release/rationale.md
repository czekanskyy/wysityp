# 0026. Rationale: Public Windows release

## Context

Scope feature 17 is done when a student who has never seen the project can install WYSITyp from a public release under the MIT licence, take a first lecture note from the help alone, and update later without risking a single note. The app already builds an NSIS installer per student (spec 0001), keeps its settings, metadata and dictionary in `%APPDATA%\app.wysityp`, keeps drafts in `{app data}/drafts` (spec 0007), and promises on its Privacy page that it works offline and collects nothing. The only network use allowed today is a Typst package download gated by `packages_online`. Settings › O programie already says the app never checks for updates (spec 0010 dropped the "Sprawdź teraz" and "Licencje" buttons for that reason). `THIRD-PARTY-NOTICES.md` covers only `spellbook` and the two dictionaries. The project has no release workflow, no changelog, and placeholder Cargo metadata.

The owner is a single developer in Poland, with no company, no budget line for certificates, and a GitHub repository as the project's only home. Any choice that costs money or needs an account is therefore left as an open question in `index.md`.

## Options considered

### Distribution channel

#### GitHub Releases (chosen)
Pros:
- Free, already the project's home, and trusted by students who search for open source tools.
- `releases/latest/download/latest.json` is a stable update URL with no server to run.
- `tauri-action` creates the release, uploads assets, and writes `latest.json` in one step.

Cons:
- The release page is in English and looks technical to a first year student; the README has to carry the student facing explanation.
- An update check reveals the student's IP address to GitHub.

#### Own website on a domain
Pros:
- A friendly bilingual landing page and a URL that does not change if the repository moves.

Cons:
- A yearly cost and a site to maintain, for no gain in safety.

#### Microsoft Store
Pros:
- No SmartScreen warning, Store managed updates, and discovery.

Cons:
- An EXE or MSI submission must be signed with a trusted certificate, so it depends on code signing; MSIX would be Store signed but Tauri does not produce it, and MSIX changes where data lives.

#### winget
Pros:
- One command install for students who use a terminal, and free.

Cons:
- Reaches few first year students; every version needs a pull request to `microsoft/winget-pkgs`, and unsigned installer acceptance has to be checked. It fits as an extra channel later, not the first one.

### Installer format

#### NSIS, per student install (chosen, unchanged from spec 0001)
Pros:
- No administrator account, so it works on locked down university and family machines.
- Polish and English installer strings ship with the Tauri template.
- Hooks let the uninstaller protect drafts.

Cons:
- The template's "Delete app data" checkbox removes the whole `%APPDATA%\app.wysityp` folder, drafts included, which needs the hook.

#### MSI (WiX)
Pros:
- Familiar to IT departments and supports Group Policy deployment.

Cons:
- Per machine installs need administrator rights; students are the audience, not IT departments, and Tauri's MSI has no equivalent of the NSIS hooks for this case.

### Update mechanism

#### Tauri updater plugin owned by Rust, static manifest (chosen)
Pros:
- Minisign verification against a key compiled into the app, independent of TLS and of who controls the GitHub account.
- Rust owns the URL and the installer, so the page keeps its rule of never deciding what is allowed.
- A static `latest.json` with no URL variables sends nothing about the student.

Cons:
- A private key the owner must never lose.
- The plugin exits the app to run the installer on Windows, so unsaved work must be saved first; the spec makes that a blocking step.

#### Tauri updater used from the page (`updater:default` capability)
Pros:
- Less Rust code; the JavaScript API does everything.

Cons:
- Gives the page a capability that touches executables, against the invariant that the page never chooses what is allowed.

#### No updater, a "new version" link only
Pros:
- No key to keep, and no executable downloaded by the app.

Cons:
- Students would keep old versions for years; the scope asks for safe updates, and a manual reinstall over a running app is riskier for notes than a controlled one.

### Update check default

#### Off until the student turns it on or clicks "Check now" (chosen)
Pros:
- Keeps the offline promise exactly; every request follows a student's choice.

Cons:
- Many students will never turn it on and will run old versions.

#### Ask once on first launch
Pros:
- Most students would make a choice, and the choice would be informed.

Cons:
- A dialog before the first note, in an app whose first run should be quiet; easy to add later.

#### On by default
Pros:
- Most copies stay current.

Cons:
- Breaks the promise on the Privacy page for every student who never opens settings.

### Code signing

#### Unsigned first release, then SignPath Foundation (chosen, as an open question)
Pros:
- No cost; SignPath signs from GitHub Actions; its terms require a released project, which the first release provides.

Cons:
- The publisher shown is "SignPath Foundation", not the owner; it needs a code signing policy page, MFA everywhere, and approval that may take time. Until then SmartScreen warns on every version.

#### Certum Open Source Code Signing
Pros:
- About €69 a year, publisher name is the owner, available to individuals in Poland.

Cons:
- Key held in Certum's SimplySign cloud with a phone app login, which is awkward to drive from CI; a yearly cost.

#### Azure Artifact Signing
Pros:
- Cheap (from $9.99 a month) and made for CI.

Cons:
- Individual developers must be in the United States or Canada, so the owner cannot use it without a registered organization.

#### Commercial OV or EV certificate
Pros:
- Publisher name is the owner.

Cons:
- €150 or more a year; even EV no longer skips SmartScreen reputation, so the money does not remove the warning on day one.

### Keeping notes safe across updates

#### Config snapshot, additive settings rule, uninstaller hook (chosen)
Pros:
- Notes are already outside the install folder; the remaining risks are config migrations and the "Delete app data" checkbox, and each gets a small, testable answer.

Cons:
- Three snapshot folders of config files in app data; the hook is NSIS code with no automated test.

#### Move drafts to Documents for everyone
Pros:
- No uninstaller code at all for drafts.

Cons:
- Changes spec 0007, needs a first launch move with its own failure cases, and puts app managed files in a folder students also use by hand.

### Where the help lives

#### Bundled Typst guide opened as a draft, plus README install guide (chosen)
Pros:
- Offline, in the app language, and the guide is itself a note: the student learns by reading and editing a real page.
- No website to keep.

Cons:
- Install help has to live outside the app (README), since a student needs it before the app exists on their machine.

#### A help website
Pros:
- Screenshots, search, links from anywhere.

Cons:
- Online only and a site to keep in two languages.

#### HTML help pages inside the app
Pros:
- Rich layout.

Cons:
- A second content system beside Typst, and it teaches less than a note the student can edit.

### Third party notices

#### Hand kept notices for non code assets plus a generated crate and package list at release (chosen)
Pros:
- Fonts, dictionaries and Typst need human written attribution; hundreds of crates and packages need a tool. `cargo-about` fails the build on an unexpected licence.

Cons:
- Two sources to keep in step, and one more step in the release workflow.

#### Hand kept file only
Pros:
- One file.

Cons:
- Hundreds of crates; it would be wrong by the second release.

## Rationale

GitHub Releases with the existing NSIS installer is the shortest path to the first half of the done line, with nothing to pay for. The update mechanism is chosen for the "without risking a single note" half of the done line: verification against a compiled key, Rust ownership of every step, a save that must succeed before the installer runs, and a snapshot of the config files on the first launch of a new version. The check is off by default because the Privacy page is a promise students read, and the scope says the app keeps it. Signing would make the first install nicer, but it costs money or depends on an outside approval that itself needs a released project, so the first release ships unsigned with an honest explanation and signing is the owner's first decision afterwards. The guide is a Typst note because the fastest way to teach a first lecture note is to hand the student one.

## References

- Tauri, Windows Installer: https://v2.tauri.app/distribute/windows-installer/
- Tauri, Updater plugin: https://v2.tauri.app/plugin/updater/
- Tauri, CLI reference: https://v2.tauri.app/reference/cli/
- Tauri NSIS template, `installer.nsi`: https://github.com/tauri-apps/tauri/blob/dev/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi
- Tauri updater plugin source, `updater.rs`: https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/updater/src/updater.rs
- tauri-action: https://github.com/tauri-apps/tauri-action
- Microsoft, SmartScreen reputation for apps: https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation
- Microsoft, Code signing options: https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options
- Microsoft, Artifact Signing quickstart: https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart
- Microsoft, Free developer registration for individual developers on Microsoft Store: https://blogs.windows.com/windowsdeveloper/2025/09/10/free-developer-registration-for-individual-developers-on-microsoft-store/
- SignPath Foundation terms: https://signpath.org/terms
- Certum, Open Source Code Signing on SimplySign: https://shop.certum.eu/open-source-code-signing-on-simplysign.html
- Keep a Changelog: https://keepachangelog.com/en/1.1.0/
- Semantic Versioning: https://semver.org/
