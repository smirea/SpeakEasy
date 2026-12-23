<script lang="ts">
  import { findUnits, type UnitMatch } from "@repo/shared";
  import type { BlockHost } from "./blocks/host.ts";
  import UnitValue from "./UnitValue.svelte";

  let {
    room,
    text,
    insideLink = false,
  }: {
    room: BlockHost;
    text: string;
    insideLink?: boolean;
  } = $props();

  const parts = $derived.by((): Array<string | UnitMatch> => {
    const matches = findUnits(text);
    if (!matches.length) return [text];
    const result: Array<string | UnitMatch> = [];
    let cursor = 0;
    for (const match of matches) {
      if (match.start > cursor) result.push(text.slice(cursor, match.start));
      result.push(match);
      cursor = match.end;
    }
    if (cursor < text.length) result.push(text.slice(cursor));
    return result;
  });
</script>

{#each parts as part, i (i)}
  {#if typeof part === "string"}{part}{:else}<UnitValue {room} match={part} {insideLink}/>{/if}
{/each}
