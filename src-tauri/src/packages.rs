//! Typst packages: the downloader that honours `packages_online`, and the
//! list and clear commands for the download cache.
//!
//! The only network use in the app is fetching a Typst package the first
//! time a note imports it. Every such fetch goes through [`GatedDownloader`],
//! which refuses without touching the network while `packages_online` is off.
//! Rust picks every path here from the system cache folder. The page sends
//! none.

use std::any::Any;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use specta::Type;
use typst_kit::downloader::{Downloader, SystemDownloader};
use typst_kit::packages::{FsPackages, SystemPackages, UniversePackages};

use crate::error::{AppError, AppResult};

/// The reason a Typst diagnostic shows when a package is not cached and
/// downloads are turned off. Typst words it as "failed to download package (...)".
pub const OFFLINE_REASON: &str = "package downloads are turned off in the settings";

/// The reason while the student is typing.
pub const TYPING_REASON: &str = "packages are not downloaded while you type";

/// Downloads are refused for as long as this lives.
pub struct TypingGuard(Arc<AtomicBool>);

impl Drop for TypingGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// A downloader that asks the `packages_online` flag before every request.
/// Off means the request is refused here, before the inner downloader runs.
pub struct GatedDownloader<D> {
    online: Arc<AtomicBool>,
    typing: Arc<AtomicBool>,
    inner: D,
}

impl<D> GatedDownloader<D> {
    pub fn new(online: Arc<AtomicBool>, inner: D) -> Self {
        Self {
            online,
            typing: Arc::default(),
            inner,
        }
    }

    /// Also refuse while `typing` is set.
    pub fn with_typing(self, typing: Arc<AtomicBool>) -> Self {
        Self { typing, ..self }
    }

    fn check(&self) -> io::Result<()> {
        let reason = if self.typing.load(Ordering::SeqCst) {
            TYPING_REASON
        } else if !self.online.load(Ordering::SeqCst) {
            OFFLINE_REASON
        } else {
            return Ok(());
        };
        // Not `NotFound`: Typst reads that as a missing version and asks the
        // network for the package index to explain it.
        Err(io::Error::new(io::ErrorKind::PermissionDenied, reason))
    }
}

impl<D: Downloader> Downloader for GatedDownloader<D> {
    fn stream(&self, key: &dyn Any, url: &str) -> io::Result<(Option<usize>, Box<dyn Read>)> {
        self.check()?;
        self.inner.stream(key, url)
    }

    fn download(&self, key: &dyn Any, url: &str) -> io::Result<Vec<u8>> {
        self.check()?;
        self.inner.download(key, url)
    }
}

/// The downloader behind the gate.
enum Network {
    System(SystemDownloader),
    #[cfg(test)]
    Test(Arc<dyn Downloader>),
}

impl Downloader for Network {
    fn stream(&self, key: &dyn Any, url: &str) -> io::Result<(Option<usize>, Box<dyn Read>)> {
        match self {
            Self::System(inner) => inner.stream(key, url),
            #[cfg(test)]
            Self::Test(inner) => inner.stream(key, url),
        }
    }

    fn download(&self, key: &dyn Any, url: &str) -> io::Result<Vec<u8>> {
        match self {
            Self::System(inner) => inner.download(key, url),
            #[cfg(test)]
            Self::Test(inner) => inner.download(key, url),
        }
    }
}

/// Where the engine gets packages. Cloning shares the online flag.
#[derive(Clone)]
pub struct PackageSource {
    online: Arc<AtomicBool>,
    typing: Arc<AtomicBool>,
    /// A test downloader in place of the network.
    #[cfg(test)]
    downloader: Option<Arc<dyn Downloader>>,
    /// A test folder that replaces the system cache. `None` in the app.
    cache_override: Option<PathBuf>,
}

impl PackageSource {
    /// Refuse downloads until the guard is dropped.
    pub fn typing(&self) -> TypingGuard {
        self.typing.store(true, Ordering::SeqCst);
        TypingGuard(self.typing.clone())
    }

