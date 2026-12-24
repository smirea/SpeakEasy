<script lang="ts">
  // How much the group wants a place, as a line along the bottom of its picture. Nothing shows until someone voted.
  let { mean }: { mean: number | undefined } = $props();
</script>

{#if mean !== undefined}<span style:--mean={mean}></span>{/if}

<style>
  span { position:absolute; inset:auto 0 0; height:3px; background:rgb(255 255 255/.26); transition:opacity 130ms; pointer-events:none; }
  span::after { content:""; position:absolute; inset:0; background:var(--photo-accent); transform-origin:left; transform:scaleX(var(--mean)); transition:transform 190ms var(--ease-out-fast); }
</style>
