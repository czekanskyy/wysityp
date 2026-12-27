# Runs of the implementer in round 5

The agent was stopped before its report. These are the outputs of its test runs, oldest first.

### 2026-12-27T17:44:12.646Z

```
        (caret, place.and_then(|derived| derived.1))
    }

    /// The code around something drawn from these bytes of the note.
    fn code_around(&self, range: &Range<usize>) -> Option<Range<usize>> {
        let source = self.note_source()?;
        code_at(source, range.start).or_else(|| code_at(source, range.start + 1))
    }

    fn file_name(&self, id: FileId) -> String {
        let path = id.vpath().get_without_slash();
        match id.root() {
            VirtualRoot::Package(package) => format!("{package}/{path}"),
            VirtualRoot::Project => path.to_string(),
        }
    }

    /// The target of a link, when it is a place that exists.
    fn target(&self, destination: &Destination) -> Option<PagePlace> {
        let position = match destination {
            Destination::Position(position) => *position,
            Destination::Location(location) => self.document.introspector().position(*location)?,
            Destination::Url(_) => return None,
        };
        let page = position.page.get() - 1;
        let (x, y) = (position.point.x.to_pt(), position.point.y.to_pt());
        if page >= self.document.pages().len() || !x.is_finite() || !y.is_finite() {
            return None;
        }
        Some(PagePlace {
            page: u32::try_from(page).ok()?,
            x,
            y,
        })
    }

    /// What a click at this point of this page leads to.
    pub fn hit(&self, page: u32, x: f64, y: f64) -> Option<PageHit> {
        let mut hit = self.clicked(page, x, y)?;
        hit.offset = hit.offset.map(|offset| self.mark.outward(offset));
        hit.code = hit
            .code
            .map(|code| self.mark.range(code.start as usize..code.end as usize));
        Some(hit)
    }

    fn clicked(&self, page: u32, x: f64, y: f64) -> Option<PageHit> {
        let index = page as usize;
        let sheet = self.document.pages().get(index)?;
        if !x.is_finite() || !y.is_finite() {
            return None;
        }
        let mut probe = Probe {
            click: point(x, y),
            note: self.note,
            syntax: self.syntax(),
            text: self.text(),
            letter: None,
            other: None,
            link: None,
            hyphen: None,
            cut: false,
            left: self.budget,
        };
        probe.frame(&sheet.frame, Transform::identity());
        let mut hit = PageHit::default();
        match probe.link {
            Some(Destination::Url(url)) => hit.link = Some(url.as_str().to_string()),
            Some(other) => hit.target = self.target(other),
            None => {}
        }
        // A letter wins over any shape or image at the point.
        let letter = probe.letter.is_some();
        match probe.letter.or(probe.other) {
            Some(met) if met.file == self.note => {
                let offset = if letter {
                    self.nearest_stop(&met)
                } else {
                    met.range.start
                };
                hit.offset = Some(offset as u32);
                hit.code = self.code_around(&met.range).map(source_range);
            }
            Some(met) => hit.file = Some(self.file_name(met.file)),
            None if probe.cut => {}
            None => {
                hit.offset = self.nearest_end(index, x, y).map(|offset| offset as u32);
                hit.code = hit.offset.and_then(|offset| {
                    code_at(self.note_source()?, offset as usize).map(source_range)
                });
            }
        }
        let empty = hit.offset.is_none()
            && hit.file.is_none()
            && hit.link.is_none()
            && hit.target.is_none();
        (!empty).then_some(hit)
    }

    /// The offset a click on a letter of the note answers: the nearest of
    /// its ends, or of the places between the characters of a ligature.
    fn nearest_stop(&self, met: &Met) -> usize {
        let text = self.text().get(met.range.clone()).unwrap_or_default();
        let inner = ligature(text);
        if inner.is_empty() {
            return if met.along > 0.5 {
                met.range.end
            } else {
                met.range.start
            };
        }
        let nth = (met.along * inner.len() as f64).round() as usize;
        inner
            .get(nth)
            .map_or(met.range.end, |at| met.range.start + at)
    }

    /// The letters of a line that moves and clicks end at: those of direct
    /// text, or all of the note's when the line has none.
    fn chosen<'a>(
        &'a self,
        page: usize,
        line: &'a Line,
    ) -> impl Iterator<Item = (Spot, &'a Run, &'a Letter)> {
        let direct = self.noted(page, line).any(|(_, run, _)| run.direct);
        self.noted(page, line)
            .filter(move |(_, run, _)| run.direct || !direct)
    }

    /// The stops at the left and right ends of a line. When something not in
    /// the direct text is drawn past one of them, such as what a call or a
    /// reference draws, the end is on the far side of what is written there.
    fn ends(&self, page: usize, line: &Line) -> Option<(Stop, Stop)> {
        let left = self
            .chosen(page, line)
            .min_by(|a, b| a.1.bounds(a.2).left.total_cmp(&b.1.bounds(b.2).left))?;
        let right = self
            .chosen(page, line)
            .max_by(|a, b| a.1.bounds(a.2).right.total_cmp(&b.1.bounds(b.2).right))?;
        let stop = |spot: Spot, offset: usize, part: f64| Stop {
            x: self.caret_on(spot, part).x,
            offset,
            spot,
        };
        let range = left.2.range();
        let mut start = if left.1.empty || left.2.added() {
            stop(left.0, range.end, if left.1.empty { 0.0 } else { 1.0 })
        } else {
            stop(left.0, range.start, 0.0)
        };
        let part = if right.1.empty { 0.0 } else { 1.0 };
        let mut end = stop(right.0, right.2.range().end, part);
        let Some(source) = self.note_source() else {
         
```

### 2026-12-27T17:48:58.438Z

