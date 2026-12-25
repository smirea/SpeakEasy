<script module lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  /** Where a row is swiped to say yes or no, and has no buttons for it. */
  export const phone = new MediaQuery("(max-width: 760px) and (pointer: coarse)");
  /** Touches a row already has, so one around it leaves them alone. */
  const taken = new WeakSet<Event>();
</script>

<script lang="ts">
  import { Check, X } from "@whimsical-icons/lucide-svelte";

  // Yes and no for a row on a phone, the way lists do it there: right accepts, left turns down. A short swipe leaves the
  // button to tap, a long one does it at once. It stands inside the row it moves, whose container has to clip sideways.
  let { accept, reject, preview }: { accept: () => unknown; reject: () => unknown; /** Shows what letting go would accept. */ preview?: (on: boolean) => void } = $props();
  const button = 76;
  let node = $state<HTMLElement>(), x = $state(0), held = $state(false), width = 1, settling = false;
  const isFull = $derived(Math.abs(x) > width / 2);
  $effect(() => { if (held) preview?.(isFull && x > 0); });

  function settle(yes: boolean) {
    if (settling) return;
    settling = true;
    held = false;
    x = yes ? width : -width;
    setTimeout(() => {
      settling = false;
      preview?.(false);
      // The row may stay, such as when a booking asks first.
      x = 0;
      void (yes ? accept() : reject());
    }, 170);
  }
  $effect(() => {
    const row = node?.parentElement;
    if (!row) return;
    row.style.transition = held ? "none" : "translate 170ms var(--ease-out-fast), background-color 120ms";
    row.style.translate = x ? `${x}px` : "";
  });
  $effect(() => {
    const row = node?.parentElement;
    if (!row || !phone.current) return;
    const ended = new AbortController(), options = { signal: ended.signal };
    let from: { id: number; x: number; y: number; at: number } | undefined, swallows = false;
    row.style.touchAction = "pan-y";
    row.addEventListener("pointerdown", event => {
      swallows = false;
      if (event.pointerType === "mouse" || !event.isPrimary || settling || taken.has(event)) return;
      taken.add(event);
      from = { id: event.pointerId, x: event.clientX, y: event.clientY, at: x };
    }, options);
    row.addEventListener("pointermove", event => {
      if (from?.id !== event.pointerId) return;
      const by = event.clientX - from.x;
      if (!held) {
        if (Math.abs(by) < 9 || Math.abs(by) < Math.abs(event.clientY - from.y) * 1.3) return;
        width = row.offsetWidth;
        held = swallows = true;
        row.setPointerCapture(event.pointerId);
      }
      x = from.at + by;
    }, options);
    row.addEventListener("pointerup", event => {
      const isTap = from && !held && !node?.contains(event.target as Node);
      from = undefined;
      // A tap on an open row only closes it.
      if (isTap && x) { x = 0; swallows = true; }
      if (!held) return;
      if (isFull) return settle(x > 0);
      held = false;
      x = Math.abs(x) > button / 2 ? Math.sign(x) * button : 0;
    }, options);
    row.addEventListener("pointercancel", () => { from = undefined; held = false; x = 0; preview?.(false); }, options);
    // Letting go is no tap on what is beneath the finger.
    row.addEventListener("click", event => { if (swallows) { event.stopPropagation(); event.preventDefault(); swallows = false; } }, { ...options, capture: true });
    document.addEventListener("pointerdown", () => { if (!from && !settling) x = 0; }, options);
    return () => {
      ended.abort();
      row.style.touchAction = row.style.translate = row.style.transition = "";
    };
  });
</script>

<span class="swipe" class:held bind:this={node}>
  {#if x > 0}<button class="yes" class:full={isFull} aria-label="Accept" style:width={x + "px"} onclick={() => settle(true)}><Check size={22}/></button>
  {:else if x < 0}<button class="no" class:full={isFull} aria-label="Turn down" style:width={-x + "px"} onclick={() => settle(false)}><X size={22}/></button>{/if}
</span>

<style>
  .swipe { display:contents; }
  button { position:absolute; z-index:2; inset-block:0; display:grid; place-items:center; overflow:hidden; }
  .yes { right:100%; background:var(--accent); color:var(--accent-ink); }
  .no { left:100%; background:var(--danger); color:var(--surface); }
  button > :global(svg) { transition:scale 140ms var(--ease-settle); }
  .full > :global(svg) { scale:1.3; }
</style>
