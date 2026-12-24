<script lang="ts">
  import { untrack } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { allDetails, defaultCurrencies, defaultItemType, itemType, itemTypeNames, itemTypes, weekdays, type DetailValue, type ItemDetails, type ItemType, type ListItem } from "@repo/shared";
  import ItemHistory from "./ItemHistory.svelte";
  import Modal from "./Modal.svelte";
  import type { ListOp, Room } from "./room.svelte.ts";

  let { room, item, close }: { room: Room; item: ListItem; close: () => void } = $props();
  const lists = $derived(room.trip?.lists ?? []);
  // The fields start from what is saved and then belong to the person typing.
  const start = untrack(() => ({
    list: room.trip?.lists.find(list => list.items.some(entry => entry.id === item.id))?.id ?? "",
    name: item.name, href: item.href ?? "", place: item.place ?? "", compactDescription: item.compactDescription ?? "", summary: item.summary ?? "", note: item.note ?? "",
    price: item.price?.toString() ?? "", pricePerPerson: item.pricePerPerson?.toString() ?? "",
    currency: item.currency ?? (room.currency || defaultCurrencies[0]),
  }));
  let draft = $state({ ...start });
  const startType = untrack(() => item.type ?? defaultItemType), startDetails = untrack(() => allDetails(item));
  let type = $state<ItemType>(startType);
  let details = $state<ItemDetails>({ ...startDetails });
  const specs = $derived(Object.entries(itemType(type).details));
  const people = $derived(room.members.filter(member => member.kind === "human"));
  const dayLetters = ["M", "T", "W", "T", "F", "S", "S"];
  function set(key: string, value: DetailValue) {
    if (value === "" || (Array.isArray(value) && !value.length)) delete details[key];
    else details[key] = value;
  }
  const toggle = (key: string, day: string) => {
    const open = (details[key] as string[] | undefined) ?? [];
    set(key, weekdays.filter(other => (other === day) !== open.includes(other)));
  };
  let busy = $state(false);
  let mergeTarget = $state("");
  const editFields = ["name", "href", "place", "compactDescription", "summary", "note", "price", "pricePerPerson", "currency"] as const;
  const mergeChoices = $derived(
    lists.flatMap(list => list.items.filter(entry => entry.id !== item.id).map(entry => ({
      id: entry.id,
      label: list.id === start.list ? entry.name : `${list.name} · ${entry.name}`,
      sameList: list.id === start.list,
    }))).sort((a, b) => Number(b.sameList) - Number(a.sameList)),
  );

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const changed = editFields.filter(field => String(draft[field] ?? "").trim() !== start[field]);
    const patch: Record<string, unknown> = Object.fromEntries(changed.map(field => {
      const value = String(draft[field] ?? "").trim();
      return [field, !value ? null : field === "price" || field === "pricePerPerson" ? Number(value) : value];
    }));
    // A price has to say what it is in, and a new place leaves the old pin behind.
    if (patch.price || patch.pricePerPerson) patch.currency = draft.currency;
    if (type !== startType) patch.type = type;
    const facts = Object.fromEntries(specs.flatMap(([key]) =>
      JSON.stringify(details[key]) === JSON.stringify(startDetails[key]) ? [] : [[key, details[key] ?? null]]));
    if (Object.keys(facts).length) patch.details = facts;
    if ("place" in patch) Object.assign(patch, { mapsUrl: null, lat: null, lng: null });
    const ops: ListOp[] = [];
    if (Object.keys(patch).length) ops.push({ op: "edit-item", item: item.id, ...patch });
    if (draft.list && draft.list !== start.list) ops.push({ op: "move-item", item: item.id, list: draft.list });
    if (!ops.length) return close();
    busy = true;
    if (await room.updateLists(ops)) close();
    busy = false;
  }

  async function merge() {
    if (busy || !mergeTarget) return;
    busy = true;
    if (await room.updateLists([{ op: "merge-items", from: item.id, into: mergeTarget }])) close();
    busy = false;
  }
</script>

