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

  import fixture from "../../../src-tauri/fixtures/heavy-30-pages.typ?raw";
  import { api } from "../api";
  import { byteOffsetToUtf16 } from "../render";

  let { bench = false }: { bench?: boolean } = $props();

  /** CSS pixels for one point, the page at 100%. */
  const SCALE = 96 / 72;
  const GAP = 16;

  type Sheet = { hash: string; width: number; height: number };
  /** The picture a canvas holds, and the density that was asked for it. */
  type Held = { hash: string; density: number; asked: number };
  type Patch = Awaited<ReturnType<typeof api.pagePixels>>["patches"][number];
  type Place = { page: number; x: number; y: number };
  type Sample = {
    /** Key press to the second animation frame after the pixels are drawn. */
    total: number;
    /** Waiting for the compile of an earlier key. */
    wait: number;
    compile: number;
    /** Hashing the pages, drawing and comparing the changed ones. */
    draw: number;
    /** Caret lookup, cache eviction and waiting inside the Rust call. */
    other: number;
    transfer: number;
    /** From the answer to the pixels on the canvases. */
    paint: number;
    /** From there to the second animation frame. */
    frames: number;
    pictures: number;
    kilobytes: number;
    /** Further requests for pages the first answer did not bring. */
    fetches: number;
    /** 1 when the sample ended without the caret's page painted. */
    missed: number;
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
  /** Pixels per point of the page pictures. */
  let density = SCALE * window.devicePixelRatio;
  const canvases: (HTMLCanvasElement | undefined)[] = [];
  const held: (Held | undefined)[] = [];
  /** Pages that could not be drawn, which are not asked for again. */
  const undrawn: ({ hash: string; asked: number } | undefined)[] = [];
  let redraw = false;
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

  function run(): Promise<void> {
    running ??= pump().finally(() => (running = null));
    return running;
  }

  function pagesOf(undrawn: { page: number }[]): number[] {
    return undrawn.map((entry) => entry.page);
  }

  /** The dot of the caret, at the baseline as the prototype draws it. */
  function shownAt(
    place:
      | {
          page: number;
          x: number | null;
          y: number | null;
          height: number | null;
        }
      | null
      | undefined,
  ) {
    if (!place) return null;
    const y = (place.y ?? 0) + (place.height ?? 0) * 0.8;
    return { page: place.page, x: place.x ?? 0, y };
  }

  /** Typeset the note as it is now. */
  function request(): Promise<void> {
    wanted = true;
    return run();
  }

  /** Draw the shown pages in view again where needed, without a compile. */
  function repaint(): Promise<void> {
    redraw = true;
    return run();
  }

  /** True when the canvas of this page does not show it as asked. */
  function lacks(page: number): boolean {
    const hash = sheets[page]?.hash;
    if (hash === undefined) return false;
    const failed = undrawn[page];
    if (failed?.hash === hash && failed.asked === density) return false;
    const picture = held[page];
    return picture?.hash !== hash || picture.asked !== density;
  }

  function canvasAt(node: HTMLCanvasElement, page: number) {
    canvases[page] = node;
    return {
      destroy() {
        canvases[page] = undefined;
        held[page] = undefined;
      },
    };
  }

  /**
   * Put the patches on their canvases. A rectangle goes only over the very
   * picture it was compared with. Otherwise the page is asked for whole.
   * Answers with how many were put.
   */
  function paint(patches: Patch[], failed: number[], asked: number): number {
    let put = 0;
    for (const page of failed) {
      undrawn[page] = { hash: sheets[page]?.hash, asked };
    }
    for (const patch of patches) {
      const canvas = canvases[patch.page];
      const context = canvas?.getContext("2d");
      if (!canvas || !context) continue;
      const on = held[patch.page];
      const shownDensity = patch.density ?? 0;
      if (patch.base === null) {
        canvas.width = patch.page_width;
        canvas.height = patch.page_height;
      } else if (on?.hash !== patch.base || on.density !== shownDensity) {
        held[patch.page] = undefined;
        redraw = true;
        continue;
      }
      if (patch.width > 0 && patch.height > 0) {
        const image = new ImageData(patch.pixels, patch.width, patch.height);
        context.putImageData(image, patch.x, patch.y);
      }
      held[patch.page] = { hash: patch.hash, density: shownDensity, asked };
      put += 1;
    }
    // A page that changed and got no patch, being out of view, is left empty
    // rather than out of date. A page that cannot be drawn keeps its last
    // picture.
    for (const [page, picture] of held.entries()) {
      if (!picture || picture.hash === sheets[page]?.hash) continue;
      if (undrawn[page] && undrawn[page].hash === sheets[page]?.hash) continue;
      const canvas = canvases[page];
      if (canvas) canvas.width = canvas.width;
      held[page] = undefined;
    }
    return put;
  }

  /**
   * Ask for the pages in view, and the caret's, that the canvases do not show
   * yet, until they do or an answer brings nothing. A compile can move the
   * layout, and the student can scroll or move the caret while one runs.
   * Answers with the number of requests made.
   */
  async function fill(): Promise<number> {
    let fetches = 0;
    while (sheets.length > 0) {
      const [first, last] = inView();
      const near: number[] = [];
      for (let page = first; page <= last; page += 1) near.push(page);
      if (caret && (caret.page < first || caret.page > last)) {
        near.push(caret.page);
      }
      const pages = near.filter(lacks);
      if (pages.length === 0) break;
      const asked = density;
      // Refused when a newer page took the place of this one.
      const answer = await api
        .pagePixels(shownRevision, pages, asked)
        .catch(() => null);
      if (!answer) break;
      fetches += 1;
      if (answer.revision !== shownRevision) break;
      if (paint(answer.patches, pagesOf(answer.undrawn), asked) === 0) break;
    }
    return fetches;
  }

  async function drawAgain() {
    if (view.state.doc.toString() === shownSource) await fill();
  }

  /** One compile at a time, and the newest text wins. */
  async function pump() {
    while (wanted || redraw) {
      redraw = false;
      if (!wanted) {
        await drawAgain();
        continue;
      }
      wanted = false;
      const source = view.state.doc.toString();
      const keys = pending.splice(0);
      const [first, last] = inView();
      const asked = density;
      revision += 1;
      const sent = performance.now();
      const result = await api.typesetNote(
        path,
        source,
        revision,
        byteOffset(source, view.state.selection.main.head),
        held.flatMap((picture, page) =>
          picture && picture.asked === asked
            ? [{ page, hash: picture.hash, density: picture.density }]
            : [],
        ),
        first,
        last,
        asked,
        null,
        true,
      );
      const received = performance.now();
      const errors = result.diagnostics.filter((d) => d.severity === "error");
      message = errors.map((d) => d.message).join("; ");
      if (result.pages.length === 0) continue;

      sheets = result.pages.map((page) => ({
        hash: page.hash,
        width: page.width ?? 0,
        height: page.height ?? 0,
      }));
      caret = shownAt(result.caret?.place);
      shownRevision = result.revision;
      shownSource = source;
      await tick();
      paint(result.patches, pagesOf(result.undrawn), asked);
      const fetches = await fill();
      const painted = performance.now();
      const missed = caret && lacks(caret.page) ? 1 : 0;
      await nextFrame();
      const framed = await nextFrame();

      const rust = result.timings.total_ms ?? 0;
      const compile = result.timings.compile_ms ?? 0;
      const draw = result.timings.draw_ms ?? 0;
      const kilobytes = result.patches.reduce(
        (sum, patch) => sum + patch.pixels.length / 1024,
        0,
      );
      for (const key of keys) {
        samples.push({
          total: framed - key,
          wait: sent - key,
          compile,
          draw,
          other: rust - compile - draw,
          transfer: received - sent - rust,
          paint: painted - received,
          frames: framed - painted,
          pictures: result.patches.length,
          kilobytes,
          fetches,
          missed,
        });
      }
    }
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
    for (let page = first; page <= last && page < sheets.length; page += 1) {
      if (lacks(page)) {
        void repaint();
        return;
      }
    }
  }

  async function moveCaret() {
    const source = view.state.doc.toString();
    if (source !== shownSource) return;
    const offset = byteOffset(source, view.state.selection.main.head);
    const answer = await api
      .pageCaret(shownRevision, offset, null)
      .catch(() => null);
    caret = shownAt(answer?.place);
  }

  async function clicked(event: MouseEvent, page: number) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const hit = await api
      .pageHit(
        shownRevision,
        page,
        (event.clientX - box.left) / SCALE,
        (event.clientY - box.top) / SCALE,
      )
      .catch(() => null);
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
      "wait",
      "compile",
      "draw",
      "other",
      "transfer",
      "paint",
      "frames",
      "pictures",
      "kilobytes",
      "fetches",
      "missed",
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
    for (const config of [SCALE, 2]) {
      density = config;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: fixture },
      });
      await request();
      const letters: Sample[] = [];
      const bursts: Sample[] = [];
      const places: Record<string, unknown> = {};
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
          message = `${config.toFixed(2)} ${place.name}: letter ${index + 1}`;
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
        places[place.name] = {
          page,
          single: summary(single),
          burst: summary(burst),
        };
      }
      results[`density ${config.toFixed(2)}`] = {
        ...places,
        all: { single: summary(letters), burst: summary(bursts) },
      };
      report = JSON.stringify(results, null, 2);
    }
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
    // Moving the window to a screen of another density draws the pages again.
    let screen: MediaQueryList;
    const follow = () => {
      screen?.removeEventListener("change", follow);
      screen = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      screen.addEventListener("change", follow);
      if (measuring) return;
      density = SCALE * window.devicePixelRatio;
      if (sheets.length > 0) void repaint();
    };
    follow();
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
      screen.removeEventListener("change", follow);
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
        <canvas use:canvasAt={page} aria-label="Page {page + 1}"></canvas>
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
  canvas {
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
