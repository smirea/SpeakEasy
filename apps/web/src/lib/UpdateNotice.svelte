<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { RefreshCw } from "@whimsical-icons/lucide-svelte";

  // Stays until the page reloads. It sits below the header, whose controls reach across a narrow pane.
</script>

<div class="update" role="status" {@attach feedback()}>
  <span>New version ready</span>
  <button onclick={()=>location.reload()}><RefreshCw size={13}/>Reload</button>
</div>

<style>
  .update {
    position:absolute; z-index:3; top:calc(var(--header) + 8px); left:50%; translate:-50% 0; display:flex; align-items:center; gap:10px; padding:4px 4px 4px 13px;
    border:1px solid var(--edge); border-radius:11px; background:var(--surface); color:var(--dim); box-shadow:var(--shadow);
    font-size:12.5px; font-weight:540; white-space:nowrap;
  }
  button { display:flex; align-items:center; gap:6px; padding:5px 10px; border-radius:7px; background:var(--accent-soft); color:var(--accent); font-weight:620; }
  button:hover { background:var(--accent); color:var(--accent-ink,var(--surface)); }
  @media(prefers-reduced-motion:no-preference) {
    .update { animation:arrive 190ms var(--ease-settle); }
    button { transition:background-color 120ms,color 120ms,scale 155ms var(--ease-settle); }
    button:active { scale:.94; transition-duration:65ms; }
  }
  @keyframes arrive { from { opacity:0; transform:translateY(-10px) scale(.96); } }
</style>
