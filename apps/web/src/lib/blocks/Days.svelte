<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { itemIcon, localDate, type PartOf, type ViewGroup } from "@repo/shared";
  import ItemIcon from "../ItemIcon.svelte";
  import Cover from "./Cover.svelte";
  import type { BlockHost } from "./host.ts";
  import GroupTabs from "./GroupTabs.svelte";
  import MapCanvas, { type Pin } from "./MapCanvas.svelte";
  import { untrack } from "svelte";

  // Days in order: when and where. With a map, one day at a time under its own map.
  let { room, part, groups }: { room: BlockHost; part: PartOf<"items">; groups: ViewGroup[] } = $props();
  let failed = $state(false), active = $state("");
  // During the trip it opens on today.
  let chosen = $state(untrack(() => Math.max(0, groups.findIndex(group => group.date === localDate()))));
  const map = $derived(!!part.map && !failed && groups.some(group => group.rows.some(row => row.pin)));
  const single = $derived(map && groups.length > 1);
  const current = $derived(Math.min(chosen, groups.length - 1));
  const shown = $derived(single ? [groups[current]] : groups);
  const pins = $derived.by(() => {
    const seen = new Map<string, Pin>(), rows = shown.flatMap(group => group.rows);
    // A day that goes nowhere shows the whole trip instead of an empty map.
    for (const row of rows.some(row => row.pin) ? rows : groups.flatMap(group => group.rows)) if (row.pin && row.item && !seen.has(row.item.id))
      seen.set(row.item.id, { id: row.item.id, lat: row.item.lat!, lng: row.item.lng!, label: String(row.pin), name: row.name, color: "var(--accent)" });
    return [...seen.values()];
  });
  let kept: Pin[] = [];
  const steady = $derived((kept = JSON.stringify(kept) === JSON.stringify(pins) ? kept : pins));
  const short = (title?: string) => title?.split(" · ")[0] ?? "";
</script>

{#snippet stops(group: ViewGroup)}
  <ol>
    {#each group.rows as row (row.id)}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <li class:active={!!active && active === row.item?.id} class:step={!row.item} data-item={row.item?.id}
        onpointerenter={event => { if (event.pointerType === "mouse" && row.pin) active = row.item?.id ?? ""; }}
        {@attach feedback("DayStop", () => ({ name: row.name, time: row.time, confirmed: row.confirmed }))}>
        {#if group.rows.some(other => other.time)}<time>{row.time?.split("–")[0] ?? ""}</time>{/if}
        <div class="words">
          <div class="head">
            {#if row.item && !row.item.photo}<ItemIcon type={itemIcon(row.item).icon} size={15}/>{/if}
            {#if row.item}{@const item = row.item}<button class="name" onclick={() => room.open(item)}>{row.name}</button>
            {:else if row.href}<a class="name" href={row.href} target={/^https?:/.test(row.href) ? "_blank" : undefined} rel="noopener noreferrer">{row.name}</a>
            {:else}<span class="name">{row.name}</span>{/if}
          </div>
          {#if row.label || row.time?.includes("–") || row.confirmed || row.note}
            <p>{[row.label, row.time?.includes("–") ? `until ${row.time.split("–")[1].trim()}` : "", row.note].filter(Boolean).join(" · ")}{#if row.confirmed}<span class="confirmed">{row.label || row.time?.includes("–") || row.note ? " · " : ""}Confirmed</span>{/if}</p>
          {/if}
          {#each row.warnings as warning (warning)}<p class="warning">{warning}</p>{/each}
        </div>
        {#if row.item?.photo}<div class="picture"><Cover {room} {row} show="rating" quick={false}/></div>{/if}
      </li>
    {/each}
  </ol>
{/snippet}

<div class="days" class:map class:many={shown.length > 1} {@attach feedback(undefined, () => ({ days: groups.map(group => group.title), chosen, map }))}>
  {#if single}<div class="tabs"><GroupTabs titles={groups.map((group, i) => short(group.title) || `Day ${i + 1}`)} bind:chosen/></div>{/if}
  {#if map}<div class="view"><MapCanvas pins={steady} {active} pick={id => (active = id)} fail={() => (failed = true)}/></div>{/if}
  <div class="list">
    {#each shown as group, g (single ? current : g)}
      <section>
        {#if group.title && !(single && group.title === short(group.title))}<h4>{group.title}{#if !group.rows.length}<span>Nothing planned</span>{/if}</h4>{:else if !group.rows.length}<p class="none">Nothing planned</p>{/if}
        {@render stops(group)}
      </section>
    {:else}<p class="none">Nothing is planned yet.</p>{/each}
  </div>
</div>

<style>
  .view { height:clamp(240px,60cqi,360px); }
  section { min-width:0; padding-bottom:6px; }
  section + section { border-top:1px solid var(--line); }
  h4 { margin:0; padding:9px var(--gutter-end,0px) 5px var(--gutter-start,0px); font-size:14.5px; font-weight:640; letter-spacing:-.012em; }
  h4 span { margin-inline-start:9px; color:var(--muted); font-size:13px; font-weight:450; letter-spacing:0; }
  ol { margin:0; padding:0; list-style:none; }
  li { display:flex; align-items:stretch; min-height:50px; padding-inline-start:var(--gutter-start,0px); transition:background-color 120ms; }
  li + li { margin-top:2px; }
  li:has(.picture) { min-height:60px; }
  li.step { min-height:32px; }
  li.active { background:var(--soft); }
  time { flex:none; align-self:center; width:52px; color:var(--dim); font-size:13px; font-weight:560; font-variant-numeric:tabular-nums; }
  .words { flex:1; align-self:center; min-width:0; padding:5px 12px 5px 0; font-size:13px; line-height:1.4; }
  .head { display:flex; align-items:baseline; gap:7px; }
  .head > :global(svg) { flex:none; align-self:flex-start; margin-top:2px; color:var(--muted); }
  .name { color:var(--ink); font-size:14.5px; font-weight:600; line-height:1.3; letter-spacing:-.012em; text-decoration:none; overflow-wrap:anywhere; }
  .step .name { font-weight:450; }
  :is(button, a).name:hover { color:var(--accent); }
  p { margin:0; color:var(--muted); }
  .confirmed { color:var(--accent); }
  .warning { color:var(--warn); }
  .picture { flex:none; width:clamp(104px,28%,190px); margin-inline-end:var(--spare,0px); }
  .none { padding:14px var(--gutter-end,0px) 14px var(--gutter-start,0px); font-size:13px; }
  @container block (min-width:760px) {
    /* Days stand beside each other like in a calendar. */
    .many .list { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr)); gap:0 30px; margin-inline:var(--gutter-start,0px) var(--gutter-end,0px); overflow:hidden; }
    .many section { margin-top:-1px; border-top:1px solid var(--line); }
    .many section > * { --gutter-start:0px; --gutter-end:0px; --spare:0px; }
    .many .picture { margin-inline-end:0; }
    .map { display:grid; grid-template-columns:clamp(350px,38%,480px) minmax(0,1fr); }
    .map .tabs { grid-column:1 / -1; }
    .map > * { --gutter-start:16px; --gutter-end:16px; --spare:0px; }
    .map .view { grid-column:2; height:auto; min-height:clamp(420px,42cqi,560px); }
    .map .list { grid-column:1; grid-row:2; overflow-y:auto; max-height:clamp(420px,42cqi,560px); }
    .map .list:nth-child(2) { grid-row:1; }
  }
</style>
