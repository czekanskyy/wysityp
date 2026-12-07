<script lang="ts">
  import { untrack } from "svelte";
  import { m } from "../../paraglide/messages.js";
  import {
    TABLE_MAX_COLS,
    TABLE_MAX_ROWS,
    TABLE_MIN_COLS,
    TABLE_MIN_ROWS,
    buildTableMarkup,
    type TableBorderStyle,
  } from "../tables";
  import type { Session } from "../state/session.svelte";
  import Button from "../ui/Button.svelte";
  import Dialog from "../ui/Dialog.svelte";
  import SegmentedControl from "../ui/SegmentedControl.svelte";
  import type { SegmentOptions } from "../ui/types";

  // Table insert dialog (spec 0016, AC-10 to AC-12, AC-17 to AC-20).
  // Replaces the 6x6 toolbar popover with an 8x10 interactive hover/keyboard
  // grid, synced 1..40 x 1..12 numeric inputs, header checkboxes, border style
  // selector, 6x6 capped visual preview, and live Typst code preview.

  const GRID_ROWS = 8;
  const GRID_COLS = 10;
  const PREVIEW_CAP = 6;
  const DEFAULT_ROWS = 4;
  const DEFAULT_COLS = 3;

  const GRID_ROW_NUMS = Array.from({ length: GRID_ROWS }, (_, i) => i + 1);
  const GRID_COL_NUMS = Array.from({ length: GRID_COLS }, (_, i) => i + 1);

  let { session }: { session: Session } = $props();

  let rows = $state(DEFAULT_ROWS);
  let cols = $state(DEFAULT_COLS);
  let rowsText = $state(String(DEFAULT_ROWS));
  let colsText = $state(String(DEFAULT_COLS));
  let hoverRows = $state<number | null>(null);
  let hoverCols = $state<number | null>(null);
  let headerRow = $state(true);
  let headerCol = $state(false);
  let border = $state<TableBorderStyle>("grid");
  let gridEl = $state<HTMLDivElement | null>(null);

  let wasOpen = false;

  const uid = Math.random().toString(36).slice(2, 8);
  const rowsId = `tbl-rows-${uid}`;
  const colsId = `tbl-cols-${uid}`;

  const shownRows = $derived(hoverRows ?? rows);
  const shownCols = $derived(hoverCols ?? cols);
  const focusRow = $derived(Math.min(rows, GRID_ROWS));
  const focusCol = $derived(Math.min(cols, GRID_COLS));

  const copy = $derived.by(() => {
    void session.locale;
    return {
      title: m.tbl_title(),
      sub: m.tbl_sub(),
      sizeHeading: m.tbl_size_heading(),
      gridLabel: m.tbl_grid_label(),
      sizeReadout: (r: number, c: number) =>
        m.tbl_size_readout({ rows: r, cols: c }),
      rowsLabel: m.tbl_rows_label(),
      colsLabel: m.tbl_cols_label(),
      headerRow: m.tbl_header_row(),
      headerCol: m.tbl_header_col(),
      bordersHeading: m.tbl_borders_heading(),
      borderGrid: m.tbl_border_grid(),
      borderHorizontal: m.tbl_border_horizontal(),
      borderNone: m.tbl_border_none(),
      previewHeading: m.tbl_preview_heading(),
      previewMore: m.tbl_preview_more(),
      codeLabel: m.dlg_code_label(),
      colLabel: (n: number) => m.tbl_col_label({ n }),
      rowLabel: (n: number) => m.tbl_row_label({ n }),
      hint: m.tbl_hint(),
      insert: (r: number, c: number) => m.tbl_insert({ rows: r, cols: c }),
      cancel: m.cancel(),
      close: m.dlg_close(),
    };
  });

  const borderOptions = $derived<SegmentOptions>([
    { value: "grid", label: copy.borderGrid },
    { value: "horizontal", label: copy.borderHorizontal },
    { value: "none", label: copy.borderNone },
  ]);

  const previewRowNums = $derived(
    Array.from({ length: Math.min(shownRows, PREVIEW_CAP) }, (_, i) => i),
  );
  const previewColNums = $derived(
    Array.from({ length: Math.min(shownCols, PREVIEW_CAP) }, (_, i) => i),
  );
  const hasOverflow = $derived(
    shownRows > PREVIEW_CAP || shownCols > PREVIEW_CAP,
  );

  const built = $derived(
    buildTableMarkup({
      rows: shownRows,
      cols: shownCols,
      headerRow,
      headerCol,
      border,
      colLabel: copy.colLabel,
      rowLabel: copy.rowLabel,
    }),
  );

  function clamp(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) return min;
    return Math.max(min, Math.min(max, Math.floor(value)));
  }

  function reset() {
    rows = DEFAULT_ROWS;
    cols = DEFAULT_COLS;
    rowsText = String(DEFAULT_ROWS);
    colsText = String(DEFAULT_COLS);
    hoverRows = null;
    hoverCols = null;
    headerRow = true;
    headerCol = false;
    border = "grid";
  }

  $effect(() => {
    const open = session.tableDialogOpen;
    if (open && !wasOpen) {
      untrack(() => reset());
    }
    wasOpen = open;
  });

  function setDims(nextRows: number, nextCols: number) {
    rows = clamp(nextRows, TABLE_MIN_ROWS, TABLE_MAX_ROWS);
    cols = clamp(nextCols, TABLE_MIN_COLS, TABLE_MAX_COLS);
    rowsText = String(rows);
    colsText = String(cols);
    hoverRows = null;
    hoverCols = null;
  }

  function focusGridCell(r: number, c: number) {
    const target = gridEl?.querySelector<HTMLButtonElement>(
      `button.tc[data-r="${r}"][data-c="${c}"]`,
    );
    target?.focus();
  }

  function onGridKey(event: KeyboardEvent) {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
      return;
    }
    let nextR = Math.min(rows, GRID_ROWS);
    let nextC = Math.min(cols, GRID_COLS);
    if (event.key === "ArrowUp") {
      nextR = Math.max(TABLE_MIN_ROWS, nextR - 1);
    } else if (event.key === "ArrowDown") {
      nextR = Math.min(GRID_ROWS, nextR + 1);
    } else if (event.key === "ArrowLeft") {
      nextC = Math.max(TABLE_MIN_COLS, nextC - 1);
    } else if (event.key === "ArrowRight") {
      nextC = Math.min(GRID_COLS, nextC + 1);
    } else {
      return;
    }
    event.preventDefault();
    setDims(nextR, nextC);
    focusGridCell(nextR, nextC);
  }

  function onRowsInput(raw: string) {
    rowsText = raw;
    if (raw.trim() === "") return;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = clamp(parsed, TABLE_MIN_ROWS, TABLE_MAX_ROWS);
    rows = clamped;
    hoverRows = null;
    hoverCols = null;
    if (parsed !== clamped) {
      rowsText = String(clamped);
    }
  }

  function onColsInput(raw: string) {
    colsText = raw;
    if (raw.trim() === "") return;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = clamp(parsed, TABLE_MIN_COLS, TABLE_MAX_COLS);
    cols = clamped;
    hoverRows = null;
    hoverCols = null;
    if (parsed !== clamped) {
      colsText = String(clamped);
    }
  }

  function onNumberKey(event: KeyboardEvent) {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  }

  function previewCellText(r: number, c: number): string {
    if (headerRow && r === 0) return copy.colLabel(c + 1);
    if (headerCol && c === 0) return copy.rowLabel(headerRow ? r : r + 1);
    return "·";
  }

  function isHeaderCell(r: number, c: number): boolean {
    return (headerRow && r === 0) || (headerCol && c === 0);
  }

  function submit() {
    const finalBuilt = buildTableMarkup({
      rows,
      cols,
      headerRow,
      headerCol,
      border,
      colLabel: copy.colLabel,
      rowLabel: copy.rowLabel,
    });
    session.insertTable(finalBuilt.text, finalBuilt.firstCellOffset);
  }