```
37
footnote+short 1: 10 blank at 53 `~Początek~~Z` p0 30,27 is over 27..40
footnote+short 1: 10 blank at 64 `~Zdanie z pr` p0 30,38 is over 27..40
footnote+short 1: 10 blank at 104 `~Środek~~Kró` p0 30,58 is over 48..60
footnote+short 1: 10 blank at 113 `~Krótko~~Kon` p0 30,78 is over 68..81
footnote+short 1: 10 blank at 122 `~Koniec~` p0 30,99 is over 89..101
pagebreak+fraction 1 bare: 10 blank at 53 `~#pagebreak(` p1 30,27 is over 27..40
pagebreak+fraction 1 bare: 10 blank at 67 `~Środek~~$ a` p1 30,27 is over 27..40
pagebreak+fraction 1 bare: 10 blank at 76 `~$ a/b = c $` p1 30,36 is over 27..40
pagebreak+fraction 1 bare: 10 blank at 89 `` p1 30,67 is over 61..72
pagebreak+fraction 1 bare: 11 a space at 88 `~` leaves the caret at p1 164,54
fraction+equation 2: 10 blank at 65 `~Początek~~$` p0 30,27 is over 27..40
fraction+equation 2: 10 blank at 76 `~$ a/b = c $` p0 30,36 is over 27..40
fraction+equation 2: 10 blank at 89 `~Środek~~$ E` p0 85,67 is over 61..72
fraction+equation 2: 10 blank at 98 `~$ E = m c^2` p0 30,92 is over 81..94
fraction+equation 2: 10 blank at 113 `~Koniec~` p0 30,112 is over 103..115
fraction+equation 2: 11 a space at 88 `~~Środek~~$ ` leaves the caret at p0 101,54
fraction+equation 2: 11 a space at 112 `~~Koniec~` leaves the caret at p0 109,103
centred+backslash 2: 10 blank at 65 `~Początek~~#` p0 30,27 is over 27..40
centred+backslash 2: 10 blank at 76 `~#align(cent` p0 30,38 is over 27..40
centred+backslash 2: 10 blank at 104 `~Środek~~Wie` p0 30,58 is over 48..60
centred+backslash 2: 10 blank at 113 `~Wiersz złam` p0 30,78 is over 68..81
centred+backslash 2: 10 blank at 132 `~Koniec~` p0 30,99 is over 89..101
centred+backslash 2: 11 a space at 103 `~~Środek~~Wi` leaves the caret at p0 110,48
list+heading 1: 10 blank at 53 `~Początek~~-` p0 30,27 is over 27..40
list+heading 1: 10 blank at 64 `~- raz~  - w` p0 30,38 is over 27..40
list+heading 1: 10 blank at 91 `~Środek~~== ` p0 30,87 is over 77..89
list+heading 1: 10 blank at 100 `~== Nagłówek` p0 30,109 is over 119..134
list+heading 1: 10 blank at 115 `~Koniec~` p0 30,129 is over 119..134
include+table 2: 10 blank at 65 `~Początek~~#` p0 30,27 is over 27..40
include+table 2: 11 a space at 147 `~~Koniec~` leaves the caret at p0 84,108
blanks+short 1: 10 blank at 53 `~Początek~~~` p0 30,27 is over 27..40
blanks+short 1: 10 blank at 64 `~~~~Środek~~` p0 30,31 is over 27..40
blanks+short 1: 10 blank at 65 `~~~Środek~~K` p0 30,36 is over 27..40
blanks+short 1: 10 blank at 66 `~~Środek~~Kr` p0 30,40 is over 48..60
blanks+short 1: 10 blank at 67 `~Środek~~Kró` p0 30,44 is over 48..60
blanks+short 1: 10 blank at 76 `~Krótko~~Kon` p0 30,58 is over 48..60
blanks+short 1: 10 blank at 85 `~Koniec~` p0 30,78 is over 68..81
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace
test result: FAILED. 0 passed; 1 failed; 1 ignored; 0 measured; 552 filtered out; finished in 39.70s
error: test failed, to rerun pass `--lib`
33
lecture: 10 blank at 129 `~#align(cent` p0 30,27 is over 27..40
lecture: 10 blank at 165 `~= Wstęp~~Pi` p0 30,42 is over 53..71
lecture: 10 blank at 175 `~Pierwszy ak` p0 30,65 is over 53..71
lecture: 10 blank at 418 `~- punkt pie` p0 30,155 is over 145..157
lecture: 10 blank at 475 `~+ krok pier` p0 30,204 is over 194..206
lecture: 10 blank at 505 `~Wzór w tekś` p0 30,239 is over 229..241
lecture: 10 blank at 548 `~$ E = m c^2` p0 30,260 is over 249..262
lecture: 10 blank at 563 `~#image(byte` p0 30,281 is over 271..284
lecture: 10 blank at 775 `~Zdanie z pr` p1 30,73 is over 63..75
lecture: 10 blank at 824 `~Wymuszone \` p1 30,94 is over 83..96
lecture: 10 blank at 870 `~== Druga cz` p2 30,29 is over 27..42
lecture: 10 blank at 889 `~Tekst po ła` p2 30,36 is over 27..42
lecture: 11 a space at 164 `~~= Wstęp~~P` leaves the caret at p0 172,27
lecture: 11 a space at 562 `~~#image(byt` leaves the caret at p0 151,271
lecture: 11 a space at 774 `~~Zdanie z p` leaves the caret at p1 191,63
equations: 10 blank at 53 `~Tekst przed` p0 30,27 is over 27..40
equations: 10 blank at 155 `~$ a/b = c $` p0 30,51 is over 42..54
equations: 10 blank at 168 `~Dalej~~$ su` p0 30,81 is over 76..87
```

### 2026-12-27T17:50:50.331Z

```
9
lecture: 11 a space at 164 `~~= Wstęp~~P` leaves the caret at p0 172,27
lecture: 11 a space at 562 `~~#image(byt` leaves the caret at p0 151,271
lecture: 11 a space at 774 `~~Zdanie z p` leaves the caret at p1 191,63
equations: 10 blank at 175 `~$ sum_(i=1)` p0 30,110 is over 116..123
equations: 10 blank at 198 `~Potem~~$ ma` p0 30,141 is over 140..148
equations: 11 a space at 167 `~~Dalej~~$ s` leaves the caret at p0 164,68
equations: 11 a space at 197 `~~Potem~~$ m` leaves the caret at p0 171,126
equations: 11 a space at 225 `~~Krótko~~$ ` leaves the caret at p0 166,187
equations: 11 a space at 444 `~` leaves the caret at p1 183,52
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace
test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 553 filtered out; finished in 47.11s
error: test failed, to rerun pass `--lib`
```

### 2026-12-27T17:52:46.472Z

```
thread 'page_map::tests::a_heading_with_a_match_answers_both_in_the_outline_and_in_place' (1704) panicked at src\page_map.rs:6540:17:
assertion `left == right` failed: ala 0
  left: 32
 right: 7
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace
--
thread 'page_map::tests::a_caret_after_a_show_rule_match_is_at_its_letter' (34696) panicked at src\page_map.rs:6530:9:
179.15013885498047 is not 139.13214173228346

