<script lang="ts">
  import { currencyOptions, distanceUnits, temperatureUnits, timeFormats } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import CondensedPicker from "./CondensedPicker.svelte";
  import CycleToggle from "./CycleToggle.svelte";
  import SegmentedPicker from "./SegmentedPicker.svelte";

  type Kind = "currency" | "distance" | "temperature" | "timeFormat";

  // Condensed is for tight toolbars (such as Lists). The full form puts currency on its own segmented row
  // and each binary unit toggle (distance, temperature, time) as one button that animates through its states on tap.
  let {
    room,
    condensed = false,
    show = { currency: true, distance: true, temperature: true, timeFormat: true },
  }: { room: Room; condensed?: boolean; show?: Record<Kind, boolean> } = $props();

  const currencies = $derived(currencyOptions(room.trip?.lists ?? [], room.rates, room.currency));
  const pickers = $derived(
    (
      [
        { kind: "currency", label: "Currency", name: "CurrencyPicker", noun: "prices", original: "$/€", codes: currencies, sign: "" },
        { kind: "distance", label: "Distance units", name: "DistancePicker", noun: "distances", original: "mi/km", codes: distanceUnits, sign: "" },
        { kind: "temperature", label: "Temperature units", name: "TemperaturePicker", noun: "temperatures", original: "°F/°C", codes: temperatureUnits, sign: "°" },
        { kind: "timeFormat", label: "Time format", name: "TimeFormatPicker", noun: "times", original: "12/24h", codes: timeFormats, sign: "" },
      ] as const
    ).filter(picker => show[picker.kind] && picker.codes.length),
  );
</script>

{#if pickers.length}
  <div class={condensed ? "group" : "full"} role={condensed ? "group" : undefined} aria-label={condensed ? "Units" : undefined}>
    {#each pickers as { kind, label, name, noun, original, codes, sign } (kind)}
      {@const value = room[kind]}
      {#if condensed}
        <CondensedPicker {label} {value} feedbackName={name}
          options={[
            { value: "", label: original, title: `Show ${noun} as written` },
            ...codes.map(code => ({ value: code, label: sign + code, title: `Show ${noun} in ${sign}${code}` })),
          ]}
          onChoose={code => void room.toggleUnitPreference(kind, code)}/>
      {:else if kind === "currency"}
        <SegmentedPicker {label} {value} feedbackName={name}
          options={codes.map(code => ({
            value: code,
            label: sign + code,
            title: value === code
              ? `Showing ${noun} in ${sign}${code} — click again to show as written`
              : `Show all ${noun} in ${sign}${code}`,
          }))}
          onChoose={code => void room.toggleUnitPreference(kind, code)}/>
      {:else}
        <CycleToggle {label} {value} feedbackName={name}
          options={[
            { value: "", label: original, title: `Showing ${noun} as written — click for ${sign}${codes[0]}` },
            ...codes.map((code, i) => ({
              value: code,
              label: sign + code,
              title: i + 1 < codes.length
                ? `Showing ${noun} in ${sign}${code} — click for ${sign}${codes[i + 1]}`
                : `Showing ${noun} in ${sign}${code} — click to show as written`,
            })),
          ]}
          onChoose={code => void room.toggleUnitPreference(kind, code)}/>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .full { display:flex; flex-wrap:wrap; gap:6px; }
  .full > :global(.seg) { flex-basis:100%; }
  .group {
    display:inline-flex; flex:none; min-width:0; max-width:100%; height:32px; gap:2px; overflow:hidden;
  }
  /* An open picker needs the whole width of a phone. With a mouse, hiding the others would move it out from under the pointer. */
  @media(max-width:760px) and (hover:none) {
    .group:has(> :global(.open)) > :global(:not(.open)) { display:none; }
  }
</style>
