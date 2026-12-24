<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { PickerOption } from "./SegmentedPicker.svelte";
  import { touchTip } from "./touchTip.ts";

  // Single button that cycles through states on tap, rolling the label smoothly into place.
  let {
    label,
    options,
    value,
    feedbackName,
    onChoose,
  }: {
    label: string;
    options: readonly PickerOption[];
    value: string;
    feedbackName: string;
    onChoose: (value: string) => void;
  } = $props();

  const index = $derived(Math.max(0, options.findIndex(option => option.value === value)));
  const current = $derived(options[index]);
  const next = $derived(options[(index + 1) % options.length]);
  const active = $derived(Boolean(value));

  function cycle() {
    if (next) onChoose(next.value);
  }
</script>

{#if options.length}
  <button
    type="button"
    class="cycle"
    class:active
    aria-label={`${label}: ${current?.label ?? ""}`}
    aria-pressed={active}
    title={current?.title}
    {@attach touchTip}
    onclick={cycle}
    {@attach feedback(feedbackName, () => ({ value }))}
  >
    <span class="face">
      <span class="window">
        <span class="track" style:--index={index}>
          {#each options as option, i (option.value)}
            <span class="slot" class:current={i === index} aria-hidden={i !== index}>{option.label}</span>
          {/each}
        </span>
      </span>
    </span>
  </button>
{/if}

<style>
  .cycle {
    display: flex;
    flex: 1;
    min-width: 0;
    padding: 3px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--soft);
    transition: border-color 140ms, background-color 140ms;
  }
  .face {
    display: grid;
    place-items: center;
    width: 100%;
    padding: 5px 4px;
    border-radius: 7px;
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 620;
    letter-spacing: .035em;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
    transition:
      background-color 150ms var(--ease-out-fast),
      color 140ms,
      box-shadow 150ms var(--ease-out-fast),
      scale 165ms var(--ease-settle);
  }
  .cycle:hover .face { color: var(--ink); }
  .cycle.active .face {
    background: var(--surface);
    color: var(--accent);
    box-shadow: var(--border-shadow);
  }
  .cycle:active .face { scale: .92; transition-duration: 65ms; }
  .window {
    display: block;
    width: 100%;
    height: 1.3em;
    overflow: hidden;
  }
  .track {
    display: flex;
    flex-direction: column;
    height: 100%;
    transform: translateY(calc(var(--index) * -100%));
    transition: transform 185ms var(--ease-settle);
  }
  .slot {
    flex: none;
    height: 100%;
    display: grid;
    place-items: center;
    white-space: nowrap;
    opacity: 0;
    scale: .84;
    transition: opacity 130ms var(--ease-out-fast), scale 185ms var(--ease-settle);
  }
  .slot.current {
    opacity: 1;
    scale: 1;
  }
</style>
