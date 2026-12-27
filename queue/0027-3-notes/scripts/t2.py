import sys
def edit(p, pairs):
    s=open(p,encoding='utf-8',newline='').read()
    nl='\r\n' if '\r\n' in s else '\n'
    s=s.replace('\r\n','\n')
    for a,b in pairs:
        assert s.count(a)==1,(a,s.count(a))
        s=s.replace(a,b)
    open(p,'w',encoding='utf-8',newline='').write(s.replace('\n',nl))
E='src-tauri/src/typst_engine.rs'; M='src-tauri/src/page_map.rs'
if sys.argv[1]=='red':
    edit(E,[('''    /// Hashing the pages, drawing the changed ones and comparing them.
    pub draw_ms: f64,
''','''    /// Hashing the pages, drawing the changed ones and comparing them.
    pub draw_ms: f64,
    /// Finding the place of the caret; 0 when none was asked for.
    pub caret_ms: f64,
'''),('''    fn stale<T: std::fmt::Debug>(answer: AppResult<T>) {''','''    // covers: spec 0027 criterion 8, the caret has a time of its own
    #[test]
    fn a_typeset_times_the_caret_it_was_asked_for() {
        let dir = tempfile::tempdir().unwrap();
        let engine = packageless_engine();
        let typeset = |caret, revision| {
            let request = TypesetRequest {
                source: "Ala ma kota\\n".to_string(),
                revision,
                caret,
                ..TypesetRequest::default()
            };
            engine
                .typeset(dir.path(), "note.typ", &request, &PdfDefaults::default())
                .unwrap()
                .timings
        };
        assert!(typeset(Some(2), 1).caret_ms > 0.0);
        assert_eq!(typeset(None, 2).caret_ms, 0.0);
    }

    fn stale<T: std::fmt::Debug>(answer: AppResult<T>) {''')])
    edit(M,[('''    fn rects(seen: &Seen, ranges''','''    // covers: spec 0027 criterion 8, what is collected for every typed letter
    #[test]
    fn a_caret_lookup_keeps_no_shapes_or_links() {
        let seen = Seen::new("#line(length: 5cm)\\n#link(\\"https://a.example\\")[x]\\n");
        let shown = seen.shown();
        shown.caret(0, None);
        for walk in shown.pages() {
            assert!(walk.links.is_empty());
            assert!(
                !walk
                    .items
                    .iter()
                    .any(|item| matches!(item.kind, Kind::Shape(..)))
            );
        }
    }

    fn rects(seen: &Seen, ranges''')])
elif sys.argv[1]=='time':
    edit(E,[('''                result.caret = request
                    .caret
                    .map(|offset| shown.caret(offset, request.near.as_ref()));
''','''                if let Some(offset) = request.caret {
                    let finding = Instant::now();
                    result.caret = Some(shown.caret(offset, request.near.as_ref()));
                    result.timings.caret_ms = millis(finding.elapsed());
                }
'''),('''            let (mut pictures, mut bytes) = (0, 0);
''','''            let (mut pictures, mut bytes) = (0, 0);
            let mut caret = Vec::new();
'''),('''                total.push(result.timings.total_ms);
''','''                total.push(result.timings.total_ms);
                caret.push(result.timings.caret_ms);
'''),('''            println!("  whole call: {}", spread(&total));
''','''            println!("  whole call: {}", spread(&total));
            println!("  caret, part of the whole call: {}", spread(&caret));
''')])
elif sys.argv[1]=='measure':
    edit(E,[('cycle().take(240)','cycle().take(5)')])
elif sys.argv[1]=='unmeasure':
    edit(E,[('cycle().take(5)','cycle().take(240)')])
