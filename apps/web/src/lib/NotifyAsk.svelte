<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Space } from "@repo/shared";
  import { answerAsk, shouldAsk } from "./notifications.ts";

  // Says what the browser is about to ask. Browsers let a site ask only once, so a reflexive "no" would be final.
  let { spaces, report, flat }: {
    spaces: Space[];
    report: (error: unknown) => void;
    /** Nothing floats over the top of the screen it is on. */
    flat: boolean;
  } = $props();
  let shown = $state(shouldAsk());
  function answer(on: boolean) {
    shown = false;
    void answerAsk(on, spaces).catch(report);
  }
</script>

{#if shown}
  <div class:flat {@attach feedback()}>
    <span>Hear about new messages while SpeakEasy is closed?</span>
    <button class="link" onclick={()=>answer(true)}>Turn on notifications</button>
    <button class="link later" onclick={()=>answer(false)}>Not now</button>
  </div>
{/if}

<style>
  div {
    display:flex; flex-wrap:wrap; justify-content:center; gap:4px 14px; padding:8px 14px; border-bottom:1px solid var(--line);
    color:var(--dim); font-size:12.5px; animation:reveal 150ms var(--ease-out-fast);
  }
  .later { color:var(--muted); }
  @media (min-width:761px) {
    div:not(.flat) { margin-top:var(--header); }
  }
</style>
