use std::path::PathBuf;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("io error at {path}: {source}")]
    Io {
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },
    #[error("no folder is open")]
    NoWorkspace,
    #[error("path stays outside the open folder: {0}")]
    OutsideRoot(String),
    /// The page named a file that was not picked, is not a draft, and is
    /// not inside the open folder.
    #[error("that file is not open for editing: {0}")]
    NotAllowed(String),
    #[error("a file or folder already has that name: {0}")]
    AlreadyExists(String),
    #[error("that name is not allowed: {0}")]
    InvalidName(String),
    #[error("a folder cannot move into itself: {0}")]
    MoveIntoSelf(String),
    #[error("the open folder itself cannot be deleted")]
    RootDelete,
    #[error("the folder you named is not there yet: {0}")]
    MissingParent(String),
    #[error("unknown language: {0}")]
    BadLocale(String),
    #[error("unknown theme: {0}")]
    BadTheme(String),
    #[error("unknown page colour: {0}")]
    BadPageColor(String),
    #[error("invalid font name: {0}")]
    BadFont(String),
    #[error("bad-dictionary-word: {0}")]
    BadDictionaryWord(String),
    /// `key` is the settings key whose value a reader would not accept.
    #[error("invalid value for setting: {key}")]
    BadSetting { key: String },
    /// `id` is the action id whose shortcut is not a valid combination.
    #[error("invalid shortcut for action: {id}")]
    BadShortcut { id: String },
    /// A draft or assets folder of that name already sits in the picked
    /// folder. Nothing moved. The page matches the prefix and shows `name`.
    #[error("draft-name-taken: {name}")]
    DraftNameTaken { name: String },
    /// A move failed and every moved item went back. Nothing changed.
    #[error("drafts-move-failed: {reason}")]
    DraftsMoveFailed { reason: String },
    /// A move failed and these items could not go back. They are still on disk.
    #[error("drafts-move-stranded: {paths}")]
    DraftsMoveStranded { paths: String },
    /// The picked folder sits inside the drafts folder, holds it, or is
    /// (or sits inside) the open folder.
    #[error("drafts-dir-refused: {reason}")]
    DraftsDirRefused { reason: String },
    /// The picked folder already holds a `.typ` file. Files that are not the
    /// app's drafts must never become drafts. Nothing moved.
    #[error("drafts-dir-has-notes: {name}")]
    DraftsDirHasNotes { name: String },
    /// The picked folder is a drive root or the user's home folder itself.
    #[error("drafts-dir-too-wide: {path}")]
    DraftsDirTooWide { path: String },
    /// A draft's assets folder is, or holds, a folder link or junction.
    /// Nothing moved.
    #[error("drafts-link-refused: {path}")]
    DraftsLinkRefused { path: String },
    #[error("settings are not ready yet")]
    SettingsNotReady,
    /// The page matches this prefix. The words after it are for logs.
    #[error("external-change: the note on disk was changed by another tool")]
    ExternalChange,
    /// Every `unsaved` name through `unsaved-99` is taken.
    #[error("note-names-exhausted: every unsaved name is taken")]
    NoteNamesExhausted,
    /// Every copy name from `{stem}.typ` through `{stem}-100.typ` is taken.
    #[error("template-names-exhausted: every template copy name is taken")]
    TemplateNamesExhausted,
    /// The page matches this prefix and shows `image_refused`.
    #[error("image-refused: {0}")]
    ImageRefused(String),
    /// `metadata.json` has a schema version newer than this build supports.
    #[error("metadata-read-only: unsupported metadata schema version {0}")]
    MetadataReadOnly(u64),
    /// `metadata.json` is not valid JSON or has an unexpected shape.
    #[error("metadata-corrupt: {0}")]
    MetadataCorrupt(String),
    #[error("bad-tag-name: {0}")]
    BadTagName(String),
    #[error("bad-tag-color: {0}")]
    BadTagColor(String),
    #[error("unknown-tag: {0}")]
    UnknownTag(String),
    #[error("too-many-tags: {0}")]
    TooManyTags(String),
    #[error("bad-item-icon: {0}")]
    BadItemIcon(String),
    #[error("bad-item-color: {0}")]
    BadItemColor(String),
    /// A lookup named a page picture that is no longer the shown one. The
    /// page matches the prefix.
    #[error("stale-revision: that page is no longer shown")]
    StaleRevision,
    #[error("too-many-rectangles: a selection of that size is not drawn")]
    TooManyRects,
    #[error("{0}")]
    Message(String),
}

impl AppError {
    pub fn io(path: impl Into<PathBuf>, source: std::io::Error) -> Self {
        Self::Io {
            path: path.into(),
            source,
        }
    }
}

pub type AppResult<T> = Result<T, AppError>;

impl From<AppError> for String {
    fn from(error: AppError) -> Self {
        error.to_string()
    }
}
