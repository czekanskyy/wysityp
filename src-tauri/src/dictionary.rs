//! Personal dictionary persistence (`dictionary.txt` beside `settings.json`,
//! spec 0015 AC-6).
//!
//! Rust resolves the file path exclusively from `AppState.settings_file`; the
//! page never sends a disk path. Words are stored as plain UTF-8 text, one
//! validated word per line, `\n` endings, sorted case-insensitively, written
//! atomically via `files::write_atomically`.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use crate::error::{AppError, AppResult};
use crate::files;

pub const DICTIONARY_FILE_NAME: &str = "dictionary.txt";
pub const MAX_DICTIONARY_WORD_CHARS: usize = 64;

/// In-memory view of the student's personal dictionary (`dictionary.txt`).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct UserDictionary {
    words: Vec<String>,
    folded: HashSet<String>,
}

impl UserDictionary {
    pub fn from_words<I, S>(iter: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        let mut dict = Self::default();
        for item in iter {
            let word = item.into();
            if let Ok(valid) = checked_dictionary_word(&word) {
                dict.insert_checked(valid);
            }
        }
        dict.sort();
        dict
    }

    pub fn words(&self) -> &[String] {
        &self.words
    }

    pub fn contains_folded(&self, word: &str) -> bool {
        let normalized = normalize_apostrophes(word).to_lowercase();
        self.folded.contains(&normalized)
    }

    fn insert_checked(&mut self, word: String) -> bool {
        let key = word.to_lowercase();
        if self.folded.insert(key) {
            self.words.push(word);
            true
        } else {
            false
        }
    }

    fn remove_folded(&mut self, key: &str) -> bool {
        if !self.folded.remove(key) {
            return false;
        }
        self.words.retain(|existing| existing.to_lowercase() != key);
        true
    }

    fn sort(&mut self) {
        self.words.sort_by(|a, b| {
            a.to_lowercase()
                .cmp(&b.to_lowercase())
                .then_with(|| a.cmp(b))
        });
    }
}

/// Derive `<settings_dir>/dictionary.txt` strictly from `settings_file`.
pub fn dictionary_path(settings_file: &Path) -> PathBuf {
    settings_file
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."))
        .join(DICTIONARY_FILE_NAME)
}

fn normalize_apostrophes(input: &str) -> String {
    input.replace('\u{2019}', "'")
}

/// Trim and validate one personal dictionary word.
///
/// Accepts Unicode alphabetic characters plus internal apostrophes (`'` or `’`,
/// normalized to ASCII `'`, never leading, trailing, or doubled `''`).
/// Rejects empty strings, whitespace, digits, hyphens, control characters,
/// other punctuation, or words longer than 64 characters.
pub fn checked_dictionary_word(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::BadDictionaryWord(raw.to_string()));
    }
    let normalized = normalize_apostrophes(trimmed);
    let mut char_count = 0usize;
    let mut prev_apostrophe = false;
    let mut has_alpha = false;

    for ch in normalized.chars() {
        char_count += 1;
        if char_count > MAX_DICTIONARY_WORD_CHARS {
            return Err(AppError::BadDictionaryWord(raw.to_string()));
        }
        if ch == '\'' {
            if char_count == 1 || prev_apostrophe {
                return Err(AppError::BadDictionaryWord(raw.to_string()));
            }
            prev_apostrophe = true;
        } else if ch.is_alphabetic() {
            has_alpha = true;
            prev_apostrophe = false;
        } else {
            return Err(AppError::BadDictionaryWord(raw.to_string()));
        }
    }

    if !has_alpha || prev_apostrophe {
        return Err(AppError::BadDictionaryWord(raw.to_string()));
    }

    Ok(normalized)
}

/// Load `dictionary.txt` from disk. A missing file reads as empty without
/// creating a file. Non-UTF-8 bytes return an error without touching disk.
pub fn load(path: &Path) -> AppResult<UserDictionary> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return Ok(UserDictionary::default());
        }
        Err(err) => return Err(AppError::io(path, err)),
    };
    let text = String::from_utf8(bytes).map_err(|_| {
        AppError::io(
            path,
            std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "dictionary.txt is not valid UTF-8",
            ),
        )
    })?;

    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
    let mut dict = UserDictionary::default();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(valid) = checked_dictionary_word(trimmed) {
            dict.insert_checked(valid);
        }
    }
    dict.sort();
    Ok(dict)
}

