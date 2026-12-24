<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { defaultItemType, findItem, itemTypeNames, itemTypes, type ItemType } from "@repo/shared";
  import ItemIcon from "./ItemIcon.svelte";
  import Modal from "./Modal.svelte";
  import PlanForm from "./PlanForm.svelte";
  import type { Planning, Room } from "./room.svelte.ts";

  // Puts something on the itinerary: an item that waits for a date, or something new.
  let { room, planning, close }: { room: Room; planning: Planning; close: () => void } = $props();
  const item = $derived(findItem(room.trip, planning.item ?? "")?.item);
  let name = $state(""), picked = $state<ItemType>(defaultItemType);
  const type = $derived(item?.type ?? picked);
</script>

<Modal title={item?.name ?? "Add to the itinerary"} {close}>
  <div class="stack">
    {#if !item}
      <input class="field" bind:value={name} maxlength="120" required aria-label="Name" placeholder="Flight home, dinner, a day trip…"/>
      <div class="types" role="radiogroup" aria-label="Type" {@attach feedback("PlanType", () => ({ type }))}>
        {#each itemTypeNames as value (value)}
          <button type="button" role="radio" aria-checked={type === value} onclick={() => (picked = value)}><ItemIcon type={value} size={17}/>{itemTypes[value].label}</button>
        {/each}
      </div>
    {/if}
    <PlanForm {room} {type} {item} name={name.trim()} date={planning.date} time={planning.time} done={close}/>
  </div>
</Modal>

<style>
  .stack { gap:12px; }
  .types { display:grid; grid-template-columns:repeat(auto-fit,minmax(56px,1fr)); }
  .types button { display:flex; flex-direction:column; align-items:center; gap:5px; padding:8px 4px; color:var(--muted); font-size:12px; font-weight:560; }
  .types button:hover { color:var(--ink); }
  .types [aria-checked="true"] { color:var(--accent); }
  .types button:active { scale:.95; transition-duration:65ms; }
</style>