<Modal title={item.name} {close}>
  <form class="stack" onsubmit={save} {@attach feedback(undefined, () => ({ item: item.name, busy }))}>
    <label class="label">Name<input class="field" bind:value={draft.name} maxlength="120" required/></label>
    {#if lists.length > 1 || (!start.list && lists.length > 0)}
      <label class="label">List
        <select class="field" bind:value={draft.list}>
          {#if !start.list}<option value="">Itinerary only</option>{/if}
          {#each lists as list (list.id)}<option value={list.id}>{list.name}</option>{/each}
        </select>
      </label>
    {/if}
    <label class="label">Link<input class="field" type="url" bind:value={draft.href} maxlength="2048" placeholder="https://"/></label>
    <div class="prices">
      <label class="label">Total price<input class="field" type="number" min="0" step="any" bind:value={draft.price}/></label>
      <label class="label">Per person<input class="field" type="number" min="0" step="any" bind:value={draft.pricePerPerson}/></label>
      <label class="label">Currency<input class="field" bind:value={draft.currency} required pattern={"[A-Za-z]{3}"} maxlength="3" title="A three-letter code, like EUR" list="currencies"/></label>
      <datalist id="currencies">{#each defaultCurrencies as code (code)}<option value={code}></option>{/each}</datalist>
    </div>
    <label class="label">Place<input class="field" bind:value={draft.place} maxlength="120" placeholder="Neighborhood or address"/></label>
    <label class="label">Type
      <select class="field" bind:value={type}>{#each itemTypeNames as value (value)}<option {value}>{itemTypes[value].label}</option>{/each}</select>
    </label>
    {#if specs.length}
      <div class="details">
        {#each specs as [key, { label, kind }] (key)}
          {#if kind === "days"}
            <div class="label wide" role="group" aria-label={label}>{label}
              <div class="days">{#each weekdays as day, i (day)}<button type="button" aria-label={day} aria-pressed={!!(details[key] as string[] | undefined)?.includes(day)} onclick={() => toggle(key, day)}>{dayLetters[i]}</button>{/each}</div>
            </div>
          {:else if kind === "member"}
            <label class="label">{label}
              <select class="field" value={details[key] ?? ""} onchange={event => set(key, event.currentTarget.value)}>
                <option value="">Nobody yet</option>{#each people as person (person.id)}<option value={person.id}>{person.name}</option>{/each}
              </select>
            </label>
          {:else if kind === "number" || kind === "minutes"}
            <label class="label">{label}{kind === "minutes" ? ", in minutes" : ""}<input class="field" type="number" min={kind === "minutes" ? 1 : 0} step={kind === "minutes" ? 1 : "any"} value={details[key] ?? ""} oninput={event => set(key, event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber)}/></label>
          {:else}
            <label class="label">{label}<input class="field" type={kind} maxlength={kind === "text" ? 120 : undefined} value={details[key] ?? ""} oninput={event => set(key, event.currentTarget.value.trim())}/></label>
          {/if}
        {/each}
      </div>
    {/if}
    <label class="label">Compact description<input class="field" bind:value={draft.compactDescription} maxlength="120" placeholder="One short sentence for cards"/></label>
    <label class="label">Description<textarea class="field" rows="4" bind:value={draft.summary} maxlength="400"></textarea></label>
    <label class="label">Note<textarea class="field" rows="3" bind:value={draft.note} maxlength="500"></textarea></label>
    <button class="btn primary" disabled={busy || !draft.name.trim()}>Save</button>
    {#if mergeChoices.length}
      <details class="merge">
        <summary>Merge duplicate into another item…</summary>
        <div class="merge-row">
          <select class="field" aria-label="Merge into item" bind:value={mergeTarget}>
            <option value="">Choose surviving item…</option>
            {#each mergeChoices as choice (choice.id)}<option value={choice.id}>{choice.label}</option>{/each}
          </select>
          <button type="button" class="btn" disabled={busy || !mergeTarget} onclick={merge}>Merge</button>
        </div>
      </details>
    {/if}
    <ItemHistory {room} {item}/>
  </form>
</Modal>

<style>
  .prices { display:grid; grid-template-columns:1fr 1fr 84px; gap:12px; align-items:end; }
  .details { display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:12px; align-items:end; }
  .wide { grid-column:1 / -1; }
  .days { display:grid; grid-template-columns:repeat(7,1fr); margin-top:6px; border:1px solid var(--line); }
  .days button { padding:8px 0; text-align:center; color:var(--muted); font-weight:560; transition:background-color 115ms, color 115ms; }
  .days button + button { border-left:1px solid var(--line); }
  .days [aria-pressed="true"] { background:var(--accent-soft); color:var(--accent-strong); }
  .merge { padding-top:8px; border-top:1px solid var(--line); }
  .merge summary { cursor:pointer; font-size:12.5px; color:var(--muted); user-select:none; }
  .merge summary:hover { color:var(--ink); }
  .merge-row { display:flex; gap:8px; margin-top:8px; }
  .merge-row .field { flex:1; min-width:0; }
</style>
