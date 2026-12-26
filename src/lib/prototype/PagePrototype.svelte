<!--
  The typeset page prototype of spec 0027, task 2. It is loaded only by a dev
  server started with VITE_PAGE_PROTOTYPE and is not part of the app. The text
  is the heavy fixture, held in memory: nothing is ever saved.
  VITE_PAGE_PROTOTYPE=bench types by itself and measures.
-->
<script lang="ts">
  import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
  import { EditorView, keymap } from "@codemirror/view";
  import { onMount, tick } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import fixture from "../../../src-tauri/fixtures/heavy-30-pages.typ?raw";
  import { api } from "../api";
  import { byteOffsetToUtf16, svgBlobUrl } from "../render";

  let { bench = false }: { bench?: boolean } = $props();

  /** CSS pixels for one point, the page at 100%. */
  const SCALE = 96 / 72;
  const GAP = 16;

  type Sheet = {
    hash: string;
    width: number;
    height: number;
    url: string | undefined;
  };
  type Place = { page: number; x: number; y: number };
  type Sample = {
    /** Key press to the frame that shows the new picture. */
    total: number;
    /** The same, ended two animation frames after the DOM update. */
    frames: number;
    /** Waiting for the compile of an earlier key. */
    wait: number;
    compile: number;
    svg: number;
    /** Caret lookup, cache eviction and waiting inside the Rust call. */
    other: number;
    transfer: number;
    paint: number;
    pictures: number;
    kilobytes: number;
  };

  let sheets = $state<Sheet[]>([]);
  let caret = $state<Place | null>(null);
  let message = $state("Opening");
  let report = $state("");
  let scroller: HTMLDivElement;
  let holder: HTMLDivElement;
  let view: EditorView;

  let path = "";
  let revision = 0;
  let shownRevision = 0;
  let shownSource = "";
  const pictures = new SvelteMap<string, string>();
  const presented = new SvelteMap<string, number>();
  let pending: number[] = [];
  let samples: Sample[] = [];
  let keyAt: number | null = null;
  let wanted = false;
  let running: Promise<void> | null = null;
  /** True while the benchmark types, which asks for compiles itself. */
  let measuring = false;

  const encoder = new TextEncoder();
  const byteOffset = (source: string, offset: number) =>
    encoder.encode(source.slice(0, offset)).length;
  const nextFrame = () =>
    new Promise<number>((resolve) => requestAnimationFrame(resolve));
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

  function topOf(page: number): number {
    let top = GAP;
    for (let index = 0; index < page; index += 1) {
      top += sheets[index].height * SCALE + GAP;
    }
    return top;
  }

  function inView(): [number, number] {
    if (sheets.length === 0) return [0, 1];
    const start = scroller.scrollTop;
    const end = start + scroller.clientHeight;
    let top = GAP;
    let first = -1;
    let last = 0;
    for (const [index, sheet] of sheets.entries()) {
      const bottom = top + sheet.height * SCALE;
      if (bottom > start && top < end) {
        if (first < 0) first = index;
        last = index;
      }
      top = bottom + GAP;
    }
    return [Math.max(first, 0), last];
  }

  function request(): Promise<void> {
    wanted = true;
    running ??= pump().finally(() => (running = null));
    return running;
  }

  /** One compile at a time, and the newest text wins. */
  async function pump() {
    while (wanted) {
      wanted = false;
      const source = view.state.doc.toString();
      const keys = pending.splice(0);
      const [first, last] = inView();
      revision += 1;
      const sent = performance.now();
      const result = await api.typesetNote(
        path,
        source,
        revision,
        byteOffset(source, view.state.selection.main.head),
        [...pictures.keys()],
        first,
        last,
      );
      const received = performance.now();
      const errors = result.diagnostics.filter((d) => d.severity === "error");
      message = errors.map((d) => d.message).join("; ");
      if (result.pages.length === 0) continue;

      const added: string[] = [];
      let kilobytes = 0;
      for (const { page, svg } of result.svgs) {
        const url = svgBlobUrl(svg);
        const image = new Image();
        image.src = url;
        await image.decode();
        pictures.set(result.pages[page].hash, url);
        added.push(url);
        kilobytes += svg.length / 1024;
      }
      sheets = result.pages.map((page) => ({
        hash: page.hash,
        width: page.width ?? 0,
        height: page.height ?? 0,
        url: pictures.get(page.hash),
      }));
      caret = result.caret
        ? {
            page: result.caret.page,
            x: result.caret.x ?? 0,
            y: result.caret.y ?? 0,
          }
        : null;
      shownRevision = result.revision;
      shownSource = source;
      await tick();
      await nextFrame();
      const framed = await nextFrame();
      const shownAt = await presentedAt(added, framed);

      const rust = result.timings.total_ms ?? 0;
      const compile = result.timings.compile_ms ?? 0;
      const svg = result.timings.svg_ms ?? 0;
      for (const key of keys) {
        samples.push({
          total: shownAt - key,
          frames: framed - key,
          wait: sent - key,
          compile,
          svg,
          other: rust - compile - svg,
          transfer: received - sent - rust,
          paint: shownAt - received,
          pictures: result.svgs.length,
          kilobytes,
        });
      }

      const kept = new Set(sheets.map((sheet) => sheet.hash));
      for (const [hash, url] of pictures) {
        if (kept.has(hash)) continue;
        URL.revokeObjectURL(url);
        pictures.delete(hash);
      }
    }
  }

  /**
   * When the new pictures reached the screen, as Element Timing reports it,
   * or the animation frame when it reports nothing.
   */
  async function presentedAt(urls: string[], framed: number): Promise<number> {
    const shown = urls.filter((url) =>
      sheets.some((sheet) => sheet.url === url),
    );
    const until = performance.now() + 250;
    while (
      shown.some((url) => !presented.has(url)) &&
      performance.now() < until
    ) {
      await sleep(4);
    }
    const times = shown.map((url) => presented.get(url) ?? framed);
    shown.forEach((url) => presented.delete(url));
    return times.length > 0 ? Math.max(...times) : framed;
  }

  function scrollToCaret() {
    if (!caret) return;
    const at = topOf(caret.page) + caret.y * SCALE;
    const start = scroller.scrollTop;
    if (at < start + 40 || at > start + scroller.clientHeight - 40) {
      scroller.scrollTop = at - scroller.clientHeight / 2;
    }
  }

  function scrolled() {
    const [first, last] = inView();
    if (sheets.slice(first, last + 1).some((sheet) => !sheet.url)) {
      void request();
    }
  }

  async function moveCaret() {
    const source = view.state.doc.toString();
    if (source !== shownSource) return;
    const offset = byteOffset(source, view.state.selection.main.head);
    const place = await api.pageCaret(shownRevision, offset);
    caret = place
      ? { page: place.page, x: place.x ?? 0, y: place.y ?? 0 }
      : null;
  }

  async function clicked(event: MouseEvent, page: number) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const hit = await api.pageHit(
      shownRevision,
      page,
      (event.clientX - box.left) / SCALE,
      (event.clientY - box.top) / SCALE,
    );
    view.focus();
    if (!hit) return;
    if (hit.file) message = `Text from ${hit.file}`;
    else if (hit.link) message = `Link to ${hit.link}`;
    else if (hit.target) scroller.scrollTop = topOf(hit.target.page);
    else if (hit.offset !== null) {
      view.dispatch({
        selection: { anchor: byteOffsetToUtf16(shownSource, hit.offset) },
      });
    }
  }

  function insert(text: string) {
    const at = view.state.selection.main.head;
    view.dispatch({
      changes: { from: at, insert: text },
      selection: { anchor: at + text.length },
      userEvent: "input.type",
      scrollIntoView: true,
    });
  }

  const PLACES = [
    { name: "first", after: "Notatki z całego semestru" },
    { name: "middle", after: "W części 11.1 " },
    { name: "last", after: "Koniec notatek. " },
  ];
  /** 200 letters and 40 spaces. */
  const KEYS = Array.from("zażółć gęślą jaźń ".repeat(14)).slice(0, 240);

  function spread(values: number[]) {
    const sorted = [...values].sort((a, b) => a - b);
    const rank = (part: number) =>
      sorted[Math.max(Math.ceil(sorted.length * part), 1) - 1];
    const round = (value: number) => Math.round(value * 10) / 10;
    return {
      median: round(rank(0.5)),
      p95: round(rank(0.95)),
      max: round(rank(1)),
    };
  }

  function summary(taken: Sample[]) {
    const stages = [
      "total",
      "frames",
      "wait",
      "compile",
      "svg",
      "other",
      "transfer",
      "paint",
      "pictures",
      "kilobytes",
    ] as const;
    return {
      keys: taken.length,
      ...Object.fromEntries(
        stages.map((stage) => [stage, spread(taken.map((s) => s[stage]))]),
      ),
    };
  }

  async function measure() {
    measuring = true;
    let hidden = document.visibilityState === "visible" ? 0 : 1;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") hidden += 1;
    });
    const stamps: number[] = [];
    for (let frame = 0; frame < 61; frame += 1) stamps.push(await nextFrame());
    const frameMs = spread(stamps.slice(1).map((t, i) => t - stamps[i]));

    const results: Record<string, unknown> = {};
    const letters: Sample[] = [];
    const bursts: Sample[] = [];
    for (const place of PLACES) {
      const at = view.state.doc.toString().indexOf(place.after);
      view.dispatch({ selection: { anchor: at + place.after.length } });
      await request();
      scrollToCaret();
      await request();
      for (const key of "rozgrzewka ") {
        insert(key);
        await request();
      }
      const page = caret ? caret.page + 1 : null;

      samples = [];
      for (const [index, key] of KEYS.entries()) {
        message = `${place.name}: letter ${index + 1}`;
        insert(key);
        await request();
        scrollToCaret();
      }
      const single = samples;

      samples = [];
      const start = performance.now();
      for (let index = 0; index < 60; index += 1) {
        await sleep(start + index * 100 - performance.now());
        insert(KEYS[index]);
        void request();
      }
      await request();
      const burst = samples;

      letters.push(...single);
      bursts.push(...burst);
      results[place.name] = {
        page,
        single: summary(single),
        burst: summary(burst),
      };
      report = JSON.stringify(results, null, 2);
    }
    results.all = { single: summary(letters), burst: summary(bursts) };
    results.window = {
      hiddenTimes: hidden,
      focused: document.hasFocus(),
      frameMs,
      devicePixelRatio: window.devicePixelRatio,
      inner: [window.innerWidth, window.innerHeight],
      pages: sheets.length,
    };
    report = JSON.stringify(results, null, 2);
    measuring = false;
    Object.assign(window, { pageBench: results });
    console.log(report);
    message = "Done";
  }

  async function start() {
    const restored = await api.restoreDrafts();
    const draft = restored.files.find((file) => file.draft);
    if (!draft) {
      message =
        "The prototype needs one draft, only to have a folder to compile in. " +
        "Create an empty note in the app first. It is not changed.";
      return;
    }
    path = draft.path;
    await request();
    view.focus();
    if (bench) await measure();
  }

  onMount(() => {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const { url, renderTime } = entry as PerformanceEntry & {
          url: string;
          renderTime: number;
        };
        if (renderTime > 0) presented.set(url, renderTime);
      }
    });
    observer.observe({ type: "element" });
    view = new EditorView({
      parent: holder,
      doc: fixture,
      extensions: [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.domEventHandlers({
          keydown: (event) => {
            keyAt = event.timeStamp;
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            pending.push(keyAt ?? performance.now());
            keyAt = null;
            if (!measuring) void request().then(scrollToCaret);
          } else if (update.selectionSet) {
            void moveCaret().then(scrollToCaret);
          }
        }),
      ],
    });
    void start().catch((error) => (message = String(error)));
    return () => {
      observer.disconnect();
      view.destroy();
    };
  });
