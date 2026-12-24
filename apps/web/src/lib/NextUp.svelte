<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { addDays, itemMapUrl, formatMinutes, itemLead, nextUp, rowLabels, type Itinerary } from "@repo/shared";
  import Cover from "./blocks/Cover.svelte";
  import { memberName } from "./blocks/host.ts";
  import type { Room } from "./room.svelte.ts";

  // While people are away: where to be next and the booking to show at the door.
  let { room, view, now }: { room: Room; view: Itinerary; now: string } = $props();
  const next = $derived.by(() => {
    const up = nextUp(view, room.today, now);
    return up && up.date <= addDays(room.today, 1) ? up : undefined;
  });
  const item = $derived(next?.row.entry.item), plan = $derived(next?.row.entry.plan);
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const when = $derived.by(() => {
    if (!next) return "";
    const { date, row: { time, kind } } = next, label = rowLabels[kind];
    if (date > room.today) return [label || "Tomorrow", label ? "tomorrow" : "", time ? `at ${time}` : ""].filter(Boolean).join(" ");
    const left = time && date === room.today ? minutes(time) - minutes(now) : 0;
    return [label, !time ? "Today" : left <= 0 ? `Now, since ${time}` : left < 180 ? `In ${formatMinutes(left)}, at ${time}` : `Today at ${time}`].filter(Boolean).join(" · ");
  });
  const map = $derived(item && itemMapUrl(item));
  async function copy() {
    await navigator.clipboard.writeText(plan!.ref!);
    room.toast("Copied the booking number");
  }
</script>

{#if item && plan}
  <section {@attach feedback(undefined, () => ({ item: item.name, when }))}>
    <div class="picture" class:plain={!item.photo}><Cover {room} row={{ id: item.id, item, name: item.name, warnings: [] }} show="name" quick={false}/></div>
    <div class="words">
      <b>{when}</b>
      {#if map}<a href={map} target="_blank" rel="noopener noreferrer">{item.place ?? "Map"}</a>{/if}
      <p>{itemLead({ ...item, place: undefined }, room, memberName(room)).facts.join(" · ")}</p>
      {#if plan.ref}<button class="ref" title="Copy the booking number" onclick={copy}>Booking {plan.ref}</button>{/if}
    </div>
  </section>
{/if}

<style>
  section { display:grid; grid-template-columns:minmax(0,1.2fr) minmax(0,1fr); margin-bottom:2px; }
  .picture { height:clamp(150px,16cqi,210px); }
  .plain { height:auto; min-height:118px; }
  .words { display:flex; flex-direction:column; align-items:flex-start; justify-content:center; gap:4px; min-width:0; padding:14px var(--pad); font-size:13.5px; }
  b { font-size:clamp(17px,2.4cqi,24px); font-weight:640; letter-spacing:-.02em; line-height:1.2; }
  p { color:var(--dim); }
  .ref { color:var(--dim); font-variant-numeric:tabular-nums; }
  .ref:hover { color:var(--accent); }
  a { color:var(--accent); font-weight:560; text-decoration:none; }
  a:hover { text-decoration:underline; text-underline-offset:3px; }
  @container body (max-width:560px) {
    section { grid-template-columns:minmax(0,1fr); }
    .picture:not(.plain) { height:clamp(170px,48cqi,220px); }
  }
</style>
