
<script lang="ts">
  let { replies, active, jump }: {
    replies: Map<number, number>;
    active?: Set<number>;
    jump: (seq: number) => void;
  } = $props();
  let svg: SVGSVGElement;
  type Line = { reply: number; source: number; path: string; dashed: boolean };
  let lines = $state.raw<Line[]>([]);
  const paths = $derived(lines.map(line => ({
    ...line,
    lit: active?.has(line.source) && active.has(line.reply),
  })).sort((a, b) => Number(!!a.lit) - Number(!!b.lit)));

  $effect(() => {
    const links = replies;
    const list = svg.parentElement!;
    const rows = [...list.querySelectorAll<HTMLElement>(":scope > article")];

    // Offsets are relative to the scrolling list and unaffected by hover transforms.
    function draw() {
      const anchors = new Map<number, number>();
      const deleted = new Set<number>();
      for (const row of rows) {
        const anchor = row.querySelector<HTMLElement>("[data-anchor]");
        if (!anchor) continue;
        const seq = Number(row.dataset.seq);
        anchors.set(seq, row.offsetTop + anchor.offsetTop + anchor.offsetHeight / 2);
        if (row.dataset.deleted) deleted.add(seq);
      }

      // Siblings share a trunk. Overlapping conversations use separate tracks in the gutter.
      const ends = new Map<number, number>();
      for (const [reply, source] of links) {
        const end = anchors.get(reply);
        if (end !== undefined) ends.set(source, end);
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

      const x = svg.clientWidth - 4;
      const next: Line[] = [];
      for (const [reply, source] of links) {
        const dest = anchors.get(reply);
        if (dest === undefined) continue;
        const parent = anchors.get(source);
        const y = dest - 5;
        const left = Math.round((x - 9) * (1 - (lanes.get(source) ?? 0) / 3)) + 2;
        const r = Math.min(8, x - left);
        const top = parent === undefined ? `M${left} ${y-27}`
          : `M${x} ${parent+5} H${left+r} q-${r} 0 -${r} ${r}`;
        const path = `${top} V${y-r} q0 ${r} ${r} ${r} H${x} m-3 -3 3 3 -3 3`;
        next.push({ reply, source, path, dashed: parent === undefined || deleted.has(source) });
      }
      lines = next;
    }

    const observer = new ResizeObserver(draw);
    observer.observe(list);
    observer.observe(svg);
    for (const row of rows) observer.observe(row);
    return () => observer.disconnect();
  });
</script>

<svg bind:this={svg} aria-hidden="true" class:highlighting={!!active}>
  {#each paths as line (line.reply)}
    <a href={"#m"+line.source} tabindex="-1" data-seq={line.reply}
      onclick={e=>{e.preventDefault();jump(line.source);}} class:lit={line.lit}>
      <path d={line.path} class:dashed={line.dashed}/>
      <path d={line.path} class="target"/>
    </a>
  {/each}
</svg>

<style>
  svg { position:absolute; inset:0 auto 0 0; width:var(--gutter); height:100%; z-index:1; pointer-events:none; fill:none; }
  path { stroke:color-mix(in srgb,var(--accent) 34%,var(--line)); stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; transition:stroke-width .15s,stroke .15s; }
  .highlighting path { stroke:var(--edge); }
  .lit path { stroke:var(--accent); stroke-width:2.75; }
  .dashed { stroke-dasharray:3 4; }
  a path.target { stroke:transparent; stroke-width:9; cursor:pointer; pointer-events:stroke; }
</style>
