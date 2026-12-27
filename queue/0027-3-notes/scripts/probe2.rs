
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
        println!("F1 right over a soft wrap");
        let s = "#set page(width: 120pt, margin: 10pt)\naaaaaaaaaa bbbbbbbbbb\n";
        let (e, _d) = open(s, &[]);
        let mut n = at(&e, "right", 47, None).map(near);
        for o in 48..52 {
            n = at(&e, "right", o, n).map(near);
        }
        println!("F2 click below an earlier page");
        for tail in ["$ E = m c^2 $", "#table(columns: 2, [a], [b])", "$ x $", "bbb"] {
            let s = format!("aaa\n#pagebreak()\n{tail}\n");
            let (e, _d) = open(&s, &[]);
            println!("  {tail}: {:?}", e.page_hit(1, 0, 10.0, 600.0).unwrap().and_then(|h| h.offset));
        }
        println!("F3 fraction first");
        let long = "Dalszy tekst akapitu, ktory zajmuje cala linie i jeszcze kawalek nastepnej linii, zeby bylo co mijac. ".repeat(3);
        let s = format!("{long}\n\n$ a/b = c $\n\nDalej\n\n{long}\n");
        let (e, _d) = open(&s, &[]);
        println!("  equation at {}, Dalej at {}", s.find('$').unwrap(), s.find("Dalej\n").unwrap());
        let mut o = 0;
        let mut n = None;
        for _ in 0..9 {
            let m = go(&e, "down", o, MoveStep::Down, Some(400.0), n);
            o = m.offset as usize;
            n = m.place.map(near);
        }
        println!("F4 columns with one baseline");
        let s = "#set page(columns: 2)\na\n#colbreak()\nb\n\nc\n";
        let (e, _d) = open(s, &[]);
        println!("  a {} b {} c {}", s.find("\na\n").unwrap() + 1, s.find("\nb\n").unwrap() + 1, s.find("\nc\n").unwrap() + 1);
        go(&e, "down", s.find("\na\n").unwrap() + 1, MoveStep::Down, None, None);
        println!("F5 blank line between breaks");
        let s = "a\n#pagebreak()\n\n#pagebreak()\nb\n";
        let (e, _d) = open(s, &[]);
        at(&e, "between", 15, None);
    }

    #[test]
    fn probe_cost() {
        let time = |name: &str, s: &str, offset: usize, n: Option<PagePlace>| {
            let t = std::time::Instant::now();
            let (e, _d) = open(s, &[]);
            let compiled = t.elapsed();
            e.page_caret(1, 0, None).unwrap();
            let t = std::time::Instant::now();
            e.page_caret(1, offset as u32, n.as_ref()).unwrap();
            println!("  {name}: open {compiled:?}, caret {:?}", t.elapsed());
        };
        let place = Some(PagePlace { page: 0, x: 0.0, y: 0.0 });
        let s = format!("#set page(width: 40pt, height: auto, margin: 5pt)\n#let f(b) = for i in range(4) {{ b; parbreak() }}\n#f[#{{ \"a \" * 4000 /* {} */ }}]\n", "x".repeat(200_000));
        time("comment", &s, s.len() / 2, place);
        let s = "#let f(b) = for i in range(20000) { text(size: 1pt + i * 0.00001pt, b) }\n#f[a]\n\nx\n\n\n";
        time("sizes", s, s.len() - 1, None);
    }
}
