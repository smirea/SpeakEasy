<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  // Lines beside the days, from where a plan is to where someone would move it. They run in the margin, so they cross no words.
  let { moves, active, width }: { moves: { id: string; from: string }[]; active: string; /** Of the margin. */ width: number } = $props();
  type Line = { id: string; path: string; head: string };
  let svg = $state<SVGSVGElement>(), lines = $state.raw<Line[]>([]);

  function measure() {
    const around = svg?.parentElement;
    if (!around) return;
    const { top, right } = around.getBoundingClientRect(), ends: { id: string; start: number; end: number }[] = [];
    const middle = (selector: string) => {
      const box = around.querySelector(selector)?.getBoundingClientRect();
      return box && box.top + box.height / 2 - top;
    };
    for (const { id, from } of moves) {
      const start = middle(`[data-origin="${from}"]`), end = middle(`[data-ghost="${id}"]`);
      if (start !== undefined && end !== undefined) ends.push({ id, start, end });
    }
    // The longest runs outermost, so lines that go the same way never cross.
    ends.sort((a, b) => Math.abs(a.end - a.start) - Math.abs(b.end - b.start));
    const room = right - around.getBoundingClientRect().left, edge = room - width + 3, step = Math.min(7, (width - 11) / Math.max(1, ends.length));
    lines = ends.map(({ id, start, end }, i) => {
      const x = Math.min(room - 3, edge + 7 + step * (i + 1)), down = end > start ? 1 : -1, bend = Math.min(9, Math.abs(end - start) / 2);
      // Two on one line start a little apart.
      return {
        id,
        path: `M${edge} ${start} H${x - bend} Q${x} ${start} ${x} ${start + bend * down} V${end - bend * down} Q${x} ${end} ${x - bend} ${end} H${edge + 1}`,
        head: `M${edge + 6} ${end - 5} L${edge} ${end} L${edge + 6} ${end + 5}`,
      };
    });
  }
  $effect(() => {
    void moves; void width;
    if (!svg?.parentElement) return;
    const seen = new ResizeObserver(measure);
    seen.observe(svg.parentElement);
    for (const day of svg.parentElement.querySelectorAll(".day")) seen.observe(day);
    return () => seen.disconnect();
  });
</script>

<svg bind:this={svg} aria-hidden="true" {@attach feedback(undefined, () => ({ moves: moves.length }))}>
  {#each lines as { id, path, head } (id)}<g class:active={active === id}><path class="way" d={path}/><path d={head}/></g>{/each}
</svg>

<style>
  svg { position:absolute; inset:0; width:100%; height:100%; overflow:visible; pointer-events:none; }
  path { fill:none; stroke:var(--accent); stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; }
  .way { stroke-dasharray:1 5; }
  g { opacity:.72; transition:opacity 140ms; animation:in 200ms ease-out; }
  .active { opacity:1; }
  .active .way { animation:flow 420ms linear infinite; }
  @keyframes flow { to { stroke-dashoffset:-6; } }
  @keyframes in { from { opacity:0; } }
</style>
