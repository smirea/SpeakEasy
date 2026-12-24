<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { viewChart, type PartOf } from "@repo/shared";
  import { seriesColor, type BlockHost } from "./host.ts";

  // Numbers side by side as bars, or a change over time as lines. Its colors come in a fixed order and its words stay in ink.
  let { part, room }: { part: PartOf<"chart">; room: BlockHost } = $props();
  const chart = $derived(viewChart(part, room.trip, room));
  const several = $derived(chart.series.length > 1);
  const color = (i: number) => (several ? seriesColor(i) : "var(--accent)");
  const low = $derived(chart.ticks[0]?.value ?? 0), high = $derived(chart.ticks.at(-1)?.value ?? 1);
  const share = (value: number) => (value - low) / (high - low || 1);

  let width = $state(0), near = $state<number>();
  const foot = 24, head = 12;
  const height = $derived(Math.max(210, Math.min(340, width * 0.27)));
  const left = $derived(Math.max(0, ...chart.ticks.map(tick => tick.text.length)) * 6.6 + 10);
  const last = $derived(chart.labels.length - 1);
  const x = (i: number) => left + 6 + (last ? (i / last) * (width - left - 18) : (width - left) / 2);
  const y = (value: number) => head + (1 - share(value)) * (height - foot - head);
  const line = (values: (number | null)[]) => values.reduce((path, value, i) => (value === null ? path : `${path}${path && values[i - 1] !== null ? "L" : "M"}${x(i).toFixed(1)} ${y(value).toFixed(1)}`), "");
  // Only as many labels as fit without touching.
  const every = $derived(Math.max(1, Math.ceil((Math.max(...chart.labels.map(label => label.length), 1) * 6.6 + 14) / ((width - left) / Math.max(1, chart.labels.length)))));
  function point(event: PointerEvent) {
    const at = event.clientX - (event.currentTarget as Element).getBoundingClientRect().left;
    near = Math.max(0, Math.min(last, Math.round(((at - left - 6) / (width - left - 18 || 1)) * last)));
  }
</script>

<figure {@attach feedback(undefined, () => ({ shape: chart.shape, labels: chart.labels, series: chart.series }))}>
  {#if several}
    <figcaption>{#each chart.series as series, i (i)}<span><i style:background={color(i)}></i>{series.name}</span>{/each}</figcaption>
  {:else if chart.series[0]?.name}<figcaption>{chart.series[0].name}</figcaption>{/if}
  {#if chart.shape === "bar"}
    <div class="bars" style:--longest={Math.max(...chart.series.flatMap(series => series.texts.map(text => text.length)))}>
      {#each chart.labels as label, l (l)}
        <span class="label" title={label}>{label}</span>
        <div class="group">
          {#each chart.series as series, i (i)}
            {@const value = series.values[l]}
            <div class="bar" title={`${label}${several ? `, ${series.name}` : ""}: ${series.texts[l] || "no value"}`}>
              {#if value !== null && value !== undefined}
                <i style:background={color(i)} style:--from={Math.min(share(value), share(0))} style:--size={Math.abs(share(value) - share(0))}></i>
              {/if}
              <span>{series.texts[l] || "–"}</span>
            </div>
          {/each}
        </div>
      {/each}
    </div>
  {:else}
    <div class="plot" bind:clientWidth={width}>
      {#if width}
        <svg {width} {height} role="img" aria-label={chart.series.map(series => series.name).join(", ")} onpointermove={point} onpointerdown={point} onpointerleave={() => (near = undefined)}
          {@attach feedback("LineChart", () => ({ points: chart.labels.length }))}>
          {#each chart.ticks as tick (tick.value)}
            <line x1={left} x2={x(last)} y1={y(tick.value)} y2={y(tick.value)}/><text x={left - 8} y={y(tick.value) + 4} text-anchor="end">{tick.text}</text>
          {/each}
          {#each chart.labels as label, i (i)}{#if i % every === 0}<text x={x(i)} y={height - 5} text-anchor={i === 0 && last ? "start" : i === last ? "end" : "middle"}>{label}</text>{/if}{/each}
          {#if near !== undefined}<line class="near" x1={x(near)} x2={x(near)} y1={head} y2={height - foot}/>{/if}
          {#each chart.series as series, i (i)}
            <path d={line(series.values)} style:stroke={color(i)}/>
            {#each series.values as value, p (p)}{#if value !== null && (near === p || last < 8)}<circle cx={x(p)} cy={y(value)} r={near === p ? 5 : 3.5} style:fill={color(i)}/>{/if}{/each}
          {/each}
        </svg>
        {#if near !== undefined}
          <div class="tip" class:flip={x(near) > width / 2} style:left={x(near) + "px"}><b>{chart.labels[near]}</b>
            {#each chart.series as series, i (i)}<span>{#if several}<i style:background={color(i)}></i>{series.name}{/if}<em>{series.texts[near] || "–"}</em></span>{/each}</div>
        {/if}
      {/if}
    </div>
  {/if}
</figure>

<style>
  figure { margin:0; padding-inline:var(--gutter-start,0px) var(--gutter-end,0px); font-size:13px; line-height:1.4; }
  figcaption { display:flex; flex-wrap:wrap; gap:4px 16px; margin-bottom:9px; color:var(--dim); font-weight:560; }
  figcaption span, .tip span { display:flex; align-items:center; gap:7px; }
  figcaption i, .tip i { width:9px; height:9px; flex:none; }
  .bars { display:grid; grid-template-columns:fit-content(42%) minmax(0,1fr); align-items:center; gap:9px 12px; }
  .label { color:var(--dim); overflow-wrap:anywhere; }
  .group { display:flex; flex-direction:column; gap:2px; min-width:0; }
  .bar { display:flex; align-items:center; gap:8px; min-height:19px; }
  /* A full bar ends where the longest value still fits behind it. */
  .bar i { --full:calc(100% - var(--longest) * .62em - 10px); flex:none; width:calc(var(--full) * var(--size)); margin-inline-start:calc(var(--full) * var(--from)); min-width:2px; height:17px; transition:width 220ms var(--ease-out-fast), filter 120ms; }
  .bar:hover i { filter:brightness(1.14); }
  .bar span { color:var(--ink); font-weight:560; font-variant-numeric:tabular-nums; white-space:nowrap; }
  .plot { position:relative; }
  svg { display:block; overflow:visible; touch-action:pan-y; }
  text { fill:var(--muted); font-size:11.5px; font-variant-numeric:tabular-nums; }
  line { stroke:var(--line); }
  .near { stroke:var(--edge); }
  path { fill:none; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
  circle { stroke:var(--surface); stroke-width:2; }
  .tip { position:absolute; bottom:calc(100% - 8px); translate:10px 0; min-width:92px; padding:7px 10px; background:var(--surface); border:1px solid var(--edge); font-size:12px; pointer-events:none; white-space:nowrap; }
  .tip.flip { translate:calc(-100% - 10px) 0; }
  .tip b { font-weight:600; }
  .tip em { margin-inline-start:auto; padding-inline-start:10px; font-style:normal; font-weight:600; font-variant-numeric:tabular-nums; }
</style>
