<script lang="ts">
  // Any text with times in it, such as "9:31 AM" or "9:00 AM–10:30 PM". Every time takes the same room, so in a column
  // the 9 stands under the 0 of 10 and what follows lines up. Use it wherever times stand in a column, and plain text where a time is only part of a line.
  let { text }: { text: string } = $props();
  const parts = $derived(text.split(/(\d{1,2}:\d{2}(?:\s?[AP]M)?)/));
</script>

{#each parts as part, i (i)}{#if i % 2}{@const [clock, half] = part.split(/\s?(?=[AP]M)/)}<span class="clock" class:short={clock.length < 5}>{clock}{#if half}<span class="half">{half}</span>{/if}</span>{:else}{part}{/if}{/each}

<style>
  .clock { font-variant-numeric:tabular-nums; white-space:nowrap; }
  .short::before { content:"0"; visibility:hidden; }
  .half { display:inline-block; margin-inline-start:.28em; }
  /* As wide as the wider of the two. */
  .half::before { content:"AM\A PM"; display:block; height:0; overflow:hidden; visibility:hidden; white-space:pre; }
</style>
