<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { currencyOptions } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    compact = false,
  }: {
    room: Room;
    compact?: boolean;
  } = $props();

  const currencies = $derived(currencyOptions(room.trip?.lists ?? [], room.rates, room.currency));

  function choose(code: string) {
    const next = room.currency === code ? "" : code;
    room.updatePreferences({ currency: next }).catch(room.report);
  }
</script>

{#if currencies.length}
  <div class="currencies" class:compact role="radiogroup" aria-label="Currency"
    {@attach feedback("CurrencyPicker", () => ({ currency: room.currency, options: currencies, compact }))}>
    {#each currencies as code (code)}
      {@const active = room.currency === code}
      <button type="button" role="radio" aria-checked={active} class:active
        title={active ? `Showing prices in ${code} — click again to show as listed` : `Show all prices in ${code}`}
        onclick={() => choose(code)}>{code}</button>
    {/each}
  </div>
{/if}

<style>
  .currencies {
    display: inline-flex;
    align-items: center;
    flex: none;
    gap: 2px;
    padding: 3px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--soft);
  }
  .currencies.compact {
    display: flex;
    width: calc(100% - 16px);
    margin: 2px 8px 8px;
  }
  .currencies button {
    padding: 4px 9px;
    border-radius: 7px;
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 620;
    letter-spacing: .035em;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
  }
  .currencies.compact button {
    flex: 1;
    padding: 5px 4px;
    text-align: center;
  }
  .currencies button:hover { color: var(--ink); }
  .currencies button.active { background: var(--surface); color: var(--accent); box-shadow: var(--border-shadow); }
  @media(prefers-reduced-motion:no-preference) {
    .currencies button:active { scale: .94; transition-duration: 65ms; }
  }
  @media(max-width:760px) {
    .currencies:not(.compact) button { padding: 4px 7px; font-size: 11px; }
  }
</style>
