<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatPlan, itemLead, type ViewRow } from "@repo/shared";
  import UnitText from "../UnitText.svelte";
  import VoteScale from "../VoteScale.svelte";
  import { memberName, type BlockHost } from "./host.ts";

  // What a card or row says about a place: its name, the facts people compare first, why it is here, and everyone's vote.
  let { room, row, vote = true, clamp = false, scheduled = true, away }: {
    room: BlockHost;
    row: ViewRow;
    vote?: boolean;
    /** Cards in a strip share a height, so a long reason ends early. */
    clamp?: boolean;
    /** Says when it is planned. A day already does. */
    scheduled?: boolean;
    /** How far it is from the person looking. */
    away?: string;
  } = $props();
  const item = $derived(row.item);
  const lead = $derived(item && itemLead(item, room, memberName(room)));
  const plan = $derived(scheduled ? item?.plans?.[0] : undefined);
</script>

<div class="text" {@attach feedback(undefined, () => ({ name: row.name, votes: item?.votes, warnings: row.warnings }))}>
  {#if item}<button class="name" onclick={() => room.open(item)}>{row.name}</button>
  {:else if row.href}<a class="name" href={row.href} target={/^https?:/.test(row.href) ? "_blank" : undefined} rel="noopener noreferrer">{row.name}</a>
  {:else}<span class="name" class:gone={row.gone}>{row.name}</span>{/if}
  {#if lead && (lead.rating || lead.price || lead.facts.length || away)}
    <div class="facts">
      {#if lead.price}<span class="price">{lead.price}</span>{/if}
      {#if lead.rating}<span><i>★</i> {lead.rating}{#if lead.reviews}{" "}<small>({lead.reviews})</small>{/if}</span>{/if}
      {#each lead.facts as fact, i (i)}<span>{fact}</span>{/each}
      {#if away}<span>{away} away</span>{/if}
    </div>
  {/if}
  {#if plan}<div class="plan" class:confirmed={plan.confirmed}>{formatPlan(plan)}{plan.confirmed ? ", confirmed" : ""}</div>{/if}
  {#each row.warnings as warning (warning)}<div class="warning">{warning}</div>{/each}
  {#if row.note}<p class="note" class:clamp><UnitText {room} text={row.note}/></p>{/if}
  {#if item?.type === "task"}
    <label class="done"><input type="checkbox" checked={!!item.done} onchange={() => room.setItemDone(item, !item.done)}/>{item.done ? "Done" : "Mark as done"}</label>
  {:else if item && vote}<div class="vote"><VoteScale {room} {item}/></div>{/if}
</div>

<style>
  .text { display:flex; flex-direction:column; min-width:0; min-height:100%; gap:3px; font-size:12.5px; line-height:1.4; }
  .name { align-self:flex-start; max-width:100%; color:var(--ink); font-size:14.5px; font-weight:600; line-height:1.3; letter-spacing:-.012em; text-decoration:none; text-wrap:balance; overflow-wrap:anywhere; }
  button.name:hover, a.name:hover { color:var(--accent); }
  .gone { color:var(--muted); text-decoration:line-through; }
  .facts { color:var(--muted); }
  .facts span:not(:last-child)::after { content:"\a0· "; }
  .facts i { color:var(--accent); font-style:normal; }
  .facts small { font-size:inherit; opacity:.85; }
  .price { color:var(--ink); font-weight:600; font-variant-numeric:tabular-nums; }
  .plan { color:var(--muted); }
  .confirmed { color:var(--accent); }
  .warning { color:var(--warn); }
  .note { color:var(--dim); text-wrap:pretty; overflow-wrap:anywhere; }
  .clamp { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:4; line-clamp:4; overflow:hidden; }
  .vote { container-type:inline-size; margin-top:auto; padding-top:6px; }
  .done { display:flex; align-items:center; gap:7px; margin-top:auto; padding-top:8px; color:var(--dim); cursor:pointer; }
</style>
