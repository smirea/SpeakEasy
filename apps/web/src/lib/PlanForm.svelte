<script lang="ts" module>
  import { zoneCity } from "@repo/shared";
  const zones = Intl.supportedValuesOf("timeZone").map(id => ({ id, city: zoneCity(id) })).sort((a, b) => a.city < b.city ? -1 : 1);
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { X } from "@whimsical-icons/lucide-svelte";
  import { addDays, itemType, type Entry, type ItemType, type ListItem, type Plan } from "@repo/shared";
  import type { ListOp, Room } from "./room.svelte.ts";
  import { touchTip } from "./touchTip.ts";
  import SegmentedPicker from "./SegmentedPicker.svelte";

  // When something is, whether that is final and what to know then. It adds a plan, or changes the one it is given.
  let { room, type, item, plan, entry, name, date: day = "", done, cancel }: {
    room: Room;
    type: ItemType;
    item?: ListItem;
    plan?: Plan;
    /** What its day says about it, such as the time zone it would have by itself. */
    entry?: Entry;
    /** What to call something that isn't anywhere yet. */
    name?: string;
    date?: string;
    done: () => void;
    cancel?: () => void;
  } = $props();

  // The fields start from what is saved and then belong to the person typing.
  const start = untrack(() => plan);
  let date = $state(start?.date ?? untrack(() => day)), end = $state(start?.end ?? ""), time = $state(start?.time ?? ""), endTime = $state(start?.endTime ?? "");
  let zone = $state(start?.zone ?? ""), endZone = $state(start?.endZone ?? ""), confirmed = $state(!!start?.confirmed), ref = $state(start?.ref ?? ""), info = $state(start?.info ?? ""), note = $state("");
  let busy = $state(false);

  const span = $derived(itemType(type).span);
  const lasts = $derived(span !== "day" || !!start?.end);
  const lastDate = $derived(lasts ? end : "");
  const zoned = $derived(type === "travel");

  function changeDate(next: string) {
    if (date && end && next) end = addDays(end, (Date.parse(next) - Date.parse(date)) / 86_400_000);
    date = next;
  }
  async function finish(ops: ListOp[]) {
    busy = true;
    if (await room.updateLists(ops)) done();
    busy = false;
  }
  /** What it would be and why, for the others to accept. It says nothing about a booking, which nobody has yet. */
  function propose() {
    const times = { date, end: lastDate, time, endTime: time && endTime, zone, endZone };
    if (!plan) return finish([{ op: "propose", ...(item ? { item: item.id } : { add: { name, type } }), ...Object.fromEntries(Object.entries(times).filter(([, value]) => value)), ...why() }]);
    return finish([{ op: "propose", plan: plan.id, ...Object.fromEntries(Object.entries(times).map(([key, value]) => [key, value || null])), ...why() }]);
  }
  const why = () => (note.trim() ? { note: note.trim() } : {});
  const moves = $derived(!plan || date !== plan.date || lastDate !== (plan.end ?? "") || time !== (plan.time ?? "") || (time && endTime) !== (plan.endTime ?? "") || zone !== (plan.zone ?? "") || endZone !== (plan.endZone ?? ""));
  /** Whether saving asks the others first. */
  let proposing = $state(false);
  function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (proposing) return propose();
    const next = { end: lastDate, time, endTime: time && endTime, zone, endZone, ref: ref.trim(), info: info.trim() };
    if (plan) {
      // Only what this person changed, so what others wrote meanwhile stays.
      const saved = start ?? plan;
      const patch: Record<string, unknown> = {
        ...(date !== saved.date && { date }), ...(confirmed !== !!saved.confirmed && { confirmed }),
        ...Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== (saved[key as keyof typeof next] ?? "")).map(([key, value]) => [key, value || null])),
      };
      // Someone else may have moved it too. Both ends go along, so the times on screen are the ones that get saved.
      if (patch.date) patch.end = lastDate || null;
      if (patch.time) patch.endTime = endTime || null;
      return Object.keys(patch).length ? void finish([{ op: "edit-plan", plan: saved.id, ...patch }]) : done();
    }
    void finish([{
      op: "schedule", ...(item ? { item: item.id } : { add: { name, type } }), date, ...(confirmed && { confirmed }),
      ...Object.fromEntries(Object.entries(next).filter(([, value]) => value)),
    }]);
  }
</script>

