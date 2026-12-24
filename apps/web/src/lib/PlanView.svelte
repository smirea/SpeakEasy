<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ArrowRight, Check, Copy, Pencil } from "@whimsical-icons/lucide-svelte";
  import { defaultItemType, endDate, formatDay, itemType, zoneCity, zoneGap, zoneNote, zoneShort, type Entry } from "@repo/shared";
  import PlanForm from "./PlanForm.svelte";
  import RichText from "./RichText.svelte";
  import { ownZone, type Room } from "./room.svelte.ts";

  // One time something is on the itinerary: when, by the clock there, whether it is booked and what to know. Changing it happens in place.
  let { room, entry }: { room: Room; entry: Entry } = $props();
  const plan = $derived(entry.plan), item = $derived(entry.item), type = $derived(item.type ?? defaultItemType);
  let changing = $state(false);
  const crosses = $derived(zoneGap(entry.zone, entry.endZone, plan.date) !== 0);
  const place = (key: "from" | "to", zone: string | undefined) => String(item.details?.[key] ?? "") || (crosses && zone ? zoneCity(zone) : "");
  const nights = $derived(itemType(type).span === "nights");
  /** Both ends of something that takes people somewhere else or lasts for days. */
  const ends = $derived.by(() => {
    if (!(type === "travel" && (plan.endTime || item.details?.to)) && !plan.end) return;
    const zoned = (zone: string | undefined) => (crosses && zone ? zoneShort(zone, plan.date) : "");
    return [
      { time: plan.time ?? (nights ? item.details?.checkIn as string : undefined), date: plan.date, label: nights ? "Check in" : place("from", entry.zone), zone: zoned(entry.zone) },
      { time: plan.endTime ?? (nights ? item.details?.checkOut as string : undefined), date: endDate(entry), label: nights ? "Check out" : place("to", entry.endZone), zone: zoned(entry.endZone) },
    ];
  });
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
          <div>{#if label}<span class="label">{label}</span>{/if}<b>{time ?? formatDay(date)}{#if time && zone}<small>{zone}</small>{/if}</b>{#if time}<span>{formatDay(date)}</span>{/if}</div>
        {/each}
      </div>
    {:else}<p class="moment"><b>{formatDay(plan.date)}</b>{#if plan.time}<b>{plan.time}{plan.endTime ? `–${plan.endTime}` : ""}{#if crosses && entry.zone}<small>{zoneShort(entry.zone, plan.date)}</small>{/if}</b>{/if}</p>{/if}
    {#if note}<p class="note">{note}</p>{/if}
    {#each entry.warnings as warning (warning)}<p class="warning">{warning}</p>{/each}
    <div class="state">
      {#if plan.confirmed}<span class="confirmed"><Check size={15}/>Confirmed</span>
      {:else}<button title="It is booked or final" onclick={() => void room.editPlan(item, plan, { confirmed: true })}>Tentative<b>Confirm</b></button>{/if}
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
  .warning { margin-top:2px; color:var(--warn); font-size:13px; }
  .state { display:flex; flex-wrap:wrap; align-items:center; gap:2px 16px; margin-top:5px; font-size:13px; }
  .state > * { display:inline-flex; align-items:center; gap:5px; min-height:30px; color:var(--muted); }
  .state b { color:var(--accent); font-weight:600; }
  .state .confirmed { color:var(--accent); font-weight:560; }
  .state .ref { color:var(--ink); font-weight:560; }
  .state button:hover { color:var(--accent); }
  .change { margin-inline-start:auto; }
  .info { margin-top:5px; font-size:14px; line-height:1.5; overflow-wrap:anywhere; }
</style>
