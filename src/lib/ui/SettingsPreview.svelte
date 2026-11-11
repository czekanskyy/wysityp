<script lang="ts">
  import type { PreviewLook } from "../appearance";
  import { fontFamilyStack } from "../fonts";
  import type { SettingsCopy } from "../settingsLabels";
  import type { NotePageColor } from "./types";

  type Token = { text: string; kind?: "k" | "h" | "mth" | "mk" | "c" };

  let {
    copy,
    look,
    pageColor,
  }: {
    copy: SettingsCopy;
    look: PreviewLook;
    pageColor: NotePageColor;
  } = $props();

  const sample = $derived(copy.sample);

  // A small Typst note. The math and code are content, so they stay as is.
  const source = $derived<Token[][]>([
    [
      { text: "=", kind: "mk" },
      { text: ` ${sample.title}`, kind: "h" },
    ],
    [],
    [
      { text: "*", kind: "mk" },
      { text: sample.theorem },
      { text: "*", kind: "mk" },
      { text: ` ${sample.theoremName}` },
    ],
    [
      { text: `${sample.radius} ` },
      { text: "$R$", kind: "mth" },
      { text: ":" },
    ],
    [],
    [{ text: "$ 1/R = limsup root(n, |a_n|) $", kind: "mth" }],
    [],
    [
      { text: "-", kind: "mk" },
      { text: ` ${sample.item} ` },
      { text: "$|x| < R$", kind: "mth" },
      { text: " " },
      { text: `// ${sample.comment}`, kind: "c" },
    ],
  ]);

  const newline = "\n";
</script>

<p class="cap">{copy.previewCaption}</p>
<div class="mini" aria-hidden="true">
  <div class="sbm">
    <span class="head">{sample.folder}</span>
    <span class="on">{sample.noteA}</span>
    <span>{sample.noteB}</span>
    <span>{sample.noteC}</span>
    <span>{sample.noteD}</span>
  </div>
  <div class="ed">
    <div class="tbm">
      <span class="on">{sample.noteA}</span>
      <span>{sample.noteC}</span>
    </div>
    <div class="tb">
      <i></i><i></i><i></i><i class="wide"></i><i></i><i></i>
    </div>
    <div class="desk" data-page={pageColor}>
      <div
        class="mini-paper"
        style:font-family={fontFamilyStack("render", look.renderFont)}
        style:font-size="{look.renderSize * 0.78}px"
        style:line-height={look.lineHeight}
        style:text-align={look.align}
      >
        <h4>{sample.title}</h4>
        <p>
          <b>{sample.theorem}</b>
          {sample.theoremName}
          {sample.radius} <span class="m">R</span>
          {sample.satisfies}
        </p>
        <div class="blkm">1/R = lim sup ⁿ√|aₙ|</div>
        <div class="box">
          {sample.converges} <span class="m">|x| &lt; R</span>
          {sample.diverges} <span class="m">|x| &gt; R</span>.
        </div>
        <p class="mut">
          {sample.edge}
          <code style:font-family={fontFamilyStack("source", look.sourceFont)}
            >x = R</code
          >.
          <mark>{sample.exam}</mark>
        </p>
      </div>
    </div>
  </div>
</div>
<p class="cap">{copy.previewSource}</p>
<pre
  class="src-prev"
  aria-hidden="true"
  tabindex="-1"
  style:font-family={fontFamilyStack("source", look.sourceFont)}
  style:font-size="{look.sourceSize}px"
  style:line-height="1.6"
  style:font-variant-ligatures={look.ligatures
    ? "normal"
    : "none"}>{#each source as line, index (index)}{#if look.lineNumbers}<span
        class="ln">{index + 1}</span
      >{/if}{#each line as token, at (at)}{#if token.kind}<span
          class={token.kind}>{token.text}</span
        >{:else}{token.text}{/if}{/each}{#if index < source.length - 1}{newline}{/if}{/each}</pre>
