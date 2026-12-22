<script lang="ts">
  import { currencyOptions } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import SegmentedPicker from "./SegmentedPicker.svelte";

  let {
    room,
    compact = false,
  }: {
    room: Room;
    compact?: boolean;
  } = $props();

  const currencies = $derived(currencyOptions(room.trip?.lists ?? [], room.rates, room.currency));
  const options = $derived(
    currencies.map(code => ({
      value: code,
      label: code,
      title: room.currency === code
        ? `Showing prices in ${code} — click again to show as listed`
        : `Show all prices in ${code}`,
    })),
  );
</script>

<SegmentedPicker
  label="Currency"
  {options}
  value={room.currency}
  {compact}
  feedbackName="CurrencyPicker"
  feedbackData={() => ({ currency: room.currency, options: currencies, compact })}
  onChoose={code => void room.toggleUnitPreference("currency", code)}
/>