    pub fn new(online: Arc<AtomicBool>) -> Self {
        Self {
            online,
            typing: Arc::default(),
            #[cfg(test)]
            downloader: None,
            cache_override: None,
        }
    }

    #[cfg(test)]
    pub fn with_cache_dir(online: Arc<AtomicBool>, cache_dir: PathBuf) -> Self {
        Self {
            online,
            typing: Arc::default(),
            downloader: None,
            cache_override: Some(cache_dir),
        }
    }

    #[cfg(test)]
    pub fn with_downloader(
        online: Arc<AtomicBool>,
        cache_dir: PathBuf,
        downloader: Arc<dyn Downloader>,
    ) -> Self {
        Self {
            downloader: Some(downloader),
            ..Self::with_cache_dir(online, cache_dir)
        }
    }

    fn network(&self) -> Network {
        #[cfg(test)]
        if let Some(downloader) = &self.downloader {
            return Network::Test(downloader.clone());
        }
        Network::System(SystemDownloader::new("WYSITyp"))
    }

    /// A package loader for one world. The cache is read first, a download
    /// happens only when the flag is on.
    pub fn build(&self) -> SystemPackages {
        let downloader = GatedDownloader::new(self.online.clone(), self.network())
            .with_typing(self.typing.clone());
        let universe = UniversePackages::new(downloader);
        match &self.cache_override {
            Some(dir) => SystemPackages::from_parts(None, Some(FsPackages::new(dir)), universe),
            None => SystemPackages::from_parts(
                FsPackages::system_data(),
                FsPackages::system_cache(),
                universe,
            ),
        }
    }
}

/// The folder Typst downloads packages into (`%LOCALAPPDATA%\typst\packages`
/// on Windows). It is never the `@local` data folder.
pub fn cache_dir() -> AppResult<PathBuf> {
    let cache = FsPackages::system_cache()
        .ok_or_else(|| AppError::Message("no package cache folder on this system".to_string()))?;
    let cache = cache.path().to_path_buf();
    if FsPackages::system_data().is_some_and(|data| data.path() == cache) {
        return Err(AppError::Message(
            "the package cache folder is the local packages folder".to_string(),
        ));
    }
    Ok(cache)
}

/// One downloaded package version.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct PackageInfo {
    pub namespace: String,
    pub name: String,
    pub version: String,
    /// Size on disk. A JSON number, exact up to 2^53.
    #[specta(type = f64)]
    pub bytes: u64,
}

/// What a clear removed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct CacheCleared {
    #[specta(type = f64)]
    pub freed_bytes: u64,
}

fn version_key(version: &str) -> (Vec<u64>, String) {
    let numbers = version
        .split('.')
        .map(|part| part.parse::<u64>().unwrap_or(0))
        .collect();
    (numbers, version.to_string())
}

/// Folders only, never a link, and never a hidden one (Typst keeps its
/// `.tmp-` download folders beside the packages).
fn visible_dirs(dir: &Path) -> AppResult<Vec<(String, PathBuf)>> {
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => return Err(AppError::io(dir, err)),
    };
    let mut out = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|err| AppError::io(dir, err))?;
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            out.push((name, entry.path()));
        }
    }
    out.sort();
    Ok(out)
}

/// Total size of the files under `dir`. Links are not followed.
fn dir_bytes(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| match entry.file_type() {
            Ok(kind) if kind.is_dir() => dir_bytes(&entry.path()),
            Ok(kind) if kind.is_file() => entry.metadata().map(|meta| meta.len()).unwrap_or(0),
            _ => 0,
        })
        .sum()
}

