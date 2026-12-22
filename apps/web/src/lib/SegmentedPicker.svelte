<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  export type PickerOption = {
    value: string;
    label: string;
    title?: string;
  };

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
</script>

{#if options.length}
  <div class="seg" role="radiogroup" aria-label={label}
    {@attach feedback(feedbackName, () => ({ value }))}>
    {#each options as option (option.value)}
      {@const active = value === option.value}
      <button type="button" role="radio" aria-checked={active} class:active
        title={option.title}
        onclick={() => onChoose(option.value)}>{option.label}</button>
    {/each}
  </div>
{/if}

<style>
  .seg {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 2px;
    padding: 3px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--soft);
  }
  .seg button {
    flex: 1;
    padding: 5px 4px;
    text-align: center;
    border-radius: 7px;
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 620;
    letter-spacing: .035em;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
  }
  .seg button:hover { color: var(--ink); }
  .seg button.active { background: var(--surface); color: var(--accent); box-shadow: var(--border-shadow); }
  @media(prefers-reduced-motion:no-preference) {
    .seg button:active { scale: .94; transition-duration: 65ms; }
  }
</style>