---- page_map::tests::a_click_after_a_show_rule_match_answers_the_letter_under_it stdout ----

thread 'page_map::tests::a_click_after_a_show_rule_match_answers_the_letter_under_it' (34252) panicked at src\page_map.rs:6519:17:
assertion `left == right` failed: Typst in "#show \"Typst\": strong\nKurs Typst na wydziale\n"
  left: 22
 right: 27

--
thread 'page_map::tests::a_click_far_into_a_very_long_paragraph_answers_the_letter' (4696) panicked at src\page_map.rs:6557:13:
assertion `left == right` failed: Koniec
  left: 0
 right: 68413

--
thread 'page_map::tests::a_click_on_recased_text_answers_the_letter_it_came_from' (41056) panicked at src\page_map.rs:6587:13:
assertion `left == right` failed: b of "#lower[İAB] c\n"
  left: 11
 right: 10

--
test result: FAILED. 0 passed; 5 failed; 0 ignored; 0 measured; 554 filtered out; finished in 5.84s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T17:55:46.065Z

```
warning: unused variable: `glyph_text`
    --> src\page_map.rs:1521:22
     |
1521 |             let Some(glyph_text) = told(text, glyph) else {
     |                      ^^^^^^^^^^ help: if this is intentional, prefix it with an underscore: `_glyph_text`
--
thread 'page_map::tests::a_heading_with_a_match_answers_both_in_the_outline_and_in_place' (22360) panicked at src\page_map.rs:6703:17:
assertion `left == right` failed: ala 0
  left: 35
 right: 7
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace
--
thread 'page_map::tests::a_line_too_long_for_its_glyphs_to_count_answers_without_a_panic' (33272) panicked at src\page_map.rs:6198:13:
65557

---- page_map::tests::some_pairs_of_fragments_keep_the_rules_of_places_and_moves stdout ----

thread 'page_map::tests::some_pairs_of_fragments_keep_the_rules_of_places_and_moves' (5164) panicked at src\page_map.rs:5985:9:
5
pagebreak+fraction 1 bare: 11 a space at 88 `~` leaves the caret at p1 164,54
fraction+equation 2: 11 a space at 88 `~~Środek~~$ ` leaves the caret at p0 101,54
fraction+equation 2: 11 a space at 112 `~~Koniec~` leaves the caret at p0 109,103
--
thread 'page_map::tests::a_whole_lecture_note_keeps_the_rules_of_places_and_moves' (3940) panicked at src\page_map.rs:5805:9:
9
lecture: 11 a space at 164 `~~= Wstęp~~P` leaves the caret at p0 172,27
lecture: 11 a space at 562 `~~#image(byt` leaves the caret at p0 151,271
lecture: 11 a space at 774 `~~Zdanie z p` leaves the caret at p1 191,63
--
test result: FAILED. 121 passed; 4 failed; 2 ignored; 0 measured; 432 filtered out; finished in 76.64s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T17:57:42.119Z

```
thread 'page_map::tests::some_pairs_of_fragments_keep_the_rules_of_places_and_moves' (28320) panicked at src\page_map.rs:5986:9:
5
pagebreak+fraction 1 bare: 11 a space at 88 `~` leaves the caret at p1 164,54
fraction+equation 2: 11 a space at 88 `~~Środek~~$ ` leaves the caret at p0 101,54
fraction+equation 2: 11 a space at 112 `~~Koniec~` leaves the caret at p0 109,103
--
thread 'page_map::tests::a_whole_lecture_note_keeps_the_rules_of_places_and_moves' (21352) panicked at src\page_map.rs:5806:9:
9
lecture: 11 a space at 164 `~~= Wstęp~~P` leaves the caret at p0 172,27
lecture: 11 a space at 562 `~~#image(byt` leaves the caret at p0 151,271
lecture: 11 a space at 774 `~~Zdanie z p` leaves the caret at p1 191,63
--
test result: FAILED. 123 passed; 2 failed; 2 ignored; 0 measured; 432 filtered out; finished in 78.40s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:05:31.558Z

```
thread 'page_map::tests::a_blank_line_after_an_outline_is_between_its_entries_and_what_follows' (27824) panicked at src\page_map.rs:6797:9:
CaretPlace { page: 0, x: 70.86614173228347, y: 104.03004168421828, height: 17.555999565124512 } 125.06314173228347 154.79614173228347
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace

--
thread 'page_map::tests::a_space_after_a_closing_marker_moves_the_caret' (5884) panicked at src\page_map.rs:6811:17:
"*abc*   " 6: CaretPlace { page: 0, x: 87.52014255523682, y: 68.12714385986328, height: 12.539999723434448 }

---- page_map::tests::a_blank_line_after_a_call_is_under_all_that_it_drew stdout ----
--
thread 'page_map::tests::a_blank_line_after_a_call_is_under_all_that_it_drew' (27308) panicked at src\page_map.rs:6777:13:
trzy: CaretPlace { page: 0, x: 70.86614173228347, y: 87.66914164836012, height: 12.540000000000001 } 799.5214645669291


--
test result: FAILED. 0 passed; 3 failed; 0 ignored; 0 measured; 559 filtered out; finished in 1.27s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:05:58.303Z

```
thread 'page_map::tests::a_blank_line_after_a_call_is_under_all_that_it_drew' (7420) panicked at src\page_map.rs:6779:13:
trzy: CaretPlace { page: 0, x: 70.86614173228347, y: 87.66914164836012, height: 12.540000000000001 } 111.88014173228346
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace

