<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatMeters, legText, localDate, type PartOf, type ViewGroup } from "@repo/shared";
  import type { BlockHost } from "./host.ts";
  import GroupTabs from "./GroupTabs.svelte";
  import ItemPhoto from "./ItemPhoto.svelte";
  import { useLegs } from "./legs.svelte.ts";
  import MapCanvas, { type Pin } from "./MapCanvas.svelte";
  import { untrack } from "svelte";

  // Days in order: when, where, and how to get to the next place. With a route, one day at a time under its own map.
  let { room, part, groups }: { room: BlockHost; part: PartOf<"items">; groups: ViewGroup[] } = $props();
  let failed = $state(false), active = $state("");
  // During the trip it opens on today.
  let chosen = $state(untrack(() => Math.max(0, groups.findIndex(group => group.date === localDate()))));
  const map = $derived(!!part.route && !failed && groups.some(group => group.rows.some(row => row.pin)));
  const single = $derived(map && groups.length > 1);
  const current = $derived(Math.min(chosen, groups.length - 1));
  const shown = $derived(single ? [groups[current]] : groups);
  const legs = useLegs(() => room, () => shown, () => true);
  const pins = $derived.by(() => {
    const seen = new Map<string, Pin>();
    for (const row of shown.flatMap(group => group.rows)) if (row.pin && row.item && !seen.has(row.item.id))
      seen.set(row.item.id, { id: row.item.id, lat: row.item.lat!, lng: row.item.lng!, label: String(row.pin), name: row.name, color: "var(--accent)" });
    return [...seen.values()];
  });
  let kept: Pin[] = [];
  const steady = $derived((kept = JSON.stringify(kept) === JSON.stringify(pins) ? kept : pins));
  const paths = $derived(map ? shown.flatMap(group => legs.path(group, "var(--accent)")) : []);
  const short = (title?: string) => title?.split(" · ")[0] ?? "";
</script>

<div class="days" {@attach feedback(undefined, () => ({ days: groups.map(group => group.title), chosen, map }))}>
  {#if single}<GroupTabs titles={groups.map((group, i) => short(group.title) || `Day ${i + 1}`)} bind:chosen/>{/if}
  {#if map}<div class="view"><MapCanvas pins={steady} {paths} {active} pick={id => (active = id)} fail={() => (failed = true)}/></div>{/if}
  {#each shown as group, g (single ? current : g)}
    {#if group.title && !(single && group.title === short(group.title))}<h4>{group.title}</h4>{/if}
    <ol>
      {#each group.rows as row (row.id)}
        {@const leg = legs.after(row)}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <li class:active={!!active && active === row.item?.id} class:step={!row.item} data-item={row.item?.id}
          onpointerenter={event => { if (event.pointerType === "mouse" && row.pin) active = row.item?.id ?? ""; }}
          {@attach feedback("DayStop", () => ({ name: row.name, time: row.time, confirmed: row.confirmed }))}>
          <time>{row.time?.split("–")[0] ?? ""}</time>
          <div class="words">
            {#if row.item}{@const item = row.item}<button class="name" onclick={() => room.open(item)}>{row.name}</button>
            {:else if row.href}<a class="name" href={row.href} target={/^https?:/.test(row.href) ? "_blank" : undefined} rel="noopener noreferrer">{row.name}</a>
            {:else}<span class="name">{row.name}</span>{/if}
            {#if row.label || row.time?.includes("–") || row.confirmed || row.note}
              <p>{[row.label, row.time?.includes("–") ? `until ${row.time.split("–")[1].trim()}` : "", row.note].filter(Boolean).join(" · ")}{#if row.confirmed}<span class="confirmed">{row.label || row.note ? " · " : ""}Confirmed</span>{/if}</p>
            {/if}
            {#each row.warnings as warning (warning)}<p class="warning">{warning}</p>{/each}
          </div>
          {#if row.item}{@const item = row.item}<button class="cover" tabindex="-1" aria-label={row.name} onclick={() => room.open(item)}><ItemPhoto {room} {item}/></button>{/if}
        </li>
        {#if leg}<li class="leg" title={formatMeters(leg.meters, room.distance)}><span></span><span>{legText(leg)}</span></li>{/if}
      {:else}<li class="step"><span></span><p>Nothing planned</p></li>{/each}
    </ol>
  {:else}<p class="none">Nothing is planned yet.</p>{/each}
</div>

<style>
  .days { border-block:1px solid var(--line); }
  .view { height:clamp(220px,50cqi,360px); border-top:1px solid var(--line); }
  h4 { margin:0; padding:15px var(--gutter-end,0px) 8px var(--gutter-start,0px); font-size:13.5px; font-weight:620; }
  ol + h4 { border-top:1px solid var(--line); }
  ol { margin:0; padding:0; list-style:none; }
  li { display:grid; grid-template-columns:46px minmax(0,1fr) auto; align-items:center; gap:12px; min-height:64px; padding-inline-start:var(--gutter-start,0px); border-top:1px solid var(--line); transition:background-color 120ms; }
  li.step { min-height:44px; }
  li.active { background:var(--soft); }
  time { color:var(--muted); font-size:12.5px; font-variant-numeric:tabular-nums; }
  .words { min-width:0; padding-block:8px; font-size:12.5px; line-height:1.4; }
  .name { color:var(--ink); font-size:14px; font-weight:580; line-height:1.3; letter-spacing:-.01em; text-decoration:none; overflow-wrap:anywhere; }
  .step .name { font-weight:450; }
  :is(button, a).name:hover { color:var(--accent); }
  p { margin:0; color:var(--muted); }
  .confirmed { color:var(--accent); }
  .warning { color:var(--warn); }
  .cover { align-self:stretch; width:84px; min-height:64px; margin-inline-end:var(--spare,0px); overflow:hidden; }
  .leg { min-height:0; padding-block:5px; color:var(--muted); font-size:12px; }
  .none { padding:14px var(--gutter-end,0px) 14px var(--gutter-start,0px); font-size:13px; }
  @container block (max-width:560px) { .cover { width:76px; margin-inline-end:0; } }
</style>
