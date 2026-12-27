
#[cfg(test)]
mod probe {
    use super::*;
    use crate::settings::PdfDefaults;
    use crate::typst_engine::{Engine, TypesetRequest};

    fn open(source: &str, files: &[(&str, &[u8])]) -> (Engine, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        for (name, bytes) in files {
            std::fs::write(dir.path().join(name), bytes).unwrap();
        }
        let engine = Engine::new();
        let request = TypesetRequest {
            source: source.to_string(),
            revision: 1,
            last: u32::MAX,
            settled: true,
            ..TypesetRequest::default()
        };
        let result = engine
            .typeset(dir.path(), "note.typ", &request, &PdfDefaults::default())
            .unwrap();
        for d in &result.diagnostics {
            println!("  diagnostic {} {}", d.message, d.start);
        }
        (engine, dir)
    }

    fn at(engine: &Engine, name: &str, offset: usize, near: Option<PagePlace>) -> Option<CaretPlace> {
        let caret = engine.page_caret(1, offset as u32, near.as_ref()).unwrap();
        match caret.place {
            Some(p) => println!("  {name} @{offset}: page {} x {:.1} y {:.1} h {:.1} code {:?}", p.page, p.x, p.y, p.height, caret.code.map(|c| (c.start, c.end))),
            None => println!("  {name} @{offset}: none, code {:?}", caret.code.map(|c| (c.start, c.end))),
        }
        caret.place
    }

    fn go(engine: &Engine, name: &str, offset: usize, step: MoveStep, x: Option<f64>, near: Option<PagePlace>) -> PageMove {
        let moved = engine.page_move(1, offset as u32, step, x, near.as_ref()).unwrap();
        println!("  {name}: {offset} -> {} x {:.1} place {:?}", moved.offset, moved.x, moved.place.map(|p| (p.page, p.x.round(), p.y.round())));
        moved
    }

    fn near(p: CaretPlace) -> PagePlace {
        PagePlace { page: p.page, x: p.x, y: p.y + p.height / 2.0 }
    }


    #[test]
    fn probe() {
        println!("G1 show rule on text");
        for s in ["#show \"Typst\": strong\nKurs Typst na wydziale\n", "#show regex(\" [aiouwz] \"): it => it\nAla i kot w domu wydziale\n"] {
            let (e, _d) = open(s, &[]);
            let w = s.rfind("wydziale").unwrap();
            println!("  wydziale at {w}");
            for o in [s.rfind('\n').unwrap() - 25 + 3, w, w + 4, w + 8] {
                at(&e, "text", o, None);
            }
            for x in [75.0, 100.0, 125.0, 150.0, 175.0] {
                let h = e.page_hit(1, 0, x, 76.0).unwrap();
                println!("  click x {x}: {:?}", h.and_then(|h| h.offset).map(|o| (o, s[o as usize..].chars().take(6).collect::<String>())));
            }
        }
        println!("G2 blank line after a table");
        let s = "#table(columns: 2, [raz \\ dwa \\ trzy], [b])\n\n";
        let (e, _d) = open(s, &[]);
        for o in ["raz", "dwa", "trzy"] {
            at(&e, o, s.find(o).unwrap(), None);
        }
        at(&e, "end", s.len(), None);
        println!("G2b outline");
        let s = "#outline()\n\n= Jeden\n\n= Dwa\n\n= Trzy\n";
        let (e, _d) = open(s, &[]);
        at(&e, "blank", 11, None);
        at(&e, "Jeden", 14, None);
        println!("G3 down in the last row");
        let s = "#table(columns: 2, [raz \\ dwa \\ trzy], [b])\n";
        let (e, _d) = open(s, &[]);
        go(&e, "down", s.find("trzy").unwrap(), MoveStep::Down, None, None);
        println!("C2 long paragraph");
        let s = "abc ".repeat(17_000);
        let (e, _d) = open(&s, &[]);
        let last = at(&e, "last", s.len() - 4, None);
        if let Some(p) = last {
            println!("  click there {:?}", e.page_hit(1, p.page, p.x + 1.0, p.y + 6.0).unwrap().map(|h| h.offset));
        }
        for page in [4, 8, 12, 16, 20] {
            let h = e.page_hit(1, page, 100.0, 300.0).ok().flatten();
            println!("  page {page}: {:?}", h.map(|h| h.offset));
        }
        println!("C7 spaces after a closing marker");
        for s in ["*abc*   ", "abc   ", "`abc`   ", "$x$   "] {
            let (e, _d) = open(s, &[]);
            for o in s.len() - 3..=s.len() {
                at(&e, s, o, None);
            }
        }
        println!("G6 margin");
        let (e, _d) = open("#set page(margin: 2cm)\n\n", &[]);
        at(&e, "end", 24, None);
    }

    #[test]
    fn probe_cost() {
        let t = std::time::Instant::now();
        let s = "#show list: none\n#let x = box(width: 0.1pt, list(..range(20000).map(i => [a])))\n#repeat(box(width: 0.2pt, repeat(x)))\n\nabc\n";
        let (e, _d) = open(s, &[]);
        println!("  open {:?}", t.elapsed());
        let t = std::time::Instant::now();
        e.page_caret(1, s.len() as u32 - 2, None).unwrap();
        println!("  caret {:?}", t.elapsed());
    }
}
