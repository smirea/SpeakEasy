<script lang="ts">
  import { distanceUnits, temperatureUnits } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import SegmentedPicker from "./SegmentedPicker.svelte";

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

  const distanceOptions = $derived(
    distanceUnits.map(unit => ({
      value: unit,
      label: unit,
      title: room.distance === unit
        ? `Showing distances in ${unit} — click again to show as written`
        : `Show all distances in ${unit}`,
    })),
  );

  const temperatureOptions = $derived(
    temperatureUnits.map(unit => ({
      value: unit,
      label: `°${unit}`,
      title: room.temperature === unit
        ? `Showing temperatures in °${unit} — click again to show as written`
        : `Show all temperatures in °${unit}`,
    })),
  );
</script>

{#if showDistance || showTemperature}
  <div class="unit-pickers" class:compact>
    {#if showDistance}
      <SegmentedPicker
        label="Distance units"
        options={distanceOptions}
        value={room.distance}
        {compact}
        feedbackName="DistancePicker"
        feedbackData={() => ({ distance: room.distance, compact })}
        onChoose={unit => void room.toggleUnitPreference("distance", unit)}
      />
    {/if}
    {#if showTemperature}
      <SegmentedPicker
        label="Temperature units"
        options={temperatureOptions}
        value={room.temperature}
        {compact}
        feedbackName="TemperaturePicker"
        feedbackData={() => ({ temperature: room.temperature, compact })}
        onChoose={unit => void room.toggleUnitPreference("temperature", unit)}
      />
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
    width: 100%;
  }
</style>
