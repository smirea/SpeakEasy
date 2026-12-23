<script lang="ts">
  import { fly } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Room, UndoToast } from "./room.svelte.ts";

  let { room, undo }: { room: Room; undo: UndoToast } = $props();
  let paused = $state(false);
</script>

{#key undo.id}
  <div
    class="undo-toast"
    class:paused
    role="status"
    aria-live="polite"
    in:fly={{ y: 14, duration: 190, easing: cubicOut }}
    out:fly={{ y: 10, duration: 130, easing: cubicOut }}
    onpointerenter={e => { if (e.pointerType !== "touch") { paused = true; room.pauseUndo(); } }}
    onpointerleave={e => { if (e.pointerType !== "touch") { paused = false; room.resumeUndo(); } }}
    {@attach feedback("UndoToast", () => ({ text: undo.text }))}
  >
    <span class="label truncate">{undo.text}</span>
    <button type="button" class="action" onclick={() => void room.runUndo()}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>
      <span>Undo</span>
    </button>
    <span class="bar" aria-hidden="true"></span>
  </div>
{/key}

<style>
  .undo-toast {
    position:absolute; left:50%; bottom:max(20px, calc(14px + env(safe-area-inset-bottom)));
    transform:translateX(-50%); z-index:8;
    display:flex; align-items:center; gap:12px;
    max-width:min(380px, calc(100% - 28px));
    padding:9px 10px 11px 15px; border-radius:13px; overflow:hidden;
    background:color-mix(in srgb, var(--ink) 94%, transparent);
    backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px);
    color:var(--surface); box-shadow:var(--shadow);
    font-size:13px; font-weight:500;
  }
  .label { min-width:0; }
  .action {
    flex:none; display:inline-flex; align-items:center; gap:5px;
    padding:5px 11px; border-radius:8px;
    background:var(--accent); color:#fff;
    font-size:12.5px; font-weight:640; letter-spacing:.005em;
    transition:filter 120ms var(--ease-out-fast), scale 110ms var(--ease-out-fast);
  }
  .action:hover { filter:brightness(1.08); }
  .action:active { scale:.95; }
  .bar {
    position:absolute; inset:auto 0 0 0; height:2px;
    background:color-mix(in srgb, var(--accent) 82%, var(--surface));
    transform-origin:left;
    animation:undo-drain 3000ms linear forwards;
  }
  .paused .bar { animation-play-state:paused; }
  @keyframes undo-drain { from { transform:scaleX(1); } to { transform:scaleX(0); } }
</style>
