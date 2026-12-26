//! The engine thread. It owns the `Engine` and the strips of the pages in view.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::Instant;

use slint::{Rgba8Pixel, SharedPixelBuffer};
use slint_gate::caret::{Caret, locate};
use slint_gate::packages::PackageSource;
use slint_gate::page_map::PageHit;
use slint_gate::page_pixels::{HeldPicture, PagePatch};
use slint_gate::settings::PdfDefaults;
use slint_gate::typst_engine::{Engine, TypesetRequest};

use super::strips::{STRIP_ROWS, Strips};
use crate::source::doc::Mark;

const NOTE: &str = "note.typ";

/// What the pages shown should look like.
#[derive(Debug, Clone, Copy)]
pub struct View {
    pub first: u32,
    pub last: u32,
    pub density: f64,
}

/// A compile to do. Keys are the times of the letters it covers.
pub struct Job {
    pub source: String,
    pub caret: u32,
    pub view: View,
    pub keys: Vec<Instant>,
    pub tokens: Vec<u64>,
    /// The number of the edit that `source` has.
    pub edit: u64,
}

impl Job {
    /// Take a newer job over: its text wins, and no key or token is lost.
    fn absorb(&mut self, mut newer: Job) {
        self.keys.append(&mut newer.keys);
        self.tokens.append(&mut newer.tokens);
        newer.keys = std::mem::take(&mut self.keys);
        newer.tokens = std::mem::take(&mut self.tokens);
        *self = newer;
    }
}

pub enum Msg {
    Typeset(Job),
    /// Draw the pages of this view that are missing, without a compile.
    Look {
        view: View,
        token: Option<u64>,
        /// Asked after a new layout, for pages that have no picture.
        fill: bool,
    },
    Caret {
        offset: u32,
    },
    /// A click on the picture of `revision`.
    Hit {
        revision: u32,
        page: u32,
        x: f64,
        y: f64,
    },
    /// Compare the strips of the view with whole pictures.
    Verify {
        reply: Sender<String>,
    },
}

/// The strips of one sheet that the UI has to take.
pub struct SheetUpdate {
    pub page: u32,
    pub height: u32,
    pub rows: u32,
    pub strips: Vec<(usize, SharedPixelBuffer<Rgba8Pixel>)>,
    /// How many strips the sheet has.
    pub count: usize,
}

/// Where the time of one typeset went.
#[derive(Debug, Clone, Copy)]
pub struct Timings {
    pub started: Instant,
    pub compile: f64,
    pub draw: f64,
    /// The rest of the engine call, the caret lookup with it.
    pub other: f64,
    /// Patching and copying the strips.
    pub strips: f64,
    pub done: Instant,
}

/// What a click found, with the text its offset points into.
pub struct Clicked {
    pub hit: PageHit,
    pub source: Arc<str>,
}

#[derive(Default)]
pub struct Answer {
    /// The revision of the pictures, with `pages`.
    pub revision: u32,
    /// The click was on a picture that is no longer the shown one.
    pub stale_click: bool,
    /// The answer to a request for the pages a new layout brought into view.
    pub filled: bool,
    /// Page sizes in points, when a compile changed or confirmed them.
    pub pages: Option<Vec<(f64, f64)>>,
    pub sheets: Vec<SheetUpdate>,
    /// Sheets that hold no picture any more.
    pub dropped: Vec<u32>,
    pub caret: Option<Option<Caret>>,
    pub message: Option<String>,
    pub hit: Option<Clicked>,
    pub keys: Vec<Instant>,
    pub tokens: Vec<u64>,
    pub timings: Option<Timings>,
    /// The diagnostics of the note, with the edit the compiled text had.
    pub marks: Option<(u64, Vec<Mark>)>,
}

struct Picture {
    hash: String,
    density: f64,
    strips: Strips,
}

struct Worker {
    engine: Engine,
    root: PathBuf,
    revision: u32,
    /// The revision of the last compile that gave pages, and its page hashes.
    shown: u32,
    /// The text of that compile, which a click answers into.
    source: Arc<str>,
    hashes: Vec<String>,
    pictures: HashMap<u32, Picture>,
    view: View,
}

fn millis(from: Instant, to: Instant) -> f64 {
    (to - from).as_secs_f64() * 1000.0
}

