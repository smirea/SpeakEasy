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
    compact = false,
    feedbackName,
    feedbackData,
    onChoose,
  }: {
    label: string;
    options: readonly PickerOption[];
    value: string;
    compact?: boolean;
    feedbackName: string;
    feedbackData?: () => Record<string, unknown>;
    onChoose: (value: string) => void;
  } = $props();
</script>

{#if options.length}
  <div class="seg" class:compact role="radiogroup" aria-label={label}
    {@attach feedback(feedbackName, () => feedbackData?.() ?? { value, compact })}>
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
    display: inline-flex;
    align-items: center;
    flex: none;
    gap: 2px;
    padding: 3px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--soft);
  }
  .seg.compact {
    display: flex;
    flex: 1;
    width: 100%;
  }
  .seg button {
    padding: 4px 9px;
    border-radius: 7px;
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 620;
    letter-spacing: .035em;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
  }
  .seg.compact button {
    flex: 1;
    padding: 5px 4px;
    text-align: center;
  }
  .seg button:hover { color: var(--ink); }
  .seg button.active { background: var(--surface); color: var(--accent); box-shadow: var(--border-shadow); }
  @media(prefers-reduced-motion:no-preference) {
    .seg button:active { scale: .94; transition-duration: 65ms; }
  }
  @media(max-width:760px) {
    .seg:not(.compact) button { padding: 4px 7px; font-size: 11px; }
  }
</style>