</script>

<Dialog
  open={session.tableDialogOpen}
  title={copy.title}
  sub={copy.sub}
  icon="table"
  cls="tbl"
  closeLabel={copy.close}
  hint={copy.hint}
  onOpenChange={(next) => {
    if (!next) session.closeTableDialog();
  }}
>
  {#if session.tableDialogOpen}
    <div class="tbl-body">
      <div class="tbl-left">
        <div class="tbl-heading">{copy.sizeHeading}</div>
        <div
          bind:this={gridEl}
          class="tgrid"
          role="grid"
          tabindex="-1"
          aria-label={copy.gridLabel}
          onpointerleave={() => {
            hoverRows = null;
            hoverCols = null;
          }}
        >
          {#each GRID_ROW_NUMS as r (r)}
            <div role="row" style="display: contents">
              {#each GRID_COL_NUMS as c (c)}
                {@const isFocusedCell = r === focusRow && c === focusCol}
                <button
                  type="button"
                  class="tc"
                  role="gridcell"
                  data-r={r}
                  data-c={c}
                  data-autofocus={isFocusedCell ? "" : undefined}
                  tabindex={isFocusedCell ? 0 : -1}
                  aria-label={`${r} × ${c}`}
                  aria-selected={r <= shownRows && c <= shownCols
                    ? "true"
                    : "false"}
                  onpointerenter={() => {
                    hoverRows = r;
                    hoverCols = c;
                  }}
                  onclick={() => setDims(r, c)}
                  ondblclick={() => {
                    setDims(r, c);
                    submit();
                  }}
                  onkeydown={onGridKey}
                ></button>
              {/each}
            </div>
          {/each}
        </div>
        <div class="tbl-size">{copy.sizeReadout(shownRows, shownCols)}</div>

        <div class="tbl-dims">
          <div class="tbl-dim-field">
            <label for={rowsId}>{copy.rowsLabel}</label>
            <input
              id={rowsId}
              class="dlg-input"
              type="number"
              min={TABLE_MIN_ROWS}
              max={TABLE_MAX_ROWS}
              value={rowsText}
              oninput={(event) => onRowsInput(event.currentTarget.value)}
              onblur={() => {
                rowsText = String(rows);
              }}
              onkeydown={onNumberKey}
            />
          </div>
          <span class="tbl-dims-sep" aria-hidden="true">×</span>
          <div class="tbl-dim-field">
            <label for={colsId}>{copy.colsLabel}</label>
            <input
              id={colsId}
              class="dlg-input"
              type="number"
              min={TABLE_MIN_COLS}
              max={TABLE_MAX_COLS}
              value={colsText}
              oninput={(event) => onColsInput(event.currentTarget.value)}
              onblur={() => {
                colsText = String(cols);
              }}
              onkeydown={onNumberKey}
            />
          </div>
        </div>

        <div class="tbl-sep" aria-hidden="true"></div>

        <label class="tbl-opt">
          <input
            type="checkbox"
            checked={headerRow}
            onchange={(event) => {
              headerRow = event.currentTarget.checked;
            }}
          />
          <span>{copy.headerRow}</span>
        </label>
        <label class="tbl-opt">
          <input
            type="checkbox"
            checked={headerCol}
            onchange={(event) => {
              headerCol = event.currentTarget.checked;
            }}
          />
          <span>{copy.headerCol}</span>
        </label>

        <div class="tbl-heading">{copy.bordersHeading}</div>
        <SegmentedControl
          label={copy.bordersHeading}
          options={borderOptions}
          value={border}
          onchange={(next) => {
            if (next === "grid" || next === "horizontal" || next === "none") {
              border = next;
            }
          }}
        />
      </div>

      <div class="tbl-right">
        <div class="tbl-heading">{copy.previewHeading}</div>
        <div class="tbl-prev-paper">
          <table class={["tbl-prev", `b-${border}`]}>
            <tbody>
              {#each previewRowNums as r (r)}
                <tr>
                  {#each previewColNums as c (c)}
                    {#if isHeaderCell(r, c)}
                      <th
                        class="hd"
                        scope={headerRow && r === 0 ? "col" : "row"}
                      >
                        {previewCellText(r, c)}
                      </th>
                    {:else}
                      <td>{previewCellText(r, c)}</td>
                    {/if}
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if hasOverflow}
          <p class="tbl-more">{copy.previewMore}</p>
        {/if}

        <div class="dlg-field">
          <span class="dlg-field-label">{copy.codeLabel}</span>
          <pre class="codebox">{built.text}</pre>
        </div>
      </div>
    </div>
  {/if}
  {#snippet actions()}
    <Button
      variant="secondary"
      label={copy.cancel}
      onclick={() => session.closeTableDialog()}
    />
    <Button
      variant="primary"
      label={copy.insert(shownRows, shownCols)}
      onclick={submit}
    />
  {/snippet}
</Dialog>