/// The packages under `cache`, as `namespace/name/version` folders.
pub fn list_in(cache: &Path) -> AppResult<Vec<PackageInfo>> {
    let mut out = Vec::new();
    for (namespace, namespace_dir) in visible_dirs(cache)? {
        for (name, name_dir) in visible_dirs(&namespace_dir)? {
            for (version, version_dir) in visible_dirs(&name_dir)? {
                out.push(PackageInfo {
                    namespace: namespace.clone(),
                    name: name.clone(),
                    version,
                    bytes: dir_bytes(&version_dir),
                });
            }
        }
    }
    out.sort_by(|a, b| {
        (&a.namespace, &a.name, version_key(&a.version)).cmp(&(
            &b.namespace,
            &b.name,
            version_key(&b.version),
        ))
    });
    Ok(out)
}

/// Delete every namespace folder under `cache`, and nothing else. The cache
/// folder itself stays. A folder that cannot go stops the clear with an error.
pub fn clear_in(cache: &Path) -> AppResult<CacheCleared> {
    let mut freed = 0;
    for (_, namespace_dir) in visible_dirs(cache)? {
        let bytes = dir_bytes(&namespace_dir);
        std::fs::remove_dir_all(&namespace_dir).map_err(|err| AppError::io(&namespace_dir, err))?;
        freed += bytes;
    }
    Ok(CacheCleared { freed_bytes: freed })
}

pub fn list() -> AppResult<Vec<PackageInfo>> {
    list_in(&cache_dir()?)
}

