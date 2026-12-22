<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { whenActive } from "./activity.svelte.ts";
  import type { PickerOption } from "./SegmentedPicker.svelte";

  // Shows only the chosen value. Pointing at it, focusing it or tapping it slides the other options out beside it.
  // With `condensed` off, every option stays visible, in the order given.
  let {
    label,
    options,
    value,
    feedbackName,
    condensed = true,
    onChoose,
  }: {
    label: string;
    options: readonly PickerOption[];
    value: string;
    feedbackName: string;
    condensed?: boolean;
    onChoose: (value: string) => void;
  } = $props();

  let root = $state<HTMLDivElement>();
  let expanded = $state(false);
  const open = $derived(expanded || !condensed);
  // The value chosen when it opened sits last, so it stays under the pointer while the others slide out to its left.
  let anchor = $state("");
  // Not every Safari says on the click itself what made it.
  let pointer = "";

  function expand() {
    if (open) return;
    anchor = value;
    expanded = true;
  }
  function close() {
    if (!condensed) return;
    // Focus can't stay on an option that is about to collapse.
    if (root?.contains(document.activeElement)) root.querySelector<HTMLElement>(".active")?.focus({ preventScroll: true });
    expanded = false;
  }
  function choose(next: string) {
    if (!open) return expand();
    if (next !== value) onChoose(next);
    if (pointer === "touch") expanded = false;
  }
  function move(e: KeyboardEvent) {
    pointer = "";
    if (e.key === "Escape" && expanded) {
      e.preventDefault();
      close();
      return;
    }
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step || !root) return;
    e.preventDefault();
    expand();
    const buttons = [...root.querySelectorAll("button")].reverse();
    if (condensed) buttons.sort((a, b) => Number(a.dataset.value === anchor) - Number(b.dataset.value === anchor));
    const from = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(from + step + buttons.length) % buttons.length].focus();
  }
  whenActive(
    document,
    "pointerdown",
    e => {
      if (!root?.contains(e.target as Node)) expanded = false;
    },
    { when: () => expanded },
  );
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="picker" class:open class:whole={!condensed} bind:this={root} role="radiogroup" aria-label={label}
  onpointerdown={e=>pointer=e.pointerType}
  onpointerenter={e=>{if(e.pointerType==="mouse")expand();}}
  onpointerleave={e=>{if(e.pointerType==="mouse")close();}}
  onfocusin={e=>{if((e.target as HTMLElement).matches(":focus-visible"))expand();}}
  onfocusout={e=>{if(!root?.contains(e.relatedTarget as Node))expanded=false;}}
  onkeydown={move}
  {@attach feedback(feedbackName, () => ({ value, open }))}>
  <!-- Laid out from the right, so a row too long for a phone starts scrolled to the chosen value. -->
  {#each options.toReversed() as option (option.value)}
    {@const active = value === option.value}
    <button type="button" role="radio" aria-checked={active} class:active class:original={!option.value}
      style:order={condensed && open && anchor===option.value ? -1 : undefined}
      data-value={option.value} title={option.title} aria-label={option.title}
      tabindex={active ? 0 : -1} aria-hidden={!open && !active}
      onclick={()=>choose(option.value)}><span>{option.label}</span></button>
  {/each}
</div>

<style>
  .picker { display:flex; flex-direction:row-reverse; flex:0 1 auto; min-width:0; overflow-x:auto; scrollbar-width:none; transition:background-color 140ms; }
  button {
    display:grid; grid-template-columns:0fr; flex:none; align-items:center; opacity:0; outline-offset:-3px;
    color:var(--muted); font-size:12px; font-weight:600; letter-spacing:.02em; font-variant-numeric:tabular-nums; white-space:nowrap;
    transition:grid-template-columns 160ms var(--ease-out-fast), opacity 130ms, color 115ms, background-color 115ms;
  }
  span { overflow:hidden; min-width:0; text-align:center; }
  /* Padding on the text would keep a closed option from reaching zero width. */
  span::before, span::after { content:""; display:inline-block; width:9px; }
  .active, .open button { grid-template-columns:1fr; opacity:1; }
  .active { color:var(--ink); }
  .active.original { color:var(--muted); }
  .open { background:var(--soft); }
  .open button:hover { color:var(--ink); background:var(--hover); }
  .open .active { color:var(--accent); background:var(--accent-soft); }
  /* The untouched value stays neutral, so a page of rows shows color only where someone chose. */
  .whole .active.original { color:var(--ink); background:var(--hover); }
  @media(prefers-reduced-motion:no-preference) {
    button:active span { scale:.92; }
    span { transition:scale 155ms var(--ease-settle); }
  }
</style>
