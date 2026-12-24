<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Check } from "@whimsical-icons/lucide-svelte";
  import { formatWarning, type Entry } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";

  // One small sign for whatever may not work about a plan. It says what on a tap, and people can wave it off for everyone.
  let { room, entry, settles = true }: { room: Room; entry: Entry; /** A proposal has nothing to hide a warning on yet. */ settles?: boolean } = $props();
  const id = $props.id();
  const text = $derived(entry.warnings.map(warning => formatWarning(warning, room)));
  let open = $state(false);
</script>

<button class="sign" class:open popovertarget={id} style:anchor-name="--{id}" title={open ? undefined : text.join("\n")} aria-label={text.join(", ")} {@attach feedback(undefined, () => ({ item: entry.item.name, warnings: entry.warnings }))}>
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 2.8 20h18.4zM12 10v4.2M12 17.2v.01"/></svg>
</button>
<div {id} popover="auto" style:position-anchor="--{id}" ontoggle={event => (open = event.newState === "open")}>
  {#each text as line (line)}<p>{line}</p>{/each}
  {#if settles}<button title="Fine, hide this" aria-label="Fine, hide this" onclick={() => void room.allow(entry)}><Check size={18}/></button>{/if}
</div>

<style>
  .sign { position:relative; flex:none; display:grid; place-items:center; align-self:center; width:32px; height:40px; color:var(--warn); transition:scale 120ms var(--ease-out-fast); }
  .sign:active { scale:.88; }
  div { position:fixed; inset:auto; position-area:top span-left; position-try-fallbacks:bottom span-left; margin:0; padding:8px 12px; border:1px solid var(--line); background:var(--raised,var(--surface)); color:var(--ink); font-size:13px; line-height:1.45; box-shadow:0 6px 22px rgb(0 0 0/.22); }
  div:popover-open { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:2px 12px; max-width:min(320px,calc(100vw - 24px)); animation:up 130ms var(--ease-out-fast); }
  div button { display:grid; place-items:center; width:34px; height:32px; margin:-4px -6px -4px 0; color:var(--accent); }
  p { grid-column:1; }
  div button { grid-area:1 / 2 / span 9; }
  @keyframes up { from { opacity:0; translate:0 4px; } }
</style>
