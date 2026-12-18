<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  let {
    title,
    checked,
    detail = "",
    change,
    disabled = false,
  }: {
    title: string;
    checked: boolean;
    detail?: string;
    change: (next: boolean) => void;
    disabled?: boolean;
  } = $props();
</script>
<button class="toggle" type="button" role="switch" aria-checked={checked} {disabled} onclick={()=>change(!checked)}
  {@attach feedback(undefined, () => ({ checked, disabled }))}>
  <span class="grow">{title}{#if detail}<small>{detail}</small>{/if}</span><i></i>
</button>
<style>
  .toggle { width:100%; display:flex; align-items:center; justify-content:space-between; gap:20px; font-size:13px; font-weight:550; padding-block:6px; }
  small { display:block; margin-top:3px; color:var(--muted); font-size:12px; font-weight:420; }
  i { position:relative; width:34px; flex:none; height:20px; border-radius:14px; background:var(--edge); transition:background .15s; }
  i::before { content:""; width:16px; height:16px; position:absolute; top:2px; left:2px; border-radius:100%; background:white; box-shadow:0 1px 3px #121e1924; transition:translate 185ms var(--ease-settle),scale 100ms; }
  .toggle:enabled:active i::before { scale:1.13 .94; }
  [aria-checked=true] i { background:var(--accent); }
  [aria-checked=true] i::before { translate:14px; }
</style>
