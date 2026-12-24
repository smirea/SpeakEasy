<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ArrowRight, Check, Copy, Pencil } from "@whimsical-icons/lucide-svelte";
  import { defaultItemType, formatClock, formatDay, formatWarning, changesClock, planEnds, startZone, zoneNote, type Entry } from "@repo/shared";
  import PlanForm from "./PlanForm.svelte";
  import { touchTip } from "./touchTip.ts";
  import RichText from "./RichText.svelte";
  import { ownZone, type Room } from "./room.svelte.ts";

  // One time something is on the itinerary: when, by the clock there, whether it is booked and what to know. Changing it happens in place.
  let { room, entry }: { room: Room; entry: Entry } = $props();
  const plan = $derived(entry.plan), item = $derived(entry.item), type = $derived(item.type ?? defaultItemType);
  let changing = $state(false);
  const crosses = $derived(changesClock(entry));
  const ends = $derived(planEnds(entry));
  const note = $derived(crosses || !(plan.time ?? item.details?.checkIn) ? undefined : zoneNote(entry.zone, ownZone, plan.date));
  async function copy(ref: string) {
    await navigator.clipboard.writeText(ref);
    room.toast("Copied the booking number");
  }
</script>

<div class="plan" {@attach feedback(undefined, () => ({ item: item.name, date: plan.date, confirmed: !!plan.confirmed }))}>
  {#if changing}<PlanForm {room} {type} {item} {plan} {entry} done={() => (changing = false)} cancel={() => (changing = false)}/>
  {:else}
    {#if ends}
      <div class="ends">
        {#each ends as { time, date, label, zone }, i (i)}
          {#if i}<ArrowRight size={18}/>{/if}
          <div>{#if label}<span class="label">{label}</span>{/if}<b>{time ? formatClock(time, room.timeFormat) : formatDay(date)}{#if time && zone}<small>{zone}</small>{/if}</b>{#if time}<span>{formatDay(date)}</span>{/if}</div>
        {/each}
      </div>
    {:else}<p class="moment"><b>{formatDay(plan.date)}</b>{#if plan.time}<b>{formatClock(plan.time, room.timeFormat)}{plan.endTime ? `–${formatClock(plan.endTime, room.timeFormat)}` : ""}{#if crosses}<small>{startZone(entry)}</small>{/if}</b>{/if}</p>{/if}
    {#if note}<p class="note">{note}</p>{/if}
    {#if entry.warnings.length}<p class="warning">{entry.warnings.map(warning => formatWarning(warning, room)).join(" · ")}<button title="Fine, hide this" aria-label="Fine, hide this" {@attach touchTip} onclick={() => void room.allow(entry)}><Check size={17}/></button></p>{/if}
    <div class="state">
      {#if plan.confirmed}<span class="confirmed"><Check size={15}/>Booked</span>
      {:else}<button title="It is booked or final" onclick={() => void room.editPlan(item, plan, { confirmed: true })}>Planned<b>Mark as booked</b></button>{/if}
      {#if plan.ref}<button class="ref" title="Copy the booking number" onclick={() => copy(plan.ref!)}>{plan.ref}<Copy size={13}/></button>{/if}
      <button class="change" onclick={() => (changing = true)}><Pencil size={13}/>Change</button>
    </div>
    {#if plan.info}<div class="info"><RichText text={plan.info} {room}/></div>{/if}
  {/if}
</div>

<style>
  .plan { font-variant-numeric:tabular-nums; }
  .moment { display:flex; flex-wrap:wrap; align-items:baseline; gap:0 14px; }
  .moment b, .ends b { font-size:22px; font-weight:640; letter-spacing:-.025em; line-height:1.25; }
  .moment b + b { color:var(--accent); }
  .ends { display:grid; grid-template-columns:auto auto minmax(0,1fr); align-items:center; gap:14px; }
  .ends > :global(svg) { color:var(--muted); }
  .ends > div { min-width:0; }
  .ends span { display:block; color:var(--dim); font-size:13px; line-height:1.35; overflow-wrap:anywhere; }
  .ends .label { color:var(--muted); }
  small { margin-inline-start:5px; color:var(--muted); font-size:12px; font-weight:560; letter-spacing:0; }
  .note { margin-top:1px; color:var(--muted); font-size:13px; }
  .warning { display:flex; align-items:center; gap:4px; margin-top:2px; color:var(--warn); font-size:13px; }
  .warning button { display:grid; place-items:center; width:34px; height:32px; color:var(--accent); }
  .state { display:flex; flex-wrap:wrap; align-items:center; gap:2px 16px; margin-top:5px; font-size:13px; }
  .state > * { display:inline-flex; align-items:center; gap:5px; min-height:30px; color:var(--muted); }
  .state b { color:var(--accent); font-weight:600; }
  .state .confirmed { color:var(--accent); font-weight:560; }
  .state .ref { color:var(--ink); font-weight:560; }
  .state button:hover { color:var(--accent); }
  .change { margin-inline-start:auto; }
  .info { margin-top:5px; font-size:14px; line-height:1.5; overflow-wrap:anywhere; }
</style>