pub fn clear() -> AppResult<CacheCleared> {
    clear_in(&cache_dir()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::PdfDefaults;
    use crate::typst_engine::{Engine, TypesetRequest};
    use std::sync::atomic::AtomicUsize;

    /// Counts the requests that reach it.
    struct Counting(Arc<AtomicUsize>);

    impl Downloader for Counting {
        fn stream(&self, _key: &dyn Any, _url: &str) -> io::Result<(Option<usize>, Box<dyn Read>)> {
            self.0.fetch_add(1, Ordering::SeqCst);
            Ok((Some(2), Box::new(io::Cursor::new(b"ok".to_vec()))))
        }
    }

    // covers: spec 0010 AC-31, off means no request reaches the inner downloader
    #[test]
    fn gated_downloader_refuses_while_off_and_passes_while_on() {
        let hits = Arc::new(AtomicUsize::new(0));
        let online = Arc::new(AtomicBool::new(false));
        let gate = GatedDownloader::new(online.clone(), Counting(hits.clone()));

        let err = gate
            .download(&"key", "https://example.invalid/a")
            .unwrap_err();
        assert_eq!(err.to_string(), OFFLINE_REASON);
        assert_ne!(err.kind(), io::ErrorKind::NotFound);
        assert!(gate.stream(&"key", "https://example.invalid/a").is_err());
        assert_eq!(
            hits.load(Ordering::SeqCst),
            0,
            "nothing may reach the inner downloader"
        );

        online.store(true, Ordering::SeqCst);
        assert_eq!(
            gate.download(&"key", "https://example.invalid/a").unwrap(),
            b"ok"
        );
        assert_eq!(hits.load(Ordering::SeqCst), 1);

        online.store(false, Ordering::SeqCst);
        assert!(gate.download(&"key", "https://example.invalid/b").is_err());
        assert_eq!(
            hits.load(Ordering::SeqCst),
            1,
            "the flag is read on every request"
        );
    }

    fn make_package(cache: &Path, namespace: &str, name: &str, version: &str, body: &str) {
        let dir = cache.join(namespace).join(name).join(version);
        std::fs::create_dir_all(dir.join("src")).unwrap();
        std::fs::write(dir.join("typst.toml"), body).unwrap();
        std::fs::write(dir.join("src").join("lib.typ"), body).unwrap();
    }

    // covers: spec 0010 AC-32, the list shows namespace, name, version and size
    #[test]
    fn list_reads_the_cache_and_skips_hidden_folders() {
        let dir = tempfile::tempdir().unwrap();
        let cache = dir.path().join("packages");
        assert!(
            list_in(&cache).unwrap().is_empty(),
            "a missing cache is empty"
        );
        make_package(&cache, "preview", "cetz", "0.10.0", "abcd");
        make_package(&cache, "preview", "cetz", "0.9.0", "ab");
        make_package(&cache, "preview", "alexandria", "0.1.0", "x");
        std::fs::create_dir_all(cache.join("preview").join("cetz").join(".tmp-0.11.0-1")).unwrap();
        std::fs::write(cache.join("stray.txt"), "not a package").unwrap();

        let listed = list_in(&cache).unwrap();
        let shown: Vec<_> = listed
            .iter()
            .map(|p| {
                (
                    p.namespace.as_str(),
                    p.name.as_str(),
                    p.version.as_str(),
                    p.bytes,
                )
            })
            .collect();
        assert_eq!(
            shown,
            vec![
                ("preview", "alexandria", "0.1.0", 2),
                ("preview", "cetz", "0.9.0", 4),
                ("preview", "cetz", "0.10.0", 8),
            ]
        );
    }

    // covers: spec 0010 AC-32, clearing deletes the cache and reports the size
    #[test]
    fn clear_removes_only_the_cache_contents_and_reports_the_size() {
        let dir = tempfile::tempdir().unwrap();
        let cache = dir.path().join("cache").join("packages");
        let local = dir.path().join("data").join("packages");
        make_package(&cache, "preview", "cetz", "0.10.0", "abcd");
        make_package(&cache, "preview", "tablex", "0.0.9", "abc");
        make_package(&local, "local", "mine", "1.0.0", "keep me");
        let hidden = cache.join("preview").join("cetz").join(".tmp-9");
        std::fs::create_dir_all(&hidden).unwrap();

        let cleared = clear_in(&cache).unwrap();
        assert_eq!(cleared.freed_bytes, 8 + 6);
        assert!(cache.is_dir(), "the cache folder itself stays");
        assert!(list_in(&cache).unwrap().is_empty());
        assert_eq!(
            list_in(&local).unwrap().len(),
            1,
            "a folder beside the cache is untouched"
        );
        assert_eq!(clear_in(&cache).unwrap().freed_bytes, 0);
        assert_eq!(clear_in(&dir.path().join("none")).unwrap().freed_bytes, 0);
    }

    // covers: spec 0010 AC-31, every download goes through the gate
    #[test]
    fn the_gate_is_the_only_way_to_a_downloader() {
        let others = [
            ("typst_engine.rs", include_str!("typst_engine.rs")),
            ("commands.rs", include_str!("commands.rs")),
            ("math_render.rs", include_str!("math_render.rs")),
            ("files.rs", include_str!("files.rs")),
            ("templates.rs", include_str!("templates.rs")),
            ("media.rs", include_str!("media.rs")),
        ];
        for (name, text) in others {
            assert!(!text.contains("SystemDownloader"), "{name}");
            assert!(!text.contains("SystemPackages::new"), "{name}");
        }
        let mine = include_str!("packages.rs");
        let build = mine.find("pub fn build").unwrap();
        assert!(mine[build..].contains("GatedDownloader::new(self.online.clone()"));
        let commands = include_str!("commands.rs");
        let set_setting = commands.find("pub fn set_setting").unwrap();
        let body = &commands[set_setting..];
        let body = &body[..body
            .find(
                "
}",
            )
            .unwrap()];
        assert!(
            body.contains("packages_online"),
            "set_setting feeds the flag"
        );
    }

    // covers: spec 0010 AC-32, only Rust picks the folder
    #[test]
    fn the_cache_folder_is_not_the_local_packages_folder() {
        if let (Ok(cache), Some(data)) = (cache_dir(), FsPackages::system_data()) {
            assert_ne!(cache, data.path());
            assert!(cache.ends_with("typst/packages") || cache.ends_with("typst\\packages"));
        }
    }

    /// An engine online, with an empty cache and a counted network.
    fn typing_engine(cache: &Path, hits: &Arc<AtomicUsize>) -> Engine {
        Engine::with_packages(PackageSource::with_downloader(
            Arc::new(AtomicBool::new(true)),
            cache.to_path_buf(),
            Arc::new(Counting(hits.clone())),
        ))
    }

    const IMPORT: &str = "#import \"@preview/wysityp-typing:0.1.0\": thing\n\n#thing\n";

    fn compile(engine: &Engine, root: &Path, settled: bool) -> Vec<String> {
        let request = TypesetRequest {
            source: IMPORT.to_string(),
            revision: 1,
            settled,
            ..TypesetRequest::default()
        };
        engine
            .typeset(root, "note.typ", &request, &PdfDefaults::default())
            .unwrap()
            .diagnostics
            .into_iter()
            .map(|diagnostic| diagnostic.message)
            .collect()
    }

    // covers: spec 0027 criterion 35
    #[test]
    fn a_compile_during_typing_downloads_nothing_and_a_settled_one_does() {
        let dir = tempfile::tempdir().unwrap();
        let cache = tempfile::tempdir().unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let engine = typing_engine(cache.path(), &hits);

        let said = compile(&engine, dir.path(), false);
        assert_eq!(hits.load(Ordering::SeqCst), 0, "{said:?}");
        assert!(said.iter().any(|m| m.contains(TYPING_REASON)), "{said:?}");
        let said = compile(&engine, dir.path(), true);
        assert!(hits.load(Ordering::SeqCst) > 0, "{said:?}");
        assert!(!said.iter().any(|m| m.contains(TYPING_REASON)), "{said:?}");
    }

    // covers: spec 0027 criterion 35, the export counts as settled
    #[test]
    fn an_export_after_a_typing_compile_asks_for_the_package() {
        let dir = tempfile::tempdir().unwrap();
        let cache = tempfile::tempdir().unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let engine = typing_engine(cache.path(), &hits);
        compile(&engine, dir.path(), false);
        assert_eq!(hits.load(Ordering::SeqCst), 0);
        let exported = engine.export_pdf(dir.path(), "note.typ", IMPORT, &PdfDefaults::default());
        assert!(exported.is_err());
        assert!(hits.load(Ordering::SeqCst) > 0);
    }

    // covers: spec 0027 criterion 35, a cached package works during typing
    #[test]
    fn a_cached_package_works_during_typing() {
        let dir = tempfile::tempdir().unwrap();
        let cache = tempfile::tempdir().unwrap();
        let package = cache
            .path()
            .join("preview")
            .join("wysityp-typing")
            .join("0.1.0");
        std::fs::create_dir_all(&package).unwrap();
        std::fs::write(
            package.join("typst.toml"),
            "[package]\nname = \"wysityp-typing\"\nversion = \"0.1.0\"\nentrypoint = \"lib.typ\"\n",
        )
        .unwrap();
        std::fs::write(package.join("lib.typ"), "#let thing = [cached]\n").unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let engine = typing_engine(cache.path(), &hits);
        assert_eq!(compile(&engine, dir.path(), false), Vec::<String>::new());
    }

    // covers: spec 0027 criterion 35, the gate is let go after a panic
    #[test]
    fn typing_refuses_only_while_its_guard_lives_also_after_a_panic() {
        let cache = tempfile::tempdir().unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let source = PackageSource::with_downloader(
            Arc::new(AtomicBool::new(true)),
            cache.path().to_path_buf(),
            Arc::new(Counting(hits.clone())),
        );
        let gate = GatedDownloader::new(source.online.clone(), source.network())
            .with_typing(source.typing.clone());
        let ask = || gate.download(&"key", "https://example.invalid/a");

        let guard = source.typing();
        assert_eq!(ask().unwrap_err().to_string(), TYPING_REASON);
        assert_eq!(hits.load(Ordering::SeqCst), 0);
        drop(guard);
        assert_eq!(ask().unwrap(), b"ok");
        let panicked = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _guard = source.typing();
            panic!("a compile");
        }));
        assert!(panicked.is_err());
        assert_eq!(ask().unwrap(), b"ok");
    }
}
