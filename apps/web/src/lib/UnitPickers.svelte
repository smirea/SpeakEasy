<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { distanceUnits, temperatureUnits, type DistanceUnit, type TemperatureUnit } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    compact = false,
    showDistance = true,
    showTemperature = true,
  }: {
    room: Room;
    compact?: boolean;
    showDistance?: boolean;
    showTemperature?: boolean;
  } = $props();

  function chooseDistance(unit: DistanceUnit) {
    const next: DistanceUnit | "" = room.distance === unit ? "" : unit;
    room.updatePreferences({ distance: next }).catch(room.report);
  }

  function chooseTemperature(unit: TemperatureUnit) {
    const next: TemperatureUnit | "" = room.temperature === unit ? "" : unit;
    room.updatePreferences({ temperature: next }).catch(room.report);
  }
</script>

{#if showDistance || showTemperature}
  <div class="unit-pickers" class:compact>
    {#if showDistance}
      <div class="seg" role="radiogroup" aria-label="Distance units"
        {@attach feedback("DistancePicker", () => ({ distance: room.distance, compact }))}>
        {#each distanceUnits as unit (unit)}
          {@const active = room.distance === unit}
          <button type="button" role="radio" aria-checked={active} class:active
            title={active ? `Showing distances in ${unit} — click again to show as written` : `Show all distances in ${unit}`}
            onclick={() => chooseDistance(unit)}>{unit}</button>
        {/each}
      </div>
    {/if}
    {#if showTemperature}
      <div class="seg" role="radiogroup" aria-label="Temperature units"
        {@attach feedback("TemperaturePicker", () => ({ temperature: room.temperature, compact }))}>
        {#each temperatureUnits as unit (unit)}
          {@const active = room.temperature === unit}
          <button type="button" role="radio" aria-checked={active} class:active
            title={active ? `Showing temperatures in °${unit} — click again to show as written` : `Show all temperatures in °${unit}`}
            onclick={() => chooseTemperature(unit)}>°{unit}</button>
        {/each}
      </div>
    {/if}
  </div>
{/if}

<style>
  .unit-pickers {
    display: inline-flex;
    align-items: center;
    flex: none;
    gap: 6px;
  }
  .unit-pickers.compact {
    display: flex;
    width: calc(100% - 16px);
    margin: 0 8px 8px;
  }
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
  .compact .seg {
    flex: 1;
    display: flex;
  }
  .seg button {
    padding: 4px 9px;
    border-radius: 7px;
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 620;
    letter-spacing: .03em;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
  }
  .compact .seg button {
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
    .unit-pickers:not(.compact) .seg button { padding: 4px 7px; font-size: 11px; }
  }
</style>
