# Third-Party Notices

WYSITyp itself is licensed under the MIT License (see `LICENSE`).
The application also bundles or links the following third-party components
whose licences require attribution or source-availability notices.

## `spellbook` (v0.4.2)

- **Licence**: Mozilla Public License 2.0 (`MPL-2.0`)
- **Upstream source**:
  - Crate: https://crates.io/crates/spellbook
  - Repository: https://github.com/helix-editor/spellbook
- **Notice**: `spellbook` is used unmodified as a Rust dependency for offline
  Hunspell spell checking. Under Section 3.3 of the MPL-2.0, WYSITyp's own
  source files remain under the MIT License while `spellbook` stays subject to
  the MPL-2.0, whose full text is available at
  https://www.mozilla.org/en-US/MPL/2.0/.

## Polish Hunspell Dictionary (`pl_PL`)

- **Upstream package**: `wooorm/dictionaries` `dictionary-pl` v2.0.0
  (https://github.com/wooorm/dictionaries/tree/main/dictionaries/pl,
  sourced from the Polish Native Lang Project / sjp.pl)
- **Licence**: `GPL-3.0 OR LGPL-3.0 OR MPL-2.0` (distributed by WYSITyp under
  `MPL-2.0`)
- **Files**: `src-tauri/dictionaries/pl_PL.aff.gz`,
  `src-tauri/dictionaries/pl_PL.dic.gz`,
  `src-tauri/dictionaries/LICENSE-pl_PL.txt`

## US English Hunspell Dictionary (`en_US`)

- **Upstream package**: `wooorm/dictionaries` `dictionary-en` v4.0.0
  (https://github.com/wooorm/dictionaries/tree/main/dictionaries/en,
  derived from Kevin Atkinson's SCOWL 2020.12.07 wordlists and Geoff Kuenning's
  Ispell `english.aff`)
- **Licence**: `MIT AND BSD`
- **Files**: `src-tauri/dictionaries/en_US.aff.gz`,
  `src-tauri/dictionaries/en_US.dic.gz`,
  `src-tauri/dictionaries/LICENSE-en_US.txt`
