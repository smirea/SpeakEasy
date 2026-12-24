<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatPlan, itemLead, itemMark, priceChange, type ViewRow } from "@repo/shared";
  import UnitText from "../UnitText.svelte";
  import VoteScale from "../VoteScale.svelte";
  import { memberName, type BlockHost } from "./host.ts";

  // What a card or row says beside its picture: the facts people compare first, why it is here, and everyone's vote.
  let { room, row, over, vote = true, clamp = false, away }: {
    room: BlockHost;
    row: ViewRow;
    /** What its picture already says. */
    over?: "all" | "rating";
    vote?: boolean;
    /** Cards in a strip share a height, so a long reason ends early. */
    clamp?: boolean;
    /** How far it is from the person looking. */
    away?: string;
  } = $props();
  const item = $derived(row.item);
  const lead = $derived(item && itemLead(item, room, memberName(room)));
  const price = $derived(over === "all" ? undefined : lead?.price);
  const rating = $derived(over ? undefined : lead?.rating);
  // Where a picture is missing, one fact stands large in its place.
  const mark = $derived(over && item && !item.photo ? itemMark(item) : undefined);
  const facts = $derived(lead?.facts.filter(fact => fact !== mark?.big) ?? []);
  const moved = $derived(item && priceChange(item, room.currency, room.rates));
  const plan = $derived(item?.plans?.[0]);
</script>

<div class="text" {@attach feedback(undefined, () => ({ name: row.name, votes: item?.votes, warnings: row.warnings }))}>
  <div class="inner">
    <div class="says">
      {#if over !== "all"}
        {#if item}<button class="name" onclick={() => room.open(item)}>{row.name}</button>
        {:else if row.href}<a class="name" href={row.href} target={/^https?:/.test(row.href) ? "_blank" : undefined} rel="noopener noreferrer">{row.name}</a>
        {:else}<span class="name" class:gone={row.gone}>{row.name}</span>{/if}
      {/if}
      {#if lead && (rating || price || moved || facts.length || away)}
        <div class="facts">
          {#if price}<span class="price">{price}</span>{/if}
          {#if moved}<span class="moved" class:up={moved.up}>{moved.text}</span>{/if}
          {#if rating}<span><i>★</i> {rating}{#if lead.reviews}{" "}<small>({lead.reviews})</small>{/if}</span>{/if}
          {#each facts as fact, i (i)}<span>{fact}</span>{/each}
          {#if away}<span>{away} away</span>{/if}
        </div>
      {/if}
      {#if plan}<div class="plan" class:confirmed={plan.confirmed}>{formatPlan(plan)}{plan.confirmed ? ", confirmed" : ""}</div>{/if}
      {#each row.warnings as warning (warning)}<div class="warning">{warning}</div>{/each}
      {#if row.note}<p class="note" class:clamp><UnitText {room} text={row.note}/></p>
      {:else if item?.summary}<p class="note summary" class:clamp>{item.summary}</p>{/if}
    </div>
    {#if item?.type === "task"}
      <label class="done"><input type="checkbox" checked={!!item.done} onchange={() => room.setItemDone(item, !item.done)}/>{item.done ? "Done" : "Mark as done"}</label>
    {:else if item && vote}<div class="vote"><VoteScale {room} {item}/></div>{/if}
  </div>
</div>

<style>
  .text { min-width:0; height:100%; container:text / inline-size; font-size:13px; line-height:1.42; }
  .inner { display:flex; flex-direction:column; justify-content:space-between; gap:8px; min-height:100%; }
  .says { display:flex; flex-direction:column; gap:3px; min-width:0; }
  .name { align-self:flex-start; max-width:100%; color:var(--ink); font-size:15px; font-weight:620; line-height:1.28; letter-spacing:-.014em; text-decoration:none; text-wrap:balance; overflow-wrap:anywhere; }
  button.name:hover, a.name:hover { color:var(--accent); }
  .gone { color:var(--muted); text-decoration:line-through; }
  .facts { display:flex; flex-wrap:wrap; column-gap:.32em; color:var(--muted); }
  /* A fact stays in one piece, and the dot stays behind it. */
  .facts > span { max-width:100%; }
  .facts > span:not(:last-child)::after { content:"\a0·"; }
  .facts i { color:var(--accent); font-style:normal; }
  .facts small { font-size:inherit; opacity:.85; }
  .price { color:var(--ink); font-weight:640; font-variant-numeric:tabular-nums; }
  .moved { color:var(--accent); }
  .moved.up { color:var(--warn); }
  .plan { color:var(--muted); }
  .confirmed { color:var(--accent); }
  .warning { color:var(--warn); }
  .note { color:var(--dim); text-wrap:pretty; overflow-wrap:anywhere; }
  .summary { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden; color:var(--muted); }
  .clamp { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:4; line-clamp:4; overflow:hidden; }
  .vote { container-type:inline-size; }
  .done { display:flex; align-items:center; gap:8px; color:var(--dim); cursor:pointer; }
  /* With room to spare, everyone's votes stand beside the words instead of under them. */
  @container text (min-width:600px) {
    .inner { display:grid; grid-template-columns:minmax(0,1fr) 300px; align-items:center; gap:28px; }
    .done { justify-self:end; }
  }
</style>