</script>

<div class="page-prototype">
  <p>{message}</p>
  <div class="buffer" bind:this={holder}></div>
  <div class="scroller" bind:this={scroller} onscroll={scrolled}>
    {#each sheets as sheet, page (page)}
      <!-- Keys reach the hidden editor, which keeps the focus. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="sheet"
        style:width="{sheet.width * SCALE}px"
        style:height="{sheet.height * SCALE}px"
        onmousedown={(event) => event.preventDefault()}
        onclick={(event) => clicked(event, page)}
      >
        {#if sheet.url}
          {#key sheet.url}
            <img
              src={sheet.url}
              alt="Page {page + 1}"
              draggable="false"
              {...{ elementtiming: "page" }}
            />
          {/key}
        {/if}
        {#if caret?.page === page}
          <span
            class="caret"
            style:left="{caret.x * SCALE}px"
            style:top="{(caret.y - 10) * SCALE}px"
            style:height="{13 * SCALE}px"
          ></span>
        {/if}
      </div>
    {/each}
  </div>
  {#if report}<pre>{report}</pre>{/if}
</div>

<style>
  .page-prototype {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: #888;
  }
  p {
    margin: 0;
    padding: 4px 8px;
    min-height: 1.5em;
    background: #fff;
    color: #000;
  }
  .buffer {
    position: fixed;
    top: 0;
    left: 0;
    width: 300px;
    height: 40px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
  }
  .scroller {
    flex: 1;
    overflow: auto;
    padding-top: 16px;
  }
  .sheet {
    position: relative;
    margin: 0 auto 16px;
    background: #fff;
    cursor: text;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
  }
  .caret {
    position: absolute;
    width: 2px;
    background: #d00;
  }
  pre {
    position: fixed;
    right: 0;
    bottom: 0;
    max-height: 40%;
    max-width: 30%;
    overflow: auto;
    margin: 0;
    padding: 8px;
    background: #fff;
    color: #000;
    font-size: 11px;
  }
</style>
