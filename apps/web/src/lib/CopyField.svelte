<script lang="ts">
  import { onDestroy } from "svelte";
  import { Check, Copy } from "@whimsical-icons/lucide-svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  let { value, label = "Copy" }: { value: string; label?: string } = $props();
  let copied = $state(false);
  let input: HTMLInputElement;
  let timer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(timer));
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
      clearTimeout(timer);
      timer = setTimeout(() => (copied = false), 2000);
    } catch {
      input.select();
    }
  }
</script>
<div class="copy" {@attach feedback(undefined, () => ({ copied }))}>
  <input class="field" type="text" aria-label={label} readonly {value} bind:this={input} onclick={()=>input.select()}/>
  <button type="button" class="icon" title={copied?"Copied":label} aria-label={copied?"Copied":label} onclick={copy}>
    {#if copied}<Check size={16}/>{:else}<Copy size={16}/>{/if}
  </button>
</div>
<style>
  .copy {position:relative;width:100%;min-width:0;}
  input { padding-right:43px;font-family:var(--mono);font-size:12px;background:var(--soft); }
  button { position:absolute; right:4px; top:50%; transform:translateY(-50%); }
</style>