fn save(path: &Path, dict: &UserDictionary) -> AppResult<()> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent).map_err(|err| AppError::io(parent, err))?;
    }
    let content = if dict.words.is_empty() {
        String::new()
    } else {
        let mut buf = dict.words.join("\n");
        buf.push('\n');
        buf
    };
    files::write_atomically(path, content.as_bytes())
}

/// Read the personal dictionary beside `settings_file`.
pub fn list(settings_file: &Path) -> AppResult<UserDictionary> {
    load(&dictionary_path(settings_file))
}

/// Validate and add a word to `dictionary.txt` beside `settings_file`.
/// Case-insensitive duplicates are idempotent.
pub fn add_word(settings_file: &Path, raw: &str) -> AppResult<UserDictionary> {
    let word = checked_dictionary_word(raw)?;
    let path = dictionary_path(settings_file);
    let mut dict = load(&path)?;
    let inserted = dict.insert_checked(word);
    if inserted {
        dict.sort();
    }
    if inserted || !path.exists() {
        save(&path, &dict)?;
    }
    Ok(dict)
}

/// Remove a word (case-insensitively) from `dictionary.txt` beside `settings_file`.
/// Removing an absent word is idempotent.
pub fn remove_word(settings_file: &Path, raw: &str) -> AppResult<UserDictionary> {
    let key = normalize_apostrophes(raw.trim()).to_lowercase();
    let path = dictionary_path(settings_file);
    let mut dict = load(&path)?;
    if key.is_empty() {
        return Ok(dict);
    }
    let removed = dict.remove_folded(&key);
    if removed {
        save(&path, &dict)?;
    }
    Ok(dict)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn settings_in(dir: &TempDir) -> PathBuf {
        dir.path().join("settings.json")
    }

    #[test]
    fn missing_file_reads_empty_without_creating_it() {
        let dir = TempDir::new().unwrap();
        let settings = settings_in(&dir);
        let dict_path = dictionary_path(&settings);
        assert!(!dict_path.exists());

        let dict = list(&settings).unwrap();
        assert!(dict.words().is_empty());
        assert!(!dict_path.exists());
    }

    #[test]
    fn checked_word_accepts_unicode_and_internal_apostrophes() {
        assert_eq!(checked_dictionary_word("  żółć  ").unwrap(), "żółć");
        assert_eq!(checked_dictionary_word("O'Connor").unwrap(), "O'Connor");
        assert_eq!(
            checked_dictionary_word("O\u{2019}Connor").unwrap(),
            "O'Connor"
        );
        assert_eq!(checked_dictionary_word("don't").unwrap(), "don't");
        assert_eq!(checked_dictionary_word("d'Alembert").unwrap(), "d'Alembert");
        let max_len = "a".repeat(MAX_DICTIONARY_WORD_CHARS);
        assert_eq!(checked_dictionary_word(&max_len).unwrap(), max_len);
    }

    #[test]
    fn checked_word_rejects_invalid_inputs() {
        let too_long = "a".repeat(MAX_DICTIONARY_WORD_CHARS + 1);
        let invalid = [
            "",
            "   ",
            "two words",
            "line\nbreak",
            "tab\there",
            "ctrl\x07char",
            "alpha1",
            "123",
            "hyphen-word",
            "period.",
            "'leading",
            "trailing'",
            "\u{2019}leading",
            "trailing\u{2019}",
            "double''apostrophe",
            "mixed'\u{2019}apostrophe",
            "'",
            "foo/bar",
            too_long.as_str(),
        ];
        for bad in invalid {
            let err = checked_dictionary_word(bad).expect_err(&format!("should reject {bad:?}"));
            assert!(
                matches!(err, AppError::BadDictionaryWord(_)),
                "wrong error variant for {bad:?}: {err}"
            );
            assert!(err.to_string().starts_with("bad-dictionary-word:"));
        }
    }

    #[test]
    fn add_word_creates_missing_parent_sorts_deduplicates_and_writes_lf() {
        let dir = TempDir::new().unwrap();
        let nested_settings = dir.path().join("deep").join("config").join("settings.json");
        let dict_path = dictionary_path(&nested_settings);
        assert!(!dict_path.parent().unwrap().exists());

        add_word(&nested_settings, "WYSITyp").unwrap();
        add_word(&nested_settings, "O\u{2019}Connor").unwrap();
        add_word(&nested_settings, "algorytmika").unwrap();
        // Case-insensitive duplicate is idempotent and keeps existing casing.
        let dict = add_word(&nested_settings, "wysityp").unwrap();

        assert_eq!(dict.words(), &["algorytmika", "O'Connor", "WYSITyp"]);
        assert!(dict.contains_folded("WYSITYP"));
        assert!(dict.contains_folded("o\u{2019}connor"));

        let raw = std::fs::read_to_string(&dict_path).unwrap();
        assert_eq!(raw, "algorytmika\nO'Connor\nWYSITyp\n");
        assert!(!raw.contains('\r'));
    }

    #[test]
    fn remove_word_is_case_insensitive_idempotent_and_writes_zero_bytes_when_empty() {
        let dir = TempDir::new().unwrap();
        let settings = settings_in(&dir);
        let dict_path = dictionary_path(&settings);

        // Removing when file does not exist does not create a file.
        let empty = remove_word(&settings, "missing").unwrap();
        assert!(empty.words().is_empty());
        assert!(!dict_path.exists());

        add_word(&settings, "Eigenvalue").unwrap();
        add_word(&settings, "O'Connor").unwrap();

        let after_one = remove_word(&settings, "eigenvalue").unwrap();
        assert_eq!(after_one.words(), &["O'Connor"]);

        // Absent word is idempotent.
        let after_missing = remove_word(&settings, "nonexistent").unwrap();
        assert_eq!(after_missing.words(), &["O'Connor"]);

        let after_all = remove_word(&settings, "o\u{2019}connor").unwrap();
        assert!(after_all.words().is_empty());
        let bytes = std::fs::read(&dict_path).unwrap();
        assert!(bytes.is_empty());
    }

    #[test]
    fn non_utf8_file_errors_without_clobbering_disk() {
        let dir = TempDir::new().unwrap();
        let settings = settings_in(&dir);
        let dict_path = dictionary_path(&settings);
        let bad_bytes = vec![0xff, 0xfe, 0x00, 0x80];
        std::fs::write(&dict_path, &bad_bytes).unwrap();

        assert!(list(&settings).is_err());
        assert!(add_word(&settings, "valid").is_err());
        assert!(remove_word(&settings, "valid").is_err());
        assert_eq!(std::fs::read(&dict_path).unwrap(), bad_bytes);
    }

    // covers: spec 0015 AC-6
    #[test]
    fn load_tolerates_bom_crlf_blank_lines_duplicates_and_corrupt_entries() {
        let dir = TempDir::new().unwrap();
        let settings = settings_in(&dir);
        let dict_path = dictionary_path(&settings);
        let raw = "\u{feff}WYSITyp\r\n\r\nwysityp\r\ntwo words\r\n12345\r\nbad-hyphen\r\n'leading\r\nO\u{2019}Connor\r\n  żółć  \r\n";
        std::fs::write(&dict_path, raw.as_bytes()).unwrap();

        let loaded = list(&settings).unwrap();
        assert_eq!(loaded.words(), &["O'Connor", "WYSITyp", "żółć"]);

        // Subsequent add rewrites clean UTF-8 LF without BOM or invalid lines.
        let updated = add_word(&settings, "Algorytmika").unwrap();
        assert_eq!(
            updated.words(),
            &["Algorytmika", "O'Connor", "WYSITyp", "żółć"]
        );
        let saved = std::fs::read_to_string(&dict_path).unwrap();
        assert!(!saved.starts_with('\u{feff}'));
        assert!(!saved.contains('\r'));
        assert_eq!(saved, "Algorytmika\nO'Connor\nWYSITyp\nżółć\n");
    }

    // covers: spec 0015 AC-6
    #[test]
    fn remove_whitespace_is_noop_and_bare_settings_filename_resolves_locally() {
        let dir = TempDir::new().unwrap();
        let settings = settings_in(&dir);
        add_word(&settings, "WYSITyp").unwrap();

        let after_blank = remove_word(&settings, "   ").unwrap();
        assert_eq!(after_blank.words(), &["WYSITyp"]);
        assert_eq!(
            dictionary_path(Path::new("settings.json")),
            Path::new(".").join(DICTIONARY_FILE_NAME)
        );
    }
}
