<script lang="ts">
  type Props = {
    /** Names the group for a screen reader. */
    label: string;
    /** The value as it is shown, units included. */
    text: string;
    lessLabel: string;
    moreLabel: string;
    atMin: boolean;
    atMax: boolean;
    onstep: (direction: 1 | -1) => void;
    describedBy?: string;
  };

  let {
    label,
    text,
    lessLabel,
    moreLabel,
    atMin,
    atMax,
    onstep,
    describedBy,
  }: Props = $props();
</script>

<div
  class="step"
  role="group"
  aria-label={label}
  aria-describedby={describedBy}
>
  <button
    type="button"
    aria-label={lessLabel}
    disabled={atMin}
    onclick={() => onstep(-1)}>−</button
  >
  <span aria-live="polite">{text}</span>
  <button
    type="button"
    aria-label={moreLabel}
    disabled={atMax}
    onclick={() => onstep(1)}>+</button
  >
</div>
