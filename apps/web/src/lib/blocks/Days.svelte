<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { itemIcon, localDate, moveText, splitClockZone, type PartOf, type Proposed, type ViewGroup } from "@repo/shared";
  import Avatar from "../Avatar.svelte";
  import ItemIcon from "../ItemIcon.svelte";
  import Struck from "../Struck.svelte";
  import ProposalActions from "../ProposalActions.svelte";
  import Cover from "./Cover.svelte";
  import type { BlockHost } from "./host.ts";
  import GroupTabs from "./GroupTabs.svelte";
  import MapCanvas from "./MapCanvas.svelte";
  import { pinsOf, type Pin } from "./pins.ts";
  import { untrack } from "svelte";

  // Days in order: when and where. With a map, a message shows one day at a time. On a page every day is there to read, and
  // the map stays in view and follows whichever day someone has reached.
  let { room, part, groups, article = false }: { room: BlockHost; part: PartOf<"items">; groups: ViewGroup[]; article?: boolean } = $props();
  let failed = $state(false), active = $state("");
  // During the trip it opens on today.
  let chosen = $state(untrack(() => (article ? 0 : Math.max(0, groups.findIndex(group => group.date === localDate())))));
  const map = $derived(!!part.map && !failed && groups.some(group => group.rows.some(row => row.pin)));
  const several = $derived(map && groups.length > 1);
  const follows = $derived(article && several), single = $derived(several && !follows);
  const current = $derived(Math.min(chosen, groups.length - 1));
  const shown = $derived(single ? [groups[current]] : groups);
  const pins = $derived.by(() => {
    const rows = (follows ? [groups[current]] : shown).flatMap(group => group.rows);
    // A day that goes nowhere shows the whole trip instead of an empty map.
    return pinsOf((rows.some(row => row.pin) ? rows : groups.flatMap(group => group.rows)).map(row => ({ row })));
  });
  let kept: Pin[] = [];
  const steady = $derived((kept = JSON.stringify(kept) === JSON.stringify(pins) ? kept : pins));
  let days = $state<HTMLElement>(), top = $state<HTMLElement>(), height = $state(0);
  /** Where a tapped day's scroll is going, so the days it passes don't count. */
  let going: number | undefined, settle: ReturnType<typeof setTimeout>;
  const sections = () => [...(days?.querySelectorAll<HTMLElement>("section") ?? [])];
  function reached() {
    if (!days || !top || going !== undefined) return;
    const view = top.getBoundingClientRect(), beside = view.width < days.clientWidth * 0.8;
    const line = beside ? view.top + 110 : view.bottom + 60;
    const at = Math.max(0, sections().findLastIndex(section => section.getBoundingClientRect().top < line));
    if (at !== chosen) chosen = at;
  }
  function go(index: number) {
    chosen = going = index;
    clearTimeout(settle);
    settle = setTimeout(() => (going = undefined), 700);
    sections()[index]?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  $effect(() => {
    if (!follows) return;
    document.addEventListener("scroll", reached, { capture: true, passive: true });
    return () => { document.removeEventListener("scroll", reached, { capture: true }); clearTimeout(settle); };
  });
  const settles = $derived(room.accept && room.dismiss ? { accept: room.accept.bind(room), dismiss: room.dismiss.bind(room) } : undefined);
  /** What one person proposes to add to a day, or one of the ways they propose to spend it, which people can take at once. */
  const together = (group: ViewGroup) => [...Map.groupBy(group.rows.flatMap(({ proposed }) => (proposed?.kind === "add" ? [proposed] : [])), ({ proposal }) => `${proposal.by}:${proposal.option ?? ""}`)]
    .filter(([, proposed]) => proposed.length > 1);
  const says = ({ kind, proposal, ...rest }: Proposed) => [
    proposal.option, kind === "remove" ? "Take it off" : kind === "move" ? `from ${moveText({ kind, proposal, ...rest }, false, room.timeFormat)}` : "", proposal.note].filter(Boolean).join(" · ");
  const short = (title?: string) => title?.split(" · ")[0] ?? "";
</script>

{#snippet stops(group: ViewGroup)}
  {@const sets = together(group)}
  {@const grouped = new Set(sets.flatMap(([, proposed]) => proposed))}
  {#each sets as [key, proposed] (key)}
    {@const { by, option } = proposed[0].proposal}
    <div class="together" {@attach feedback("DayProposals", () => ({ by: room.member(by).name, option, count: proposed.length }))}>
      <Avatar {room} member={room.member(by)} size={20}/><p>{room.member(by).name} proposes {option ?? proposed.length}</p>
      {#if settles}<button onclick={() => void settles.accept(proposed)}>{option ? `Choose ${option}` : "Add all"}</button>{/if}
    </div>
  {/each}
  <ol>
    {#each group.rows as row (row.id)}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <li class:active={!!active && active === row.item?.id} class:step={!row.item} class:proposed={!!row.proposed} data-item={row.item?.id}
        onpointerenter={event => { if (event.pointerType === "mouse" && row.pin) active = row.item?.id ?? ""; }}
        {@attach feedback("DayStop", () => ({ name: row.name, time: row.time, confirmed: row.confirmed, proposed: row.proposed?.kind }))}>
        {#if group.rows.some(other => other.time)}
          {@const start = splitClockZone(row.time?.split("–")[0])}
          <time>{start.at ?? ""}{#if start.zone}<small>{start.zone}</small>{/if}</time>
        {/if}
        <div class="words">
          <div class="head">
            {#if row.item && !row.item.photo}<ItemIcon type={itemIcon(row.item).icon} size={15}/>{/if}
            {#if row.item}{@const item = row.item}<button class="name" onclick={() => room.open(item)}><Struck name={row.name} out={row.changes?.some(({ kind }) => kind === "remove") ?? false}/></button>
            {:else if row.href}<a class="name" href={row.href} target={/^https?:/.test(row.href) ? "_blank" : undefined} rel="noopener noreferrer">{row.name}</a>
            {:else}<span class="name">{row.name}</span>{/if}
          </div>
          {#if row.label || row.time?.includes("–") || row.confirmed || row.note}
            <p>{[row.label, row.time?.includes("–") ? `until ${row.time.split("–")[1].trim()}` : "", row.note].filter(Boolean).join(" · ")}{#if row.confirmed}<span class="confirmed">{row.label || row.time?.includes("–") || row.note ? " · " : ""}Booked</span>{/if}</p>
          {/if}
          {#if row.proposed}<p>{says(row.proposed)}</p>{/if}
          {#each row.changes ?? [] as change (change.proposal.id)}
            {@const member = room.member(change.proposal.by)}
            <div class="change"><Avatar {room} {member} size={18}/><p>{member.name} proposes {change.kind === "remove" ? "to skip this" : ""}{#if change.kind === "move"}<b>{moveText(change, true, room.timeFormat)}</b>{/if}{#if change.proposal.note}: {change.proposal.note}{/if}</p>
              {#if settles}<ProposalActions room={settles} proposed={[change]}/>{/if}</div>
          {/each}
          {#each row.warnings as warning (warning)}<p class="warning">{warning}</p>{/each}
        </div>
        {#if row.proposed && row.item?.photo}<img class="thumb" src={room.photo(row.item.photo, true)} alt="" loading="lazy" decoding="async" draggable="false"/>
        {:else if row.item?.photo}<div class="picture"><Cover {room} {row} show="rating" quick={false}/></div>{/if}
        {#if row.proposed}
          {@const member = room.member(row.proposed.proposal.by)}
          {#if !grouped.has(row.proposed)}<span class="who" title={`Proposed by ${member.name}`}><Avatar {room} {member} size={20}/></span>{/if}
          {#if settles}<ProposalActions room={settles} proposed={[row.proposed]}/>{/if}
        {/if}
        {#if map && row.pin}<b class="pin">{row.pin}</b>{/if}
      </li>
    {/each}
  </ol>
{/snippet}

<div class="days" class:map class:follows class:many={shown.length > 1} bind:this={days} style:--stick="{height}px" {@attach feedback(undefined, () => ({ days: groups.map(group => group.title), chosen, map }))}>
  <div class="top" bind:this={top} bind:clientHeight={height}>
  {#if several}<div class="tabs"><GroupTabs titles={groups.map((group, i) => short(group.title) || `Day ${i + 1}`)} bind:chosen={() => chosen, index => (follows ? go(index) : (chosen = index))}/></div>{/if}
  {#if map}<div class="view"><MapCanvas pins={steady} {active} pick={id => (active = id)} fail={() => (failed = true)}/></div>{/if}
  </div>
  <div class="list">
    {#each shown as group, g (single ? current : g)}
      <section>
        {#if group.title && !(single && group.title === short(group.title))}<h4>{group.title}</h4>{/if}
        {@render stops(group)}
      </section>
    {:else}<p class="none">Nothing is planned yet.</p>{/each}
  </div>
</div>

<style>
  .top { display:contents; }
  .view { height:clamp(240px,60cqi,360px); margin-inline:var(--gutter-start,0px) var(--gutter-end,0px); }
  section { min-width:0; margin-inline:var(--gutter-start,0px) var(--gutter-end,0px); padding-bottom:6px; }
  section + section { border-top:1px solid var(--line); }
  h4 { margin:0; padding:9px 0 5px; font-size:14.5px; font-weight:640; letter-spacing:-.012em; }
  ol { margin:0; padding:0; list-style:none; }
  li { display:flex; align-items:stretch; min-height:50px; transition:background-color 120ms; }
  li + li { margin-top:2px; }
  li:has(.picture) { min-height:60px; }
  li.step { min-height:32px; }
  li.active { background:var(--soft); }
  time { flex:none; align-self:center; width:70px; padding-inline-end:8px; color:var(--dim); font-size:13px; font-weight:560; font-variant-numeric:tabular-nums; white-space:nowrap; }
  time small { display:block; margin-top:-2px; color:var(--muted); font-size:11px; font-weight:560; line-height:1.3; }
  .words { flex:1; align-self:center; min-width:0; padding:5px 12px 5px 0; font-size:13px; line-height:1.4; }
  .head { display:flex; align-items:baseline; gap:7px; }
  .head > :global(svg) { flex:none; align-self:flex-start; margin-top:2px; color:var(--muted); }
  .name { color:var(--ink); font-size:14.5px; font-weight:600; line-height:1.3; letter-spacing:-.012em; text-decoration:none; overflow-wrap:anywhere; }
  .step .name { font-weight:450; }
  :is(button, a).name:hover { color:var(--accent); }
  p { margin:0; color:var(--muted); }
  .confirmed { color:var(--accent); }
  .warning { color:var(--warn); }
  .together, .change { display:flex; align-items:center; gap:8px; min-width:0; }
  .together { min-height:36px; font-size:13px; }
  .change { margin-top:2px; }
  :is(.together, .change) p { flex:1; min-width:0; }
  .change b { color:var(--ink); font-weight:600; }
  .together button { min-height:36px; color:var(--accent); font-weight:600; }
  .proposed :is(time, .words, .thumb) { opacity:.62; }
  .thumb { flex:none; align-self:center; width:46px; height:46px; object-fit:cover; filter:saturate(.55); outline:1.5px dashed var(--accent); outline-offset:-1.5px; }
  .who { flex:none; align-self:center; margin-inline-start:8px; }
  .picture { flex:none; width:clamp(104px,28%,190px); }
  .pin { flex:none; align-self:center; margin-inline-start:10px; min-width:19px; padding:0 5px; background:var(--accent); color:var(--accent-ink); font-size:11px; font-weight:680; line-height:19px; text-align:center; font-variant-numeric:tabular-nums; }
  .follows .top { display:block; position:sticky; z-index:3; top:0; padding-bottom:6px; background:var(--surface); }
  .follows .view { height:clamp(170px,38cqi,250px); }
  .follows section { scroll-margin-top:var(--stick); padding-bottom:12px; }
  .follows h4 { padding-top:12px; font-size:16px; letter-spacing:-.018em; }
  .none { padding:14px var(--gutter-end,0px) 14px var(--gutter-start,0px); font-size:13px; }
  @container block (min-width:760px) {
    /* Days stand beside each other like in a calendar. */
    .many .list { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr)); gap:0 30px; margin-inline:var(--gutter-start,0px) var(--gutter-end,0px); overflow:hidden; }
    .many section { margin:-1px 0 0; border-top:1px solid var(--line); }
    .map { display:grid; grid-template-columns:clamp(350px,36%,520px) minmax(0,1fr); margin-inline:var(--gutter-start,0px) var(--gutter-end,0px); }
    .map .tabs { grid-column:1 / -1; }
    .map > * { --gutter-start:0px; --gutter-end:16px; }
    .map .view { grid-column:2; height:auto; min-height:clamp(400px,34cqi,500px); margin-inline:0; }
    .map .list { grid-column:1; grid-row:2; overflow-y:auto; max-height:clamp(400px,34cqi,500px); }
    .map .top:not(:has(.tabs)) + .list { grid-row:1; }
    .follows.map { grid-template-columns:minmax(0,1fr) clamp(340px,46%,620px); column-gap:28px; }
    .follows .top { grid-column:2; grid-row:1; align-self:start; padding:0; }
    .follows .view { height:min(62dvh,560px); min-height:0; }
    .follows .list { grid-column:1; grid-row:1; display:block; max-height:none; margin:0; overflow:visible; }
    .follows section { margin:0; scroll-margin-top:10px; }
    .follows section:first-child { border-top:0; }
    .follows section:first-child h4 { padding-top:0; }
  }
</style>
