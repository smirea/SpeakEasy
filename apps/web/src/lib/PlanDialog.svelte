<script lang="ts">
  import { untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import {
    addDays, defaultItemType, findItem, itemType, itemTypeNames, itemTypes, logText, type ItemType,
  } from "@repo/shared";
  import ItemIcon from "./ItemIcon.svelte";
  import Modal from "./Modal.svelte";
  import type { Planning, Room } from "./room.svelte.ts";
  import SegmentedPicker from "./SegmentedPicker.svelte";

  let { room, planning, close }: { room: Room; planning: Planning; close: () => void } = $props();

  const found = $derived(findItem(room.trip, planning.item ?? ""));
  const item = $derived(found?.item);
  const plan = $derived(item?.plans?.find(plan => plan.id === planning.plan));
  // The fields start from what is saved and then belong to the person typing.
  const start = untrack(() => ({ ...plan, type: item?.type ?? defaultItemType }));
  let name = $state("");
  let type = $state<ItemType>(start.type);
  let date = $state(start.date ?? untrack(() => planning.date) ?? "");
  let end = $state(start.end ?? "");
  let time = $state(start.time ?? "");
  let endTime = $state(start.endTime ?? "");
  let confirmed = $state(!!start.confirmed);
  let ref = $state(start.ref ?? "");
  let busy = $state(false);
  let deleting = $state(false);

  const span = $derived(itemType(type).span);
  const lasts = $derived(span !== "day" || !!start.end);
  const history = $derived((room.trip?.log ?? []).filter(entry => entry.item && entry.item === item?.id).slice(0, 4));

  function changeDate(next: string) {
    if (date && end && next) end = addDays(end, (Date.parse(next) - Date.parse(date)) / 86_400_000);
    date = next;
  }
  function changeType(next: ItemType) {
    type = next;
    if (itemType(next).span === "day") end = "";
  }
  async function finish(write: Promise<unknown>) {
    busy = true;
    if (await write) close();
    busy = false;
  }
  function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (plan && item) {
      const patch = {
        ...(date !== plan.date && { date }),
        ...((end || null) !== (plan.end ?? null) && { end: end || null }),
        ...((time || null) !== (plan.time ?? null) && { time: time || null }),
        ...((endTime || null) !== (plan.endTime ?? null) && { endTime: endTime || null }),
        ...(confirmed !== !!plan.confirmed && { confirmed }),
        ...((ref.trim() || null) !== (plan.ref ?? null) && { ref: ref.trim() || null }),
      };
      // Someone else may have moved it meanwhile. Both ends go along, so what is on screen is what gets saved.
      if (patch.date) Object.assign(patch, { end: end || null });
      if (patch.time) Object.assign(patch, { endTime: endTime || null });
      return Object.keys(patch).length ? void finish(room.updateLists([{ op: "edit-plan", plan: plan.id, ...patch }])) : close();
    }
    void finish(room.updateLists([{
      op: "schedule", ...(item ? { item: item.id } : { add: { name: name.trim(), type } }), date,
      ...(end && { end }), ...(time && { time }), ...(time && endTime && { endTime }),
      ...(confirmed && { confirmed }), ...(ref.trim() && { ref: ref.trim() }),
    }]));
  }
</script>

<Modal title={item?.name ?? "Add to the itinerary"} {close}>
  <form class="stack" onsubmit={save} {@attach feedback("PlanEditor", () => ({ type, date, confirmed, scheduled: !!plan }))}>
    {#if !item}
      <label class="label">Name<input class="field" bind:value={name} maxlength="120" required placeholder="Flight home, dinner, a day trip…"/></label>
      <div class="types" role="radiogroup" aria-label="Type">
        {#each itemTypeNames as value (value)}
          <button type="button" role="radio" aria-checked={type===value} onclick={()=>changeType(value)}>
            <ItemIcon type={value} size={17}/>{itemTypes[value].label}
          </button>
        {/each}
      </div>
    {/if}
    <div class="pair">
      <label class="label">{span === "nights" ? "Check in" : span === "range" ? "From" : "Date"}
        <input class="field" type="date" value={date} oninput={e=>changeDate(e.currentTarget.value)} required/></label>
      {#if lasts}
        <label class="label">{span === "nights" ? "Check out" : "Until"}
          <input class="field" type="date" bind:value={end} min={date ? addDays(date, span === "nights" ? 1 : 0) : undefined}/></label>
      {/if}
    </div>
    <div class="pair">
      <label class="label">{span === "nights" ? "Check-in time" : "Starts"}<input class="field" type="time" bind:value={time}/></label>
      <label class="label">{span === "nights" ? "Check-out time" : "Ends"}<input class="field" type="time" bind:value={endTime} disabled={!time}/></label>
    </div>
    <div class="pair">
      <div class="label">Status
        <SegmentedPicker label="Status" feedbackName="PlanStatus" value={confirmed ? "yes" : ""}
          options={[{ value: "", label: "Tentative", title: "Moves freely" }, { value: "yes", label: "Confirmed", title: "Booked or final" }]}
          onChoose={value=>confirmed=!!value}/>
      </div>
      {#if confirmed || ref}
        <label class="label">Booking number<input class="field" bind:value={ref} maxlength="120" placeholder="Optional" autocomplete="off"/></label>
      {/if}
    </div>
    <div class="actions">
      <button class="btn primary" disabled={busy || !date || (!item && !name.trim())}>{plan ? "Save" : "Add to itinerary"}</button>
      {#if plan}
        <button type="button" class="btn" disabled={busy}
          onclick={()=>finish(room.updateLists([{ op: "remove-plan", plan: plan.id }]))}>Take off itinerary</button>
      {/if}
      {#if item && !found?.list}
        <button type="button" class="link danger" disabled={busy}
          onclick={()=>{ if (!deleting) return void (deleting = true); void finish(room.updateLists([{ op: "remove-item", item: item.id }])); }}>
          {deleting ? "Delete for everyone?" : "Delete"}</button>
      {:else if item && found?.list}
        <button type="button" class="link" onclick={()=>{ close(); void goto(room.listsPath(item.id)); }}>Show in {found.list.name}</button>
      {/if}
    </div>
    {#if history.length}
      <ul class="history" aria-label="Recent changes">
        {#each history as entry (entry.n)}<li>{room.member(entry.by).name} {logText(entry)}</li>{/each}
      </ul>
    {/if}
  </form>
</Modal>

<style>
  .types { display:grid; grid-template-columns:repeat(auto-fit,minmax(56px,1fr)); gap:6px; }
  .types button { display:flex; flex-direction:column; align-items:center; gap:5px; padding:9px 4px; border-radius:9px; color:var(--muted); background:var(--soft); font-size:12px; font-weight:560; }
  .types button:hover { color:var(--ink); }
  .types [aria-checked="true"] { color:var(--accent); background:var(--accent-soft); }
  .pair { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; align-items:end; }
  .actions { display:flex; flex-wrap:wrap; align-items:center; gap:10px 12px; margin-top:4px; }
  .actions .link { font-size:13px; margin-left:auto; }
  .danger { color:var(--danger); }
  .history { padding-top:14px; border-top:1px solid var(--line); color:var(--muted); font-size:12px; line-height:1.6; }
  @media(prefers-reduced-motion:no-preference) {
    .types button:active { scale:.95; transition-duration:65ms; }
  }
</style>