--
test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 561 filtered out; finished in 1.06s

error: test failed, to rerun pass `--lib`
warning: in the working copy of 'src-tauri/src/page_map.rs', LF will be replaced by CRLF the next time Git touches it
b25f142 test: blank lines under calls and spaces after closing markers
```

### 2026-12-27T18:07:37.064Z

```
thread 'page_map::tests::a_blank_line_after_an_outline_is_between_its_entries_and_what_follows' (23320) panicked at src\page_map.rs:6806:9:
CaretPlace { page: 0, x: 70.86614173228347, y: 104.03004168421828, height: 17.555999565124512 } 125.06314173228347 154.79614173228347
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace

---- page_map::tests::a_blank_line_after_a_call_is_under_all_that_it_drew stdout ----

thread 'page_map::tests::a_blank_line_after_a_call_is_under_all_that_it_drew' (33808) panicked at src\page_map.rs:6786:13:
trzy: CaretPlace { page: 0, x: 70.86614173228347, y: 87.66914164836012, height: 12.540000000000001 } 111.88014173228346

---- page_map::tests::a_whole_lecture_note_keeps_the_rules_of_places_and_moves stdout ----

thread 'page_map::tests::a_whole_lecture_note_keeps_the_rules_of_places_and_moves' (6760) panicked at src\page_map.rs:5813:9:
2
equations: 10 blank at 175 `~$ sum_(i=1)` p0 30,110 is over 116..123
equations: 10 blank at 198 `~Potem~~$ ma` p0 30,141 is over 140..148


failures:
--
test result: FAILED. 125 passed; 3 failed; 2 ignored; 0 measured; 432 filtered out; finished in 75.44s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:09:59.215Z

