<script lang="ts">
  import { Check, Copy, Icon } from "./icons/index.ts";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  let { value, label = "Copy", secret = false }: { value: string; label?: string; secret?: boolean } = $props();
  let copied = $state(false);
  let input: HTMLInputElement;
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      input.select();
    }
  }
</script>
<div class="copy" {@attach feedback(undefined, () => ({ copied }))}>
  <input class="field" type={secret?"password":"text"} aria-label={label} readonly {value} bind:this={input} onclick={()=>input.select()}/>
  <button type="button" class="icon" title={copied?"Copied":label} aria-label={copied?"Copied":label} onclick={copy}>
    {#if copied}<Icon draw={Check} size={16}/>{:else}<Icon draw={Copy} size={16}/>{/if}
  </button>
</div>
<style>
  .copy {position:relative;width:100%;min-width:0;}
  input { padding-right:43px;font-family:var(--mono);font-size:12px;background:var(--soft); }
  button { position:absolute; right:4px; top:50%; transform:translateY(-50%); }
</style>
