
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

    const SVG: &[u8] = b"<svg xmlns='http://www.w3.org/2000/svg' width='200' height='150'><rect width='200' height='150' fill='red'/></svg>";

    #[test]
    fn probe() {
        println!("P1 repeated hyphen");
        let s = "#set text(lang: \"pl\")\n#set page(width: 160pt, margin: 20pt)\nAla ma kota i sztandar bialo-czerwony oraz jeszcze kilka innych barw na maszcie przed domem\n";
        let (e, _d) = open(s, &[]);
        let c = s.find("czerwony").unwrap();
        for o in [c - 1, c, c + 1, c + 4] {
            at(&e, "czerwony", o, None);
        }
        go(&e, "home", c + 3, MoveStep::LineStart, None, None);

        println!("P2 up stuck at a hard hyphen");
        let s = "#set page(width: 160pt, margin: 20pt)\nAla ma kota i sztandar bialo-czerwony oraz jeszcze kilka innych barw na maszcie przed domem\n";
        let (e, _d) = open(s, &[]);
        let c = s.find("czerwony").unwrap();
        let mut o = c + 12;
        let mut n = at(&e, "start", o, None).map(near);
        let end = go(&e, "end", o, MoveStep::LineEnd, None, n);
        o = end.offset as usize;
        n = end.place.map(near);
        let x = Some(end.x);
        for _ in 0..5 {
            let m = go(&e, "up", o, MoveStep::Up, x, n);
            o = m.offset as usize;
            n = m.place.map(near);
        }

        println!("P3 footnote");
        let s = "Zdanie.#footnote[Zrodlo.]\n\nDalej\n";
        let (e, _d) = open(s, &[]);
        let f = s.find("]").unwrap();
        for o in [6, 7, f, f + 1, f + 2, f + 3] {
            at(&e, "footnote", o, None);
        }

        println!("P4 image");
        let s = "Tekst\n\n#image(\"a.svg\")\n\n";
        let (e, _d) = open(s, &[("a.svg", SVG)]);
        for o in [5, 6, 7, 22, 23, 24] {
            at(&e, "image", o, None);
        }

        println!("P5 equation");
        let s = "Wzor:\n\n$ E = m c^2 $\n\nDalej\n";
        let (e, _d) = open(s, &[]);
        let q = s.find("Dalej").unwrap();
        for o in [0, 5, 6, q - 2, q - 1, q] {
            at(&e, "equation", o, None);
        }
        let end = at(&e, "end of first", 5, None).map(near);
        go(&e, "down from Wzor:", 5, MoveStep::Down, None, end);

        println!("P6 empty page");
        let (e, _d) = open("aaa\n#pagebreak()\n", &[]);
        println!("  {:?}", e.page_hit(1, 1, 200.0, 200.0).unwrap());
        let (e, _d) = open("#set text(lang: \"pl\")\n", &[]);
        println!("  {:?}", e.page_hit(1, 0, 200.0, 200.0).unwrap());

        println!("P7 bare url");
        let s = "Zobacz https://typst.app teraz\n";
        let (e, _d) = open(s, &[]);
        for o in [6, 7, 10, 15, 24, 25] {
            at(&e, "url", o, None);
        }
        let from = at(&e, "z", 7, None).unwrap();
        println!("  click {:?}", e.page_hit(1, 0, from.x + 40.0, from.y + 6.0).unwrap());

        println!("P9 centred");
        let s = "a\n\n#align(center)[middle]\n\nb\n";
        let (e, _d) = open(s, &[]);
        go(&e, "down", 0, MoveStep::Down, None, None);
        go(&e, "up", s.rfind('b').unwrap(), MoveStep::Up, None, None);

        println!("P10 two breaks");
        let s = "aaa\n#pagebreak()\n#pagebreak()\n";
        let (e, _d) = open(s, &[]);
        at(&e, "end", s.len(), None);

        println!("P6b lower");
        let s = "#lower[\u{130}ABC]\n";
        let (e, _d) = open(s, &[]);
        for o in [7, 9, 10, 11, 12] {
            at(&e, "lower", o, None);
        }
    }

    #[test]
    fn probe_long_run() {
        let s = format!("#set page(width: auto)\nx{}\n", "\u{f3}".repeat(40_000));
        let (e, _d) = open(&s, &[]);
        at(&e, "long", 25, None);
        at(&e, "long", s.len() - 1, None);
    }

    #[test]
    fn probe_depth() {
        let depth: usize = std::env::var("PROBE_DEPTH").unwrap().parse().unwrap();
        let source = format!("#if false {{ 1{} }}\nAla\n", "+1".repeat(depth));
        let index = std::env::var("PROBE_INDEX").is_ok();
        std::thread::Builder::new()
            .stack_size(2 << 20)
            .spawn(move || {
                let (e, _d) = open(&source, &[]);
                println!("compiled {depth}");
                if index {
                    at(&e, "deep", source.len() - 1, None);
                    println!("indexed {depth}");
                }
            })
            .unwrap()
            .join()
            .unwrap();
    }
}