```
thread 'page_map::tests::a_caret_after_a_page_break_is_where_the_text_will_go_on' (12624) panicked at src\page_map.rs:5095:9:
assertion `left == right` failed
  left: 0
 right: 1
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace

---- page_map::tests::a_whole_lecture_note_keeps_the_rules_of_places_and_moves stdout ----

thread 'page_map::tests::a_whole_lecture_note_keeps_the_rules_of_places_and_moves' (39800) panicked at src\page_map.rs:5900:9:
7
lecture: 2 back at 870 `~== Druga cz`: p1 30,133 after p2 54,27
equations: 4 LineStart from 205 `~$ mat(1, 0;` p0 30,207: Some(("p0 30,172", "p0 30,172"))
equations: 4 LineEnd from 205 `~$ mat(1, 0;` p0 30,207: Some(("p0 30,172", "p0 30,172"))
equations: 2 back at 206 `$ mat(1, 0; `: p0 158,187 after p0 30,207
equations: 2 back at 388 `~#figure(tab`: p0 30,306 after p1 140,32
equations: 10 blank at 175 `~$ sum_(i=1)` p0 30,110 is over 116..123
equations: 10 blank at 198 `~Potem~~$ ma` p0 30,141 is over 140..148


failures:
--
test result: FAILED. 126 passed; 2 failed; 2 ignored; 0 measured; 432 filtered out; finished in 75.38s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:12:01.671Z

```
thread 'page_map::tests::a_whole_lecture_note_keeps_the_rules_of_places_and_moves' (30252) panicked at src\page_map.rs:5916:9:
1
equations: 10 blank at 175 `~$ sum_(i=1)` p0 30,110 is over 116..123
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
--
test result: FAILED. 127 passed; 1 failed; 2 ignored; 0 measured; 432 filtered out; finished in 77.43s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:13:51.330Z

```
thread 'page_map::tests::a_whole_lecture_note_keeps_the_rules_of_places_and_moves' (8404) panicked at src\page_map.rs:5917:9:
1
equations: 10 blank at 175 `~$ sum_(i=1)` p0 30,110 is over 116..123
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
--
test result: FAILED. 127 passed; 1 failed; 2 ignored; 0 measured; 432 filtered out; finished in 77.65s
```

### 2026-12-27T18:14:58.407Z

```
      1 
      1 1
     18 low None
      9 side 0 above 105.23999786376953 below 105.23999786376953 95.40599822998047..107.94599795341492 src 173 size 11
      9 side 0 above 134.56269973754883 below 134.56269973754883 125.69669956207277..136.69669980049133 src 178 size 11
      9 side 0 above 66.97099961090089 below 66.97099961090089 53.2033995513916..70.75939954566957 src 173 size 11
      9 side 0 above 82.45899963378906 below 82.45899963378906 72.625..85.16499972343445 src 176 size 11
      1 thread 'page_map::tests::a_whole_lecture_note_keeps_the_rules_of_places_and_moves' (41860) panicked at src\page_map.rs:5924:9:
```

### 2026-12-27T18:16:56.923Z

```
test result: ok. 128 passed; 0 failed; 2 ignored; 0 measured; 432 filtered out; finished in 76.50s
```

### 2026-12-27T18:19:24.442Z

```
thread 'page_map::tests::a_list_reads_an_item_only_when_its_body_is_drawn' (9808) panicked at src\page_map.rs:6954:9:
500 spans
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace

--
thread 'page_map::tests::a_show_rule_with_columns_makes_columns' (33768) panicked at src\page_map.rs:7009:9:
assertion failed: columned("#show: columns.with(2)\n")

---- page_map::tests::a_selection_covers_all_the_pages_asked_for stdout ----
--
thread 'page_map::tests::a_selection_covers_all_the_pages_asked_for' (41472) panicked at src\page_map.rs:7046:9:
assertion `left == right` failed
  left: 32
 right: 40
--
thread 'page_map::tests::a_selection_inside_a_ligature_takes_its_share' (22544) panicked at src\page_map.rs:7037:9:
6.159999847412109 is not 3.08

---- page_map::tests::a_selection_leaves_out_the_words_between_what_it_selects stdout ----
--
thread 'page_map::tests::a_selection_leaves_out_the_words_between_what_it_selects' (26104) panicked at src\page_map.rs:7020:9:
assertion `left == right` failed: [PageRect { page: 0, x: 70.86614227294922, y: 68.2701416015625, width: 42.04200315475464, height: 12.539999723434448 }]
  left: 1
 right: 2
--
thread 'page_map::tests::an_empty_note_starts_at_the_margins_of_its_page_rule' (32064) panicked at src\page_map.rs:7001:13:
margin: 2cm: CaretPlace { page: 0, x: 56.69291338582677, y: 71.09191338582677, height: 12.540000000000001 }

---- page_map::tests::down_at_the_end_of_a_table_does_not_go_up_to_its_other_cell stdout ----
--
thread 'page_map::tests::down_at_the_end_of_a_table_does_not_go_up_to_its_other_cell' (30152) panicked at src\page_map.rs:6965:9:
CaretPlace { page: 0, x: 104.67614310557448, y: 73.27014201457106, height: 12.539999723434448 } from CaretPlace { page: 0, x: 75.86614173228347, y: 102.04614203745925, height: 12.539999723434448 }

---- page_map::tests::down_from_a_small_word_before_a_big_one_goes_to_the_end_of_the_note stdout ----
--
thread 'page_map::tests::down_from_a_small_word_before_a_big_one_goes_to_the_end_of_the_note' (13064) panicked at src\page_map.rs:6986:9:
assertion `left == right` failed
  left: 1
 right: 22
--
thread 'page_map::tests::down_under_an_uneven_table_in_columns_keeps_x' (9636) panicked at src\page_map.rs:6977:9:
100.68714278513991 is not 100

---- page_map::tests::home_and_end_work_after_a_picture_that_ends_a_line stdout ----
--
thread 'page_map::tests::home_and_end_work_after_a_picture_that_ends_a_line' (26328) panicked at src\page_map.rs:7056:9:
assertion `left == right` failed
  left: 31
 right: 0
--
test result: FAILED. 128 passed; 10 failed; 2 ignored; 0 measured; 432 filtered out; finished in 77.45s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:20:01.351Z

```
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 571 filtered out; finished in 1.56s

3400:        let other_column = stood.map(|at| &lines[at]).and_then(|current| {
3401-            column(page, &|line| {
3402-                !across(current, line)
3403-                    && !same(line)
3404-                    && if up {
3405-                        line.first < current.first
3406-                    } else {
3407-                        line.first > current.first
3408-                    }
3409-            })
3410-        });
3411-        let other_column = other_column.map(|(page, line)| (page, line, true));
3412-        other_column.or_else(|| {
3413-            let next = if up {
3414-                (0..page).rev().find_map(|other| column(other, &|_| true))
3415-            } else {
3416-                (page + 1..self.document.pages().len()).find_map(|other| column(other, &|_| true))
3417-            };
3418-            next.map(|(page, line)| (page, line, true))
3419-        })
3420-    }
3421-
3422-    /// The caret of a stop of a line.
3423-    fn caret_on_line(&self, page: usize, line: &Line, stop: &Stop) -> CaretPlace {
3424-        let (run, letter) = self.item(stop.spot);
```

### 2026-12-27T18:21:44.814Z

```
thread 'page_map::tests::a_show_rule_with_columns_makes_columns' (11164) panicked at src\page_map.rs:7023:9:
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace
thread 'page_map::tests::a_selection_covers_all_the_pages_asked_for' (22644) panicked at src\page_map.rs:7060:9:
thread 'page_map::tests::a_selection_inside_a_ligature_takes_its_share' (17788) panicked at src\page_map.rs:7051:9:
thread 'page_map::tests::a_selection_leaves_out_the_words_between_what_it_selects' (21204) panicked at src\page_map.rs:7034:9:
thread 'page_map::tests::an_empty_note_starts_at_the_margins_of_its_page_rule' (16388) panicked at src\page_map.rs:7015:13:
margin: 2cm: CaretPlace { page: 0, x: 56.69291338582677, y: 71.09191338582677, height: 12.540000000000001 }
thread 'page_map::tests::down_from_a_small_word_before_a_big_one_goes_to_the_end_of_the_note' (36644) panicked at src\page_map.rs:7000:9:
thread 'page_map::tests::home_and_end_work_after_a_picture_that_ends_a_line' (4712) panicked at src\page_map.rs:7070:9:
test result: FAILED. 131 passed; 7 failed; 2 ignored; 0 measured; 432 filtered out; finished in 77.25s
error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:22:38.781Z

```
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 571 filtered out; finished in 7.37s
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 571 filtered out; finished in 7.52s
```

### 2026-12-27T18:23:16.262Z

```
thread 'page_map::tests::an_empty_note_starts_at_the_margins_of_its_page_rule' (19452) panicked at src\page_map.rs:7017:13:
margin: (x: 30pt, y: 1in): CaretPlace { page: 0, x: 30.0, y: 30.000000000000004, height: 12.540000000000001 }
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace
--
test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 571 filtered out; finished in 2.17s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:24:12.413Z

```
warning: in the working copy of 'src-tauri/src/page_map.rs', LF will be replaced by CRLF the next time Git touches it
test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 570 filtered out; finished in 5.71s
```

### 2026-12-27T18:24:36.736Z

```
warning: unused import: `crate::page_pixels`
  --> src\page_map.rs:25:5
   |
25 | use crate::page_pixels;
--
thread 'page_map::tests::home_and_end_work_after_a_picture_that_ends_a_line' (5096) panicked at src\page_map.rs:7163:9:
assertion `left == right` failed
  left: 31
 right: 0
--
test result: FAILED. 3 passed; 1 failed; 0 ignored; 0 measured; 568 filtered out; finished in 1.11s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:25:28.926Z

```
thread 'page_map::tests::home_works_after_a_picture_that_ends_a_line' (33152) panicked at src\page_map.rs:7138:13:
assertion `left == right` failed: Ala #image("a.svg", width: 1cm)
  left: 31
 right: 4
--
test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 571 filtered out; finished in 1.16s

error: test failed, to rerun pass `--lib`
 src-tauri/src/page_map.rs | 18 ++++++++++++------
 1 file changed, 12 insertions(+), 6 deletions(-)
e3b185c test: Home after a picture goes to where its line starts
 src-tauri/src/page_map.rs | 38 +++++++++++++++++++++++++++++++++-----
 1 file changed, 33 insertions(+), 5 deletions(-)
```

### 2026-12-27T18:26:27.046Z

```
page_map::tests::a_selection_inside_a_ligature_takes_its_share --- FAILED
.... 75/140
page_map::tests::a_selection_leaves_out_the_words_between_what_it_selects --- FAILED
....................i.......................i...................
failures:

---- page_map::tests::a_selection_inside_a_ligature_takes_its_share stdout ----

thread 'page_map::tests::a_selection_inside_a_ligature_takes_its_share' (13980) panicked at src\page_map.rs:7178:9:
6.159999847412109 is not 3.08
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace

---- page_map::tests::a_selection_leaves_out_the_words_between_what_it_selects stdout ----

thread 'page_map::tests::a_selection_leaves_out_the_words_between_what_it_selects' (23892) panicked at src\page_map.rs:7161:9:
assertion `left == right` failed: [PageRect { page: 0, x: 70.86614227294922, y: 68.2701416015625, width: 42.04200315475464, height: 12.539999723434448 }]
  left: 1
 right: 2
--
failures:
    page_map::tests::a_selection_inside_a_ligature_takes_its_share
    page_map::tests::a_selection_leaves_out_the_words_between_what_it_selects

test result: FAILED. 136 passed; 2 failed; 2 ignored; 0 measured; 432 filtered out; finished in 33.82s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:27:27.692Z

```
warning: in the working copy of 'src-tauri/src/page_map.rs', LF will be replaced by CRLF the next time Git touches it
3685-const LIGATURE: usize = 16;
3686-
3687-/// Where each character of a ligature starts, none for other text.
3688:fn ligature(text: &str) -> Vec<usize> {
3689-    let letters = text.len() <= 4 * LIGATURE
3690-        && text.chars().all(char::is_alphabetic)
3691-        && (2..=LIGATURE).contains(&text.chars().count());
3692-    if !letters {
3693-        return Vec::new();
3694-    }
3695-    text.char_indices().map(|(at, _)| at).collect()
3696-}
3697-
3698-fn source_range(range: Range<usize>) -> SourceRange {
3699-    SourceRange {
3700-        start: range.start as u32,
3701-        end: range.end as u32,
3702-    }
3703-}
3704-
3705-/// Whether a point is in the rectangle of this size at this position.
3706-fn inside(point: Point, at: Point, size: Size) -> bool {
3707-    point.x >= at.x && point.x <= at.x + size.x && point.y >= at.y && point.y <= at.y + size.y
3708-}
3709-
3710-/// Whether the point is on the fill or the stroke of the shape. The stroke is
test result: ok. 138 passed; 0 failed; 2 ignored; 0 measured; 432 filtered out; finished in 34.59s
```

### 2026-12-27T18:46:25.527Z

```
test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 571 filtered out; finished in 608.37s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:56:16.049Z

```
test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 571 filtered out; finished in 608.37s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T18:56:20.255Z

```
2088 notes, 443 broken rules
rule 10 2 notes 2 [('heading', 2), ('outline', 2)]
      heading+outline 1 | 10 blank at 79 `~�rodek~~#ou` p0 30,127 is over 133..145
      heading+outline 2 | 10 blank at 91 `~�rodek~~#ou` p0 30,127 is over 133..145
rule 11 130 notes 128 [('block', 130), ('pagebreak', 8), ('enum', 4), ('outline', 4), ('backslash', 4), ('table', 4), ('inline', 4), ('list', 4), ('code', 4), ('bold', 4)]
      backslash+block 1 | 11 a space at 141 `~~Koniec~` leaves the caret at p0 73,109
      block+code 2 | 11 a space at 125 `~~�rodek~~Kr` leaves the caret at p0 73,68
      block+inline 1 | 11 a space at 113 `~~�rodek~~Su` leaves the caret at p0 73,68
      block+table 2 | 11 a space at 125 `~~�rodek~~#t` leaves the caret at p0 73,68
      equation+block 1 | 11 a space at 137 `~~Koniec~` leaves the caret at p0 73,111
      margin+block | 11 a space at 125 `~` leaves the caret at p0 100,75
rule 2 152 notes 144 [('quote', 130), ('pagebreak', 13), ('figure', 10), ('image', 8), ('include', 7), ('outline', 6), ('colbreak', 6), ('heading', 6), ('margin', 5), ('line', 5)]
      backslash+quote 1 | 2 back at 137 `S�owa cytatu`: p0 41,102 after p0 222,119
      figure+pagebreak 1 bare | 2 back at 53 `~#figure(rec`: p0 30,30 after p0 122,46
      list+quote 2 | 2 back at 157 `S�owa cytatu`: p0 41,131 after p0 97,148
      quote+caption 1 | 2 back at 109 `S�owa cytatu`: p0 41,61 after p0 222,78
      quote+image 1 | 2 back at 109 `S�owa cytatu`: p0 41,61 after p0 222,78
      quote+quote 2 | 2 back at 190 `S�owa cytatu`: p0 41,139 after p0 97,156
rule 3 144 notes 70 [('uneven', 66), ('quote', 8), ('pagebreak', 5), ('colbreak', 3), ('image', 2), ('inline', 2), ('margin', 2), ('code', 2), ('block', 2), ('table', 2)]
      colbreak+uneven 2 bare | 3 Down ends at 132 ``
      strong+uneven between | 3 Down misses p0 line at 77
      uneven+cases 2 | 3 Down misses p0 line at 77
      uneven+figure 1 | 3 Down misses p0 line at 77
      uneven+inline 1 | 3 Down misses p0 line at 77
      uneven+paragraph 1 | 3 Down misses p0 line at 77
rule 5 2 notes 2 [('heading', 2), ('outline', 2)]
      heading+outline 1 | 5 click at 78 `~~�rodek~~#o` p0 88,112 answers 68 `Nag��wek~~�r` at p0 43,112
      heading+outline 2 | 5 click at 90 `~~�rodek~~#o` p0 88,112 answers 80 `Nag��wek~~�r` at p0 43,112
rule 8 4 notes 2 [('uneven', 2), ('pagebreak', 1), ('colbreak', 1)]
      colbreak+uneven 2 bare | 8 Down from 120 `trzy], [b])~` p0 160,82 turns x 155 into 189
      colbreak+uneven 2 bare | 8 Down from 124 `], [b])~` p0 178,82 turns x 300 into 194
      pagebreak+uneven 2 bare | 8 Down from 121 `trzy], [b])~` p1 35,82 turns x 30 into 64
      pagebreak+uneven 2 bare | 8 Down from 125 `], [b])~` p1 53,82 turns x 300 into 69
rule 9 9 notes 3 [('blanks', 3), ('pagebreak', 2), ('colbreak', 1)]
      blanks+colbreak 2 bare | 9 one place for two blank lines at 66 `~~~�rodek~~#`: p0 30,27
      blanks+colbreak 2 bare | 9 one place for two blank lines at 67 `~~�rodek~~#c`: p0 30,27
      blanks+colbreak 2 bare | 9 one place for two blank lines at 68 `~�rodek~~#co`: p0 30,27
      blanks+pagebreak 1 bare | 9 one place for two blank lines at 54 `~~~�rodek~~#`: p0 30,27
      blanks+pagebreak 1 bare | 9 one place for two blank lines at 55 `~~�rodek~~#p`: p0 30,27
      blanks+pagebreak 1 bare | 9 one place for two blank lines at 56 `~�rodek~~#pa`: p0 30,27
```

### 2026-12-27T18:57:08.298Z

```
running 1 test
line p0 y37 x30..70 first 0
line p0 y63 x35..118 first 8
line p0 y88 x30..61 first 25
0 p0 30.0,27.4 kept None
85 p0 35.0,52.8 kept Some(30.0)
112 p0 30.0,78.3 kept Some(30.0)
119 p0 30.0,92.7 kept Some(30.0)
.
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 572 filtered out; finished in 1.19s
```

### 2026-12-27T18:57:36.060Z

```
running 1 test
line p0 y37 x30..70 first 0
line p0 y63 x35..49 first 8
line p0 y63 x64..69 first 18
line p0 y77 x35..54 first 11
line p0 y91 x35..53 first 14
line p0 y117 x30..61 first 19
0 p0 30.0,27.4 kept None
85 p0 35.0,52.8 kept Some(30.0)
91 p0 35.0,67.2 kept Some(30.0)
97 p0 35.0,81.6 kept Some(30.0)
110 p0 30.0,107.1 kept Some(30.0)
117 p0 30.0,121.5 kept Some(30.0)
.
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 572 filtered out; finished in 1.17s


running 1 test
line p1 y37 x30..61 first 0
line p1 y63 x35..49 first 6
line p1 y63 x64..69 first 16
line p1 y77 x35..54 first 9
line p1 y91 x35..53 first 12
121 p1 35.0,81.6 kept None
129 p1 63.8,52.8 kept Some(63.810001373291016)
133 p1 30.0,96.0 kept Some(63.810001373291016)
129 p1 63.8,52.8 kept Some(63.810001373291016)
133 p1 30.0,96.0 kept Some(63.810001373291016)
129 p1 63.8,52.8 kept Some(63.810001373291016)
133 p1 30.0,96.0 kept Some(63.810001373291016)
129 p1 63.8,52.8 kept Some(63.810001373291016)
133 p1 30.0,96.0 kept Some(63.810001373291016)
129 p1 63.8,52.8 kept Some(63.810001373291016)
.
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 572 filtered out; finished in 1.04s
```

### 2026-12-27T18:58:39.006Z

```
thread 'page_map::tests::a_space_after_the_closing_line_of_a_block_moves_the_caret' (3220) panicked at src\page_map.rs:7268:13:
16: CaretPlace { page: 0, x: 90.66614096934401, y: 68.27014201457106, height: 12.539999723434448 }
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace

--
thread 'page_map::tests::down_under_a_table_of_a_column_does_not_go_up_to_its_other_cell' (38352) panicked at src\page_map.rs:7253:9:
assertion `left == right` failed
  left: 70
 right: 74
--
test result: FAILED. 0 passed; 2 failed; 0 ignored; 0 measured; 572 filtered out; finished in 1.70s

error: test failed, to rerun pass `--lib`
dd4cf3a test: a table in columns and the closing line of a block
```

### 2026-12-27T18:59:58.986Z

```
page_map::tests::down_under_a_table_of_a_column_does_not_go_up_to_its_other_cell --- FAILED
.....................i...................
failures:

---- page_map::tests::down_under_a_table_of_a_column_does_not_go_up_to_its_other_cell stdout ----

thread 'page_map::tests::down_under_a_table_of_a_column_does_not_go_up_to_its_other_cell' (5948) panicked at src\page_map.rs:7279:9:
assertion `left == right` failed
  left: 70
 right: 74
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    page_map::tests::down_under_a_table_of_a_column_does_not_go_up_to_its_other_cell

test result: FAILED. 139 passed; 1 failed; 2 ignored; 0 measured; 432 filtered out; finished in 37.47s

error: test failed, to rerun pass `--lib`
```

### 2026-12-27T19:01:06.557Z

```
test result: ok. 140 passed; 0 failed; 2 ignored; 0 measured; 432 filtered out; finished in 35.74s
```

### 2026-12-27T19:15:10.213Z

```
2088 notes, 301 broken rules
test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 573 filtered out; finished in 761.76s
rule 10 2 notes 2 [('heading', 2), ('outline', 2)]
      heading+outline 1 | 10 blank at 79 `~�rodek~~#ou` p0 30,127 is over 133..145
      heading+outline 2 | 10 blank at 91 `~�rodek~~#ou` p0 30,127 is over 133..145
rule 2 152 notes 144 [('quote', 130), ('pagebreak', 13), ('figure', 10), ('image', 8), ('include', 7), ('heading', 6), ('outline', 6), ('colbreak', 6), ('margin', 5), ('line', 5)]
      backslash+quote 1 | 2 back at 137 `S�owa cytatu`: p0 41,102 after p0 222,119
      figure+pagebreak 1 bare | 2 back at 53 `~#figure(rec`: p0 30,30 after p0 122,46
      list+quote 2 | 2 back at 157 `S�owa cytatu`: p0 41,131 after p0 97,148
      quote+caption 1 | 2 back at 109 `S�owa cytatu`: p0 41,61 after p0 222,78
      quote+image 1 | 2 back at 109 `S�owa cytatu`: p0 41,61 after p0 222,78
      quote+quote 2 | 2 back at 190 `S�owa cytatu`: p0 41,139 after p0 97,156
rule 3 136 notes 68 [('uneven', 64), ('quote', 8), ('pagebreak', 4), ('line', 2), ('fraction', 2), ('cases', 2), ('colbreak', 2), ('equation', 2), ('list', 2), ('margin', 2)]
      margin+quote | 3 Down misses p0 line at 64
      uneven+blanks 1 | 3 Down misses p0 line at 77
      uneven+centred 2 | 3 Down misses p0 line at 77
      uneven+figure 2 | 3 Down misses p0 line at 77
      uneven+inline 1 | 3 Down misses p0 line at 77
      uneven+pagebreak 2 | 3 Down misses p0 line at 77
rule 5 2 notes 2 [('heading', 2), ('outline', 2)]
      heading+outline 1 | 5 click at 78 `~~�rodek~~#o` p0 88,112 answers 68 `Nag��wek~~�r` at p0 43,112
      heading+outline 2 | 5 click at 90 `~~�rodek~~#o` p0 88,112 answers 80 `Nag��wek~~�r` at p0 43,112
rule 9 9 notes 3 [('blanks', 3), ('pagebreak', 2), ('colbreak', 1)]
      blanks+colbreak 2 bare | 9 one place for two blank lines at 66 `~~~�rodek~~#`: p0 30,27
      blanks+colbreak 2 bare | 9 one place for two blank lines at 67 `~~�rodek~~#c`: p0 30,27
      blanks+colbreak 2 bare | 9 one place for two blank lines at 68 `~�rodek~~#co`: p0 30,27
      blanks+pagebreak 1 bare | 9 one place for two blank lines at 54 `~~~�rodek~~#`: p0 30,27
      blanks+pagebreak 1 bare | 9 one place for two blank lines at 55 `~~�rodek~~#p`: p0 30,27
      blanks+pagebreak 1 bare | 9 one place for two blank lines at 56 `~�rodek~~#pa`: p0 30,27
```

### 2026-12-27T19:16:27.405Z

```
test result: ok. 140 passed; 0 failed; 2 ignored; 0 measured; 432 filtered out; finished in 34.99s

1050-                    }
1051-                    Some("footnote") => self.footnotes.push(node.range()),
1052:                    Some("table" | "grid") => self.tables.push(node.range()),
1053-                    _ => {}
1054-                }
```

### 2026-12-27T19:22:47.979Z

```
warning: in the working copy of 'src-tauri/src/page_map.rs', LF will be replaced by CRLF the next time Git touches it
2623d22 test: keep the sweep's two exemptions to quotes and tables
p1 expected not held to covered SURVIVED [] ['test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 572 filtered out; finished in 3.79s']
p1 no second drawing RED ['page_map::tests::a_heading_with_a_match_answers_both_in_the_outline_and_in_place'] 
p1 no search SURVIVED [] ['test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 573 filtered out; finished in 3.26s']
p1 case kept RED ['page_map::tests::a_click_on_recased_text_answers_the_letter_it_came_from'] 
p2 no call RED ['page_map::tests::a_blank_line_after_a_call_is_under_all_that_it_drew'] 
p2 no window RED ['page_map::tests::a_blank_line_after_an_outline_is_between_its_entries_and_what_follows'] 
p2 next not left out RED ['page_map::tests::a_whole_lecture_note_keeps_the_rules_of_places_and_moves'] 
p3 no spaces RED ['page_map::tests::a_space_after_a_closing_marker_moves_the_caret'] 
p4 read at start RED ['page_map::tests::a_list_reads_an_item_only_when_its_body_is_drawn'] 
5.1 no columned gate SURVIVED [] ['test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 573 filtered out; finished in 1.11s']
5.2 run only RED ['page_map::tests::down_under_an_uneven_table_in_columns_keeps_x'] 
5.3 tops RED ['page_map::tests::down_from_a_small_word_before_a_big_one_goes_to_the_end_of_the_note'] 
5.4 no top RED ['page_map::tests::an_empty_note_starts_at_the_margins_of_its_page_rule'] 
5.5 columns RED ['page_map::tests::a_show_rule_with_columns_makes_columns'] 
5.6 never closes RED ['page_map::tests::a_selection_leaves_out_the_words_between_what_it_selects'] 
5.6 whole ligature RED ['page_map::tests::a_selection_inside_a_ligature_takes_its_share'] 
5.7 capped RED ['page_map::tests::a_selection_covers_all_the_pages_asked_for'] 
5.8 no held line RED ['page_map::tests::home_works_after_a_picture_that_ends_a_line'] 
table cell is a column RED ['page_map::tests::down_under_a_table_of_a_column_does_not_go_up_to_its_other_cell'] 
closing line RED ['page_map::tests::a_space_after_the_closing_line_of_a_block_moves_the_caret']
```

### 2026-12-27T19:24:21.799Z

```
test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 572 filtered out; finished in 3.91s

p1 expected not held to covered RED ['page_map::tests::a_click_on_each_of_matches_side_by_side_answers_its_own_letter'] 
p1 no search SURVIVED [] ['test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 574 filtered out; finished in 3.20s']
5.1 no columned gate RED ['page_map::tests::down_at_the_end_of_a_table_does_not_go_up_to_its_other_cell']
```

### 2026-12-27T19:25:07.442Z

```
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 574 filtered out; finished in 3.12s

p1 no search RED ['page_map::tests::a_click_far_into_a_very_long_paragraph_answers_the_letter']
```

### 2026-12-27T19:29:50.979Z

```
clippy ok
test ok
test result: ok. 572 passed; 0 failed; 3 ignored; 0 measured; 0 filtered out; finished in 66.31s
test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
check ok
lint ok
format ok
vitest ok
      Tests  1500 passed (1500)
spiketest ok
test result: ok. 27 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
spikeclippy ok
22
```