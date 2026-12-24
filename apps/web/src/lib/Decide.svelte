<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Check, X } from "@whimsical-icons/lucide-svelte";
  import { touchTip } from "./touchTip.ts";

  // No or yes to anything someone else put forward. It looks the same and stands last in its row wherever that is, with yes at the very end.
  let { accept, reject, preview }: { accept: () => unknown; reject: () => unknown; /** Shows what accepting would do while the mouse is on it. */ preview?: (on: boolean) => void } = $props();
</script>

<span class="decide" {@attach feedback()}>
  <button title="Turn down" aria-label="Turn down" {@attach touchTip} onclick={() => void reject()}><X size={16}/></button>
  <button class="yes" title="Accept" aria-label="Accept" {@attach touchTip} onclick={() => { preview?.(false); void accept(); }}
    onpointerenter={event => { if (event.pointerType === "mouse") preview?.(true); }} onpointerleave={() => preview?.(false)}><Check size={18}/></button>
</span>

<style>
  .decide { position:relative; flex:none; display:inline-flex; align-items:center; align-self:center; margin-inline-end:-8px; }
  button { display:grid; place-items:center; width:34px; height:40px; color:inherit; opacity:.7; transition:opacity 120ms, scale 120ms var(--ease-out-fast); }
  button:hover, .yes { opacity:1; }
  button:active { scale:.88; }
  .yes { color:var(--accent); }
</style>
