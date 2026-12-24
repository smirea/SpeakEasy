<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ChevronRight } from "@whimsical-icons/lucide-svelte";
  import { formatPrice, tripCosts } from "@repo/shared";
  import Avatar from "./Avatar.svelte";
  import type { Room } from "./room.svelte.ts";

  // What the trip comes to, and who still owes whom. Who paid is set on the item itself.
  let { room }: { room: Room } = $props();
  const people = $derived(room.members.filter(member => member.kind === "human").map(member => member.id));
  const costs = $derived(room.trip && tripCosts(room.trip, people, room));
  const open = $derived(room.folds.isOpen("itinerary:costs", true));
  const money = (amount: number, exact?: boolean) => formatPrice(Math.round(amount * 100) / 100, costs?.currency, exact);
</script>

{#if costs}
  <section {@attach feedback(undefined, () => ({ total: costs.total, paid: costs.paid, currency: costs.currency, owed: costs.owed.length }))}>
    <h2><button class="fold" aria-expanded={open} onclick={() => room.folds.set("itinerary:costs", !open, true)}>
      <span class="turn" class:unfolded={open}><ChevronRight size={16}/></span>Costs<span class="sum">{money(costs.total)}</span>{#if people.length > 1}<span class="each">{money(costs.total / people.length)} each</span>{/if}
    </button></h2>
    {#if open}
      <div class="all">
        {#each costs.owed as { from, to, amount } (from + to)}
          <p class="owes"><Avatar {room} member={room.member(from)} size={22}/><span><b>{room.member(from).name}</b> owes <b>{room.member(to).name}</b></span><b class="amount">{money(amount, true)}</b></p>
        {/each}
        {#each costs.lines as { item, amount, paid } (item.id)}
          <button class="line" onclick={() => room.open(item)}><span>{item.name}</span><small>{paid ? `${room.member(paid.by).name} paid${paid.for ? ` for ${paid.for.length}` : ""}` : "Not paid yet"}</small><span class="amount">{money(amount)}</span></button>
        {/each}
        {#if costs.left}<p class="note">{costs.left} more without a currency or an exchange rate</p>{/if}
      </div>
    {/if}
  </section>
{/if}

<style>
  section { border-top:1px solid var(--line); }
  .fold { display:flex; align-items:center; gap:6px; width:100%; padding:11px var(--pad) 9px calc(var(--pad) - 4px); font-size:16px; font-weight:640; letter-spacing:-.016em; text-align:start; }
  .fold:hover { color:var(--accent); }
  .turn { display:inline-flex; transition:transform 150ms var(--ease-out-fast); }
  .turn.unfolded { transform:rotate(90deg); }
  .sum { margin-inline-start:auto; font-variant-numeric:tabular-nums; }
  .each { color:var(--muted); font-size:13px; font-weight:520; font-variant-numeric:tabular-nums; letter-spacing:0; }
  .all { padding:0 var(--pad) 12px; font-size:13.5px; line-height:1.4; animation:reveal 150ms var(--ease-out-fast); }
  .owes { display:flex; align-items:center; gap:10px; padding:3px 0; }
  .owes + .line { margin-top:6px; }
  .owes b { font-weight:620; }
  .amount { margin-inline-start:auto; font-variant-numeric:tabular-nums; white-space:nowrap; }
  .owes .amount { color:var(--accent); }
  .line { display:flex; align-items:baseline; gap:4px 10px; width:100%; padding:3px 0; color:var(--dim); text-align:start; }
  .line:hover { color:var(--ink); }
  .line span:first-child { min-width:0; overflow-wrap:anywhere; }
  .line small, .note { color:var(--muted); font-size:12.5px; }
  .line small { flex:none; }
  .note { padding-top:6px; }
</style>