impl Worker {
    /// Put the patches on the strips. A rectangle goes only over the very
    /// picture it was compared with, otherwise its page is asked for whole.
    fn patch(&mut self, patches: &[PagePatch], pixels: &[u8], answer: &mut Answer) {
        let mut at = 0;
        let mut whole = Vec::new();
        for patch in patches {
            let length = patch.width as usize * patch.height as usize * 4;
            let rectangle = &pixels[at..at + length];
            at += length;
            let fresh = patch.base.is_none();
            if fresh {
                self.pictures.insert(
                    patch.page,
                    Picture {
                        hash: String::new(),
                        density: patch.density,
                        strips: Strips::new(patch.page_width, patch.page_height, STRIP_ROWS),
                    },
                );
            }
            let Some(picture) = self.pictures.get_mut(&patch.page) else {
                whole.push(patch.page);
                continue;
            };
            if !fresh && patch.base.as_deref() != Some(picture.hash.as_str()) {
                self.pictures.remove(&patch.page);
                whole.push(patch.page);
                continue;
            }
            let touched =
                picture
                    .strips
                    .apply(patch.x, patch.y, patch.width, patch.height, rectangle);
            picture.hash.clone_from(&patch.hash);
            answer.sheets.push(SheetUpdate {
                page: patch.page,
                height: picture.strips.height,
                rows: picture.strips.rows,
                count: picture.strips.buffers.len(),
                strips: touched
                    .into_iter()
                    .map(|index| (index, picture.strips.buffers[index].clone()))
                    .collect(),
            });
        }
        if !whole.is_empty() {
            let again = self
                .engine
                .page_pixels(self.shown, &whole, self.view.density);
            self.patch(&again.patches, &again.pixels, answer);
        }
    }

    /// Forget sheets far from the view, and those that show an old page.
    fn forget(&mut self, answer: &mut Answer) {
        let view = self.view;
        let hashes = &self.hashes;
        self.pictures.retain(|&page, picture| {
            let near = page + 1 >= view.first && page <= view.last + 1;
            let keep = near && hashes.get(page as usize) == Some(&picture.hash);
            if !keep {
                answer.dropped.push(page);
            }
            keep
        });
    }

    fn typeset(&mut self, job: Job) -> Answer {
        let started = Instant::now();
        self.view = job.view;
        self.revision += 1;
        let held = self
            .pictures
            .iter()
            .map(|(&page, picture)| HeldPicture {
                page,
                hash: picture.hash.clone(),
                density: picture.density,
            })
            .collect();
        let source: Arc<str> = job.source.as_str().into();
        let request = TypesetRequest {
            source: job.source,
            revision: self.revision,
            caret: Some(job.caret),
            first: job.view.first,
            last: job.view.last,
            held,
            density: job.view.density,
        };
        let mut answer = Answer {
            keys: job.keys,
            tokens: job.tokens,
            ..Answer::default()
        };
        let result = match self
            .engine
            .typeset(&self.root, NOTE, &request, &PdfDefaults::default())
        {
            Ok(result) => result,
            Err(error) => {
                answer.message = Some(error.to_string());
                return answer;
            }
        };
        let errors: Vec<&str> = result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.severity == "error")
            .map(|diagnostic| diagnostic.message.as_str())
            .collect();
        answer.message = Some(errors.join("; "));
        // Those of included files point into another text.
        answer.marks = Some((
            job.edit,
            result
                .diagnostics
                .iter()
                .filter(|diagnostic| diagnostic.file == NOTE)
                .map(|diagnostic| Mark {
                    start: diagnostic.start as usize,
                    end: diagnostic.end as usize,
                    error: diagnostic.severity == "error",
                })
                .collect(),
        ));
        // No pages means the compile failed: the last good page stays.
        if !result.pages.is_empty() {
            self.shown = result.revision;
            self.source = source;
            answer.revision = self.shown;
            answer.caret = Some(locate(&self.engine, self.shown, job.caret));
        }
        let called = Instant::now();
        if !result.pages.is_empty() {
            self.hashes = result.pages.iter().map(|page| page.hash.clone()).collect();
            answer.pages = Some(
                result
                    .pages
                    .iter()
                    .map(|page| (page.width, page.height))
                    .collect(),
            );
            self.patch(&result.patches, &result.pixels, &mut answer);
            self.forget(&mut answer);
        }
        let done = Instant::now();
        answer.timings = Some(Timings {
            started,
            compile: result.timings.compile_ms,
            draw: result.timings.draw_ms,
            other: millis(started, called) - result.timings.compile_ms - result.timings.draw_ms,
            strips: millis(called, done),
            done,
        });
        answer
    }

    fn look(&mut self, view: View, token: Option<u64>) -> Answer {
        self.view = view;
        let mut answer = Answer {
            tokens: token.into_iter().collect(),
            ..Answer::default()
        };
        let missing: Vec<u32> = (view.first..=view.last)
            .filter(|&page| {
                (page as usize) < self.hashes.len()
                    && self.pictures.get(&page).is_none_or(|picture| {
                        picture.hash != self.hashes[page as usize]
                            || (picture.density - view.density).abs() > 0.001
                    })
            })
            .collect();
        if !missing.is_empty() {
            let drawn = self.engine.page_pixels(self.shown, &missing, view.density);
            self.patch(&drawn.patches, &drawn.pixels, &mut answer);
        }
        self.forget(&mut answer);
        answer
    }

    fn hit(&self, revision: u32, page: u32, x: f64, y: f64) -> Answer {
        Answer {
            hit: self
                .engine
                .page_hit(revision, page, x, y)
                .map(|hit| Clicked {
                    hit,
                    source: self.source.clone(),
                }),
            stale_click: revision != self.shown,
            ..Answer::default()
        }
    }

    fn verify(&mut self) -> String {
        let pages: Vec<u32> = (self.view.first..=self.view.last)
            .filter(|&page| (page as usize) < self.hashes.len())
            .collect();
        let whole = self
            .engine
            .page_pixels(self.shown, &pages, self.view.density);
        let mut at = 0;
        let mut lines = Vec::new();
        for patch in &whole.patches {
            let length = patch.width as usize * patch.height as usize * 4;
            let truth = &whole.pixels[at..at + length];
            at += length;
            let held = self.pictures.get(&patch.page).map(|p| p.strips.bytes());
            let verdict = match held {
                None => "not held".to_string(),
                Some(held) if held.len() != truth.len() => "another size".to_string(),
                Some(held) => format!(
                    "{} bytes of {} differ",
                    held.iter().zip(truth).filter(|(a, b)| a != b).count(),
                    truth.len()
                ),
            };
            lines.push(format!("page {}: {verdict}", patch.page + 1));
        }
        if whole.patches.len() != pages.len() {
            lines.push(format!(
                "{} of {} pages drawn whole",
                whole.patches.len(),
                pages.len()
            ));
        }
        lines.join(", ")
    }

    fn run(mut self, messages: Receiver<Msg>, mut answer: impl FnMut(Answer)) {
        while let Ok(first) = messages.recv() {
            let mut waiting = vec![first];
            waiting.extend(messages.try_iter());
            for message in coalesce(waiting) {
                match message {
                    Msg::Typeset(job) => answer(self.typeset(job)),
                    Msg::Look { view, token, fill } => answer(Answer {
                        filled: fill,
                        ..self.look(view, token)
                    }),
                    Msg::Caret { offset } => answer(Answer {
                        caret: Some(locate(&self.engine, self.shown, offset)),
                        ..Answer::default()
                    }),
                    Msg::Hit {
                        revision,
                        page,
                        x,
                        y,
                    } => answer(self.hit(revision, page, x, y)),
                    Msg::Verify { reply } => {
                        // The receiver is gone only when the program is ending.
                        let _ = reply.send(self.verify());
                    }
                }
            }
        }
    }
}

