<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  let { replies, active, jump }: {
    replies: Map<number, number>;
    active?: Set<number>;
    jump: (seq: number) => void;
  } = $props();
  let svg: SVGSVGElement;
  type Line = { reply: number; source: number; path: string; stub: boolean };
  let lines = $state.raw<Line[]>([]);
  let dots = $state.raw<{ seq: number; x: number; y: number }[]>([]);

  $effect(() => {
    const links = replies;
    const linked = new Set([...links.keys(), ...links.values()]);
    const list = svg.parentElement!;

    // Offsets are relative to the scrolling list and unaffected by hover transforms.
    function draw() {
      const anchors = new Map<number, number>();
      const previous = new Map<number, number>();
      let last: number | undefined;
      for (const row of list.querySelectorAll<HTMLElement>(":scope > article")) {
        const seq = Number(row.dataset.seq);
        if (!linked.has(seq)) continue;
        const anchor = row.querySelector<HTMLElement>("[data-anchor]");
        if (!anchor) continue;
        if (last !== undefined) previous.set(seq, last);
        last = seq;
        anchors.set(seq, row.offsetTop + anchor.offsetTop + anchor.offsetHeight / 2);
      }

      // Adjacent nodes form a straight chain. Branches travel around intervening dots.
      const ends = new Map<number, number>();
      for (const [reply, source] of links) {
        const end = anchors.get(reply);
        if (end !== undefined && previous.get(reply) !== source) ends.set(source, end);
      }
      const lanes = new Map<number, number>();
      const busy = [0, 0, 0, 0];
      for (const [source, end] of [...ends].sort(([a], [b]) => a - b)) {
        const start = anchors.get(source) ?? end - 32;
        let lane = busy.findIndex(y => y <= start);
        if (lane < 0) lane = busy.indexOf(Math.min(...busy));
        busy[lane] = end;
        lanes.set(source, lane);
      }

      const x = svg.clientWidth - 10;
      dots = [...anchors].map(([seq, y]) => ({ seq, x, y }));
      const next: Line[] = [];
      for (const [reply, source] of links) {
        const y = anchors.get(reply);
        if (y === undefined) continue;
        const parent = anchors.get(source);
        const left = Math.round((x - 12) * (1 - (lanes.get(source) ?? 0) / 3)) + 2;
        let path: string;
        if (parent === undefined) path = `M${x} ${y-28} V${y}`;
        else if (previous.get(reply) === source) path = `M${x} ${parent} V${y}`;
        else path = `M${x} ${parent} C${x} ${parent+13} ${left} ${parent+10} ${left} ${parent+24}
          V${y-24} C${left} ${y-10} ${x} ${y-13} ${x} ${y}`;
        next.push({ reply, source, path, stub: parent === undefined });
      }
      lines = next;
    }

    const observer = new ResizeObserver(entries => {
      for (const { target, contentRect } of entries) {
        if (!(target instanceof HTMLElement) || !linked.has(Number(target.dataset.seq))) continue;
        // Limit growth to six pixels even on tall cards and long-form messages.
        target.style.setProperty("--zoom", String(1 + Math.min(.014, 6 / contentRect.height)));
      }
      draw();
    });
    observer.observe(list);
    for (const row of list.children) observer.observe(row);
    return () => observer.disconnect();
  });
</script>

<svg bind:this={svg} aria-hidden="true" class:highlighting={!!active}
  {@attach feedback(undefined, () => ({ lines: lines.length, dots: dots.length, highlighting: !!active }))}>
  {#each lines as line (line.reply)}
    <a href={"#m"+line.source} tabindex="-1" data-seq={line.reply}
      onclick={e=>{e.preventDefault();jump(line.source);}}>
      <path d={line.path} class:stub={line.stub}/>
      <path d={line.path} class="target"/>
    </a>
  {/each}
  {#each lines as line (line.reply)}
    <path d={line.path} class="highlight" class:stub={line.stub} class:lit={active?.has(line.reply)}/>
  {/each}
  {#each dots as dot (dot.seq)}
    <circle cx={dot.x} cy={dot.y} r="4" class:lit={active?.has(dot.seq)}/>
  {/each}
</svg>

<style>
  svg { position:absolute; inset:0 auto 0 0; width:var(--gutter); height:100%; z-index:1; pointer-events:none; fill:none; }
  path { stroke:color-mix(in srgb,var(--accent) 42%,var(--line)); stroke-width:1.8; stroke-linecap:round; transition:stroke-width 160ms var(--ease-out-fast),stroke 125ms; }
  circle { fill:color-mix(in srgb,var(--accent) 74%,var(--line)); transition:fill 125ms,r 175ms var(--ease-settle); }
  .highlighting path { stroke:var(--edge); }
  .highlighting circle { fill:var(--edge); }
  path.highlight { stroke:var(--accent); opacity:0; transition:opacity 120ms,stroke-width 155ms var(--ease-out-fast); }
  path.lit { opacity:1; stroke-width:3; }
  circle.lit { fill:var(--accent); r:5px; stroke:var(--accent); stroke-width:0; animation:ring 200ms var(--ease-out-fast); }
  @keyframes ring {
    from { stroke-width:1px; stroke-opacity:.35; }
    to { stroke-width:10px; stroke-opacity:0; }
  }
  .stub { stroke-dasharray:3 4; }
  a path.target { stroke:transparent; stroke-width:9; cursor:pointer; pointer-events:stroke; }
</style>
