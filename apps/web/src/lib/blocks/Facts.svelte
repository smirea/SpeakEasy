<script lang="ts">
  import type { Fact, FactIcon } from "@repo/shared";

  // Facts in one line. An icon says "bedrooms" in less room than the word, and the word still shows on a hover.
  let { facts }: { facts: Fact[] } = $props();
  const drawings: Record<FactIcon, string> = {
    bed: '<path d="M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4M12 4v6M2 18h20"/>',
    bath: '<path d="M10 4 8 6M17 19v2M2 12h20M7 19v2M9 5 7.62 3.62A2.12 2.12 0 0 0 4 5v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
    person: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 6.5V12l3.5 2"/>',
  };
</script>

{#each facts as { text, icon, says }, i (i)}<span title={icon && icon !== "clock" ? says : undefined}>{#if icon}<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{@html drawings[icon]}</svg>{/if}{text}</span>{/each}

<style>
  span { max-width:100%; font-variant-numeric:tabular-nums; }
  svg { display:inline-block; margin-inline-end:.34em; vertical-align:-.16em; opacity:.8; }
</style>