{#snippet zonePicker(value: string, set: (zone: string) => void, own: string | undefined, label: string)}
  <select class="field" aria-label={label} title={label} {value} onchange={event => set(event.currentTarget.value)}>
    <option value="">{own ? `${zoneCity(own)} time` : "Local time"}</option>
    {#each zones as { id, city } (id)}<option value={id}>{city}</option>{/each}
  </select>
{/snippet}

{#snippet draw(path: string)}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{@html path}</svg>{/snippet}
{#snippet dateField()}<input class="field" type="date" aria-label="Date" value={date} oninput={event => changeDate(event.currentTarget.value)} required/>{/snippet}
{#snippet startField()}<input class="field" type="time" aria-label="Start time" bind:value={time}/>{/snippet}
{#snippet endField()}<input class="field" type="time" aria-label="End time" bind:value={endTime} disabled={!time}/>{/snippet}

<form onsubmit={save} {@attach feedback("PlanEditor", () => ({ type, date, confirmed, scheduled: !!plan }))}>
  {#if lasts || zoned}
    <div class="when" class:zoned>
      <span class="end">{span === "nights" ? "Check in" : span === "range" ? "From" : type === "travel" ? "Leaves" : "Starts"}</span>
      {@render dateField()}{@render startField()}
      {#if zoned}{@render zonePicker(zone, value => (zone = value), plan?.zone ? undefined : entry?.zone, "Time zone it starts in")}{/if}
      <span class="end">{span === "nights" ? "Check out" : type === "travel" ? "Arrives" : "Until"}</span>
      {#if lasts}<input class="field" type="date" aria-label="Last date" bind:value={end} min={date ? addDays(date, span === "nights" ? 1 : 0) : undefined}/>{/if}
      <div class:both={!lasts}>{@render endField()}</div>
      {#if zoned}{@render zonePicker(endZone, value => (endZone = value), plan?.endZone ? undefined : entry?.endZone, "Time zone it ends in")}{/if}
    </div>
  {:else}
    <div class="when simple">
      <span class="end">Date</span><div class="both">{@render dateField()}</div>
      <span class="end">Time</span><div class="both range">{@render startField()}<i>–</i>{@render endField()}</div>
    </div>
  {/if}
  {#if proposing}
    <input class="field" bind:value={note} maxlength="300" aria-label="Why" placeholder="Why" autocomplete="off"/>
  {:else}
    <div class="booked">
      <SegmentedPicker label="Status" feedbackName="PlanStatus" value={confirmed ? "yes" : ""}
        options={[{ value: "", label: "Planned", title: "Moves freely" }, { value: "yes", label: "Booked", title: "Booked or final" }]}
        onChoose={value => (confirmed = !!value)}/>
      <input class="field" bind:value={ref} maxlength="120" aria-label="Booking number" placeholder="Booking number" autocomplete="off"/>
    </div>
    <textarea class="field" bind:value={info} maxlength="2000" rows={info ? 5 : 2} aria-label="What to know" placeholder="Where to meet, what is still to pay, what to bring…"></textarea>
  {/if}
  <div class="actions">
    <button class="btn primary" disabled={busy || !date || (proposing && !moves) || (!item && !name?.trim())}>{proposing ? "Propose" : plan ? "Save" : "Add"}</button>
    <button type="button" class="icon" class:on={proposing} aria-pressed={proposing} title="Ask the others first" aria-label="Ask the others first" {@attach touchTip} onclick={() => (proposing = !proposing)}>{@render draw('<path d="M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>')}</button>
    {#if plan}<button type="button" class="icon off" disabled={busy} title={proposing ? "Propose taking it off" : "Take off the itinerary"} aria-label={proposing ? "Propose taking it off" : "Take off the itinerary"} {@attach touchTip}
      onclick={() => finish([proposing ? { op: "propose", plan: plan.id, remove: true, ...why() } : { op: "remove-plan", plan: plan.id }])}>{@render draw('<path d="M8 2v4M16 2v4M21 13V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8M3 10h18M17 17l5 5M17 22l5-5"/>')}</button>{/if}
    {#if cancel}<button type="button" class="icon cancel" title="Cancel" aria-label="Cancel" onclick={cancel}><X size={18}/></button>{/if}
  </div>
</form>

<style>
  form { display:grid; gap:10px; container:form / inline-size; }
  .when { display:grid; grid-template-columns:auto minmax(0,1.35fr) minmax(0,1fr); align-items:center; gap:7px 10px; }
  .end { color:var(--muted); font-size:13px; }
  .field { min-width:0; width:100%; }
  .when select { grid-column:2 / -1; margin-bottom:4px; }
  .both { grid-column:2 / -1; }
  .range { display:flex; align-items:center; gap:8px; color:var(--muted); }
  .booked { display:grid; grid-template-columns:auto minmax(0,1fr); gap:10px; align-items:stretch; }
  textarea { resize:vertical; min-height:62px; line-height:1.45; }
  .actions { display:flex; align-items:center; gap:4px; }
  .actions .primary { margin-inline-end:6px; }
  .on { color:var(--accent); background:var(--accent-soft); }
  .off:hover { color:var(--danger); }
  .cancel { margin-inline-start:auto; }
  @container form (min-width:480px) {
    .when.zoned .both { grid-column:auto / span 2; }
    .when.zoned { grid-template-columns:auto minmax(0,1.3fr) minmax(0,1fr) minmax(0,1.3fr); }
    .when.zoned select { grid-column:auto; margin:0; }
  }
</style>
