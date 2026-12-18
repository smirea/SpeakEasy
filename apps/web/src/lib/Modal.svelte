<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Icon, X } from "./icons/index.ts";

  let {
    title,
    children,
    close,
    wide = false,
  }: {
    title: string;
    children: Snippet;
    close: () => void;
    wide?: boolean;
  } = $props();
  let element: HTMLDialogElement;
  onMount(() => {
    element.showModal();
    (element.querySelector("input:not([type=checkbox],[hidden]),textarea") as HTMLElement | null)?.focus();
    return () => element.close();
  });
</script>
<dialog {@attach feedback(undefined, () => ({ title, wide }))} bind:this={element} class:wide aria-label={title} oncancel={close}
  onclick={e=>{if(e.target===element)close();}}>
  <div class="inner">
    <header class="row between"><h2>{title}</h2><button class="icon" aria-label="Close" onclick={close}><Icon draw={X} size={19}/></button></header>
    <section>{@render children()}</section>
  </div>
</dialog>

<style>
  dialog {
    /* Center the native dialog in the visible part of the page, even after Safari pans. */
    inset-block:var(--visible-top,0px) calc(100% - var(--visible-height,100%) - var(--visible-top,0px));
    margin:auto; width:min(448px, calc(100% - 28px)); max-width:none;
    max-height:calc(var(--visible-height,100dvh) - 38px); overflow:auto; overscroll-behavior:contain;
    border:0; background:var(--surface); color:var(--ink); border-radius:17px; box-shadow:var(--shadow);
  }
  dialog.wide { width:min(530px,calc(100% - 28px)); }
  dialog::backdrop { background:rgb(16 29 24 / .31); backdrop-filter:blur(2px); animation:shade 125ms ease-out; }
  @keyframes shade { from { opacity:0; } }
  .inner { padding:22px 24px 24px; }
  header { margin-bottom:17px; }
  header .icon { margin-right:-6px; }
  h2 { font-size:19px; line-height:1.35; overflow-wrap:anywhere; }
  @media(max-width:520px) {
    .inner { padding:18px; }
    dialog { max-height:calc(var(--visible-height,100dvh) - 20px); }
  }
</style>