/// Of the compiles that wait, one is done, with the newest text. It comes
/// first, so that what was asked about the newest page is answered from it.
/// A caret asked before a compile carries an offset of an older text, and
/// would be answered after it, so it is dropped. A click names the picture it
/// was on, and is answered as stale.
fn coalesce(waiting: Vec<Msg>) -> Vec<Msg> {
    let mut job: Option<Job> = None;
    let mut others = Vec::new();
    for message in waiting {
        match message {
            Msg::Typeset(newer) => {
                others.retain(|other| !matches!(other, Msg::Caret { .. }));
                match &mut job {
                    Some(job) => job.absorb(newer),
                    None => job = Some(newer),
                }
            }
            other => others.push(other),
        }
    }
    job.map(Msg::Typeset).into_iter().chain(others).collect()
}

/// Start the thread. `answer` is called on it.
pub fn start(root: PathBuf, answer: impl FnMut(Answer) + Send + 'static) -> Sender<Msg> {
    let (sender, messages) = channel();
    std::thread::spawn(move || {
        // Offline: a package is never downloaded.
        let online = Arc::new(AtomicBool::new(false));
        Worker {
            engine: Engine::with_packages(PackageSource::new(online)),
            root,
            revision: 0,
            shown: 0,
            source: Arc::from(""),
            hashes: Vec::new(),
            pictures: HashMap::new(),
            view: View {
                first: 0,
                last: 1,
                density: 1.0,
            },
        }
        .run(messages, answer);
    });
    sender
}

#[cfg(test)]
mod tests {
    use super::*;

    fn job(source: &str, key: Instant, token: u64) -> Msg {
        Msg::Typeset(Job {
            source: source.to_string(),
            caret: source.len() as u32,
            view: View {
                first: 0,
                last: 0,
                density: 1.0,
            },
            keys: vec![key],
            tokens: vec![token],
            edit: token,
        })
    }

    #[test]
    fn the_newest_text_wins_and_keeps_every_key_in_order() {
        let first = Instant::now();
        let second = first + std::time::Duration::from_millis(1);
        let third = first + std::time::Duration::from_millis(2);
        let merged = coalesce(vec![
            job("a", first, 1),
            job("ab", second, 2),
            job("abc", third, 3),
        ]);
        assert_eq!(merged.len(), 1);
        let Msg::Typeset(job) = &merged[0] else {
            panic!("the compile comes first");
        };
        assert_eq!(job.source, "abc");
        assert_eq!(job.caret, 3);
        assert_eq!(job.keys, [first, second, third]);
        assert_eq!(job.tokens, [1, 2, 3]);
        assert_eq!(job.edit, 3);
    }

    #[test]
    fn a_caret_asked_before_a_newer_text_is_dropped_and_a_later_one_kept() {
        let key = Instant::now();
        let merged = coalesce(vec![
            Msg::Caret { offset: 1 },
            job("a", key, 1),
            Msg::Caret { offset: 2 },
            job("ab", key, 2),
            Msg::Caret { offset: 3 },
        ]);
        assert!(matches!(
            merged[..],
            [Msg::Typeset(_), Msg::Caret { offset: 3 }]
        ));
    }
}
