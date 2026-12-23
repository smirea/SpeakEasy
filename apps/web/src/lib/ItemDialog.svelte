<script lang="ts">
  import { untrack } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { defaultCurrencies, type ListItem } from "@repo/shared";
  import ItemHistory from "./ItemHistory.svelte";
  import Modal from "./Modal.svelte";
  import type { Room } from "./room.svelte.ts";

  let { room, item, close }: { room: Room; item: ListItem; close: () => void } = $props();
  // The fields start from what is saved and then belong to the person typing.
  const start = untrack(() => ({
    name: item.name, href: item.href ?? "", place: item.place ?? "", note: item.note ?? "",
    price: item.price?.toString() ?? "", pricePerPerson: item.pricePerPerson?.toString() ?? "",
    currency: item.currency ?? (room.currency || defaultCurrencies[0]),
  }));
  let draft = $state({ ...start });
  let busy = $state(false);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const changed = (Object.keys(start) as (keyof typeof start)[]).filter(field => String(draft[field] ?? "").trim() !== start[field]);
    const patch: Record<string, unknown> = Object.fromEntries(changed.map(field => {
      const value = String(draft[field] ?? "").trim();
      return [field, !value ? null : field === "price" || field === "pricePerPerson" ? Number(value) : value];
    }));
    // A price has to say what it is in, and a new place leaves the old pin behind.
    if (patch.price || patch.pricePerPerson) patch.currency = draft.currency;
    if ("place" in patch) Object.assign(patch, { mapsUrl: null, lat: null, lng: null });
    if (!changed.length) return close();
    busy = true;
    if (await room.updateLists([{ op: "edit-item", item: item.id, ...patch }])) close();
    busy = false;
  }
</script>

<Modal title={item.name} {close}>
  <form class="stack" onsubmit={save} {@attach feedback(undefined, () => ({ item: item.name, busy }))}>
    <label class="label">Name<input class="field" bind:value={draft.name} maxlength="120" required/></label>
    <label class="label">Link<input class="field" type="url" bind:value={draft.href} maxlength="4096" placeholder="https://"/></label>
    <div class="prices">
      <label class="label">Total price<input class="field" type="number" min="0" step="any" bind:value={draft.price}/></label>
      <label class="label">Per person<input class="field" type="number" min="0" step="any" bind:value={draft.pricePerPerson}/></label>
      <label class="label">Currency<input class="field" bind:value={draft.currency} required pattern={"[A-Za-z]{3}"} maxlength="3" title="A three-letter code, like EUR" list="currencies"/></label>
      <datalist id="currencies">{#each defaultCurrencies as code (code)}<option value={code}></option>{/each}</datalist>
    </div>
    <label class="label">Place<input class="field" bind:value={draft.place} maxlength="120" placeholder="Neighborhood or address"/></label>
    <label class="label">Note<textarea class="field" rows="3" bind:value={draft.note} maxlength="2000"></textarea></label>
    <button class="btn primary" disabled={busy || !draft.name.trim()}>Save</button>
    <ItemHistory {room} {item}/>
  </form>
</Modal>

<style>
  .prices { display:grid; grid-template-columns:1fr 1fr 84px; gap:12px; align-items:end; }
</style>
