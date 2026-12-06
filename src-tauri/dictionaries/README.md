# Bundled Hunspell Dictionaries

WYSITyp embeds UTF-8 Polish (`pl_PL`) and US English (`en_US`) Hunspell
dictionaries as gzip-compressed static assets (`include_bytes!`) so spell
checking works offline with zero OS language pack setup.

## Provenance

| Files | Upstream package | Version | Upstream tarball | Licence |
|---|---|---|---|---|
| `pl_PL.aff.gz`, `pl_PL.dic.gz` | `wooorm/dictionaries` (`dictionary-pl`, Polish Native Lang Project / sjp.pl) | `2.0.0` | `https://registry.npmjs.org/dictionary-pl/-/dictionary-pl-2.0.0.tgz` | `(GPL-3.0 OR LGPL-3.0 OR MPL-2.0)` (elected: `MPL-2.0`; see `LICENSE-pl_PL.txt`) |
| `en_US.aff.gz`, `en_US.dic.gz` | `wooorm/dictionaries` (`dictionary-en`, SCOWL 2020.12.07 + Ispell) | `4.0.0` | `https://registry.npmjs.org/dictionary-en/-/dictionary-en-4.0.0.tgz` | `(MIT AND BSD)` (see `LICENSE-en_US.txt`) |

Both dictionaries ship pre-normalized to UTF-8 (`SET UTF-8`) by
`wooorm/dictionaries`.

## Compression

Each `.aff` and `.dic` file is compressed verbatim from `package/index.aff` and
`package/index.dic` with maximum gzip compression (`gzip -9` / zlib level 9):

```sh
gzip -9 -c index.aff > pl_PL.aff.gz
gzip -9 -c index.dic > pl_PL.dic.gz
```
