<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  let { replies, active, jump }: {
    replies: Map<number, number>;
    active?: Map<number, number>;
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
      if (!list.clientHeight || !svg.clientWidth) return;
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
        if (end !== undefined && anchors.get(source) !== undefined && previous.get(reply) !== source)
          ends.set(source, end);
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
      const nextDots = [...anchors].map(([seq, y]) => ({ seq, x, y }));
      const next: Line[] = [];
      for (const [reply, source] of links) {
        const y = anchors.get(reply);
        if (y === undefined) continue;
        const parent = anchors.get(source);
        const left = Math.round((x - 12) * (1 - (lanes.get(source) ?? 0) / 3)) + 2;
        let path: string;
        if (parent === undefined) path = `M${x} ${y-28} V${y}`;
        else if (previous.get(reply) === source) path = `M${x} ${parent} V${y}`;
        else {
          const r = Math.min(24, Math.max(0, (y - parent) / 2));
          const c1 = Math.round(r * (13 / 24));
          const c2 = Math.round(r * (10 / 24));
          path = `M${x} ${parent} C${x} ${parent+c1} ${left} ${parent+c2} ${left} ${parent+r}
          V${y-r} C${left} ${y-c2} ${x} ${y-c1} ${x} ${y}`;
        }
        next.push({ reply, source, path, stub: parent === undefined });
      }
      if (
        nextDots.length !== dots.length ||
        nextDots.some((d, i) => d.seq !== dots[i].seq || d.x !== dots[i].x || d.y !== dots[i].y)
      ) {
        dots = nextDots;
      }
      if (
        next.length !== lines.length ||
        next.some((l, i) => l.reply !== lines[i].reply || l.source !== lines[i].source || l.path !== lines[i].path || l.stub !== lines[i].stub)
      ) {
        lines = next;
      }
    }

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(list);
    for (const row of list.children) observer.observe(row);
    return () => observer.disconnect();
  });
</script>

<svg bind:this={svg} aria-hidden="true" class:highlighting={!!active}
  {@attach feedback(undefined, () => ({ lines: lines.length, dots: dots.length, highlighting: !!active }))}>
  {#each lines as line (line.reply)}
    <a href={"#m"+line.source} tabindex="-1" data-seq={line.reply} aria-label="Jump to replied message"
      onclick={e=>{e.preventDefault();jump(line.source);}}>
      <path d={line.path} class:stub={line.stub}/>
      <path d={line.path} class="target"/>
    </a>
  {/each}
  {#each lines as line (line.reply)}
    <path d={line.path} class="highlight" pathLength={line.stub ? undefined : 1} style:--delay={(active?.get(line.reply) ?? 0)+"ms"} class:stub={line.stub} class:lit={active?.has(line.reply)}/>
  {/each}
  {#each dots as dot (dot.seq)}
    <circle cx={dot.x} cy={dot.y} r="4" style:--delay={(active?.get(dot.seq) ?? 0)+"ms"} class:lit={active?.has(dot.seq)}/>
  {/each}
</svg>

<style>
  svg { position:absolute; inset:0 auto 0 0; width:var(--gutter); height:100%; z-index:1; pointer-events:none; fill:none; }
  path { stroke:color-mix(in srgb,var(--accent) 42%,var(--line)); stroke-width:1.8; stroke-linecap:round; transition:stroke-width 160ms var(--ease-out-fast),stroke 125ms; }
  circle { fill:color-mix(in srgb,var(--accent) 74%,var(--line)); transform-box:fill-box; transform-origin:center; transition:fill 125ms,transform 175ms var(--ease-settle); }
  .highlighting path { stroke:var(--edge); }
  .highlighting circle { fill:var(--edge); }
  path.highlight { stroke:var(--accent); opacity:0; transition:opacity 120ms,stroke-width 155ms var(--ease-out-fast); }
  path.lit { opacity:1; stroke-width:3; }
  @media(prefers-reduced-motion:no-preference) {
    path.lit:not(.stub) { stroke-dasharray:1; animation:trace 120ms var(--ease-out-fast) var(--delay) backwards; }
    circle.lit { transform:scale(1.25); transition-delay:var(--delay); }
  }
  @keyframes trace { from { stroke-dashoffset:-1; } to { stroke-dashoffset:0; } }
  circle.lit { fill:var(--accent); stroke:var(--accent); stroke-width:0; animation:ring 200ms var(--ease-out-fast) var(--delay); }
  @keyframes ring {
    from { stroke-width:1px; stroke-opacity:.35; }
    to { stroke-width:10px; stroke-opacity:0; }
  }
  .stub { stroke-dasharray:3 4; }
  a path.target { stroke:transparent; stroke-width:9; cursor:pointer; pointer-events:stroke; }
</style>
