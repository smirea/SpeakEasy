<script lang="ts">
  import type { Snippet } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { errorText } from "./api.ts";
  import Modal from "./Modal.svelte";

  let { title, action, run, close, children }: {
    title: string;
    /** What the button that goes ahead says. */
    action: string;
    /** Closes once this is done. A failure stays on screen. */
    run: () => Promise<unknown>;
    close: () => void;
    children: Snippet;
  } = $props();
  let busy = $state(false);
  let error = $state("");

  async function go() {
    busy = true;
    error = "";
    try {
      await run();
      close();
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal {title} {close}>
  <div class="stack" {@attach feedback(undefined, () => ({ action, busy }))}>
    <div class="what">{@render children()}</div>
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    <div class="row">
      <div class="grow"></div>
      <button class="btn" onclick={close}>Cancel</button>
      <button class="btn danger" disabled={busy} onclick={go}>{action}</button>
    </div>
  </div>
</Modal>

<style>
  .what { font-size:13px; overflow-wrap:anywhere; }
</style>
