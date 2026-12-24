<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatPlan, itemLead, itemMark, priceChange, type ViewRow } from "@repo/shared";
  import UnitText from "../UnitText.svelte";
  import VoteScale from "../VoteScale.svelte";
  import Facts from "./Facts.svelte";
  import { memberName, type BlockHost } from "./host.ts";

  // What a row says beside its picture: the facts people compare first and why it is here. Everyone's votes stand at its end
  // where there is room to spare. A narrow row leaves them to the line on its picture and to the place itself.
  let { room, row, pictured = false }: {
    room: BlockHost;
    row: ViewRow;
    /** Its picture already says the rating. */
    pictured?: boolean;
  } = $props();
  const item = $derived(row.item);
  const lead = $derived(item && itemLead(item, room, memberName(room)));
  const rating = $derived(pictured ? undefined : lead?.rating);
  // Where a picture is missing, one fact stands large in its place.
  const mark = $derived(pictured && item && !item.photo ? itemMark(item) : undefined);
  const facts = $derived(lead?.facts.filter(fact => fact.text !== mark?.big) ?? []);
  const moved = $derived(item && priceChange(item, room.currency, room.rates));
  const plan = $derived(item?.plans?.[0]);
</script>

<div class="text" {@attach feedback(undefined, () => ({ name: row.name, votes: item?.votes, warnings: row.warnings }))}>
  <div class="inner">
    <div class="says">
      {#if item}<button class="name" onclick={() => room.open(item)}>{row.name}</button>
      {:else if row.href}<a class="name" href={row.href} target={/^https?:/.test(row.href) ? "_blank" : undefined} rel="noopener noreferrer">{row.name}</a>
      {:else}<span class="name" class:gone={row.gone}>{row.name}</span>{/if}
      {#if lead && (rating || lead.price || moved || facts.length)}
        <div class="facts">
          {#if lead.price}<span class="price">{lead.price}</span>{/if}
          {#if moved}<span class="moved" class:up={moved.up}>{moved.text}</span>{/if}
          {#if rating}<span><i>★</i> {rating}{#if lead.reviews}{" "}<small>({lead.reviews})</small>{/if}</span>{/if}
          <Facts {facts}/>
        </div>
      {/if}
      {#if plan}<div class="plan" class:confirmed={plan.confirmed}>{formatPlan(plan)}{plan.confirmed ? ", confirmed" : ""}</div>{/if}
      {#each row.warnings as warning (warning)}<div class="warning">{warning}</div>{/each}
      {#if row.note}<p class="note"><UnitText {room} text={row.note}/></p>
      {:else if item?.summary}<p class="note summary">{item.summary}</p>{/if}
    </div>
    {#if item?.type === "task"}
      <label class="done"><input type="checkbox" checked={!!item.done} onchange={() => room.setItemDone(item, !item.done)}/>{item.done ? "Done" : "Mark as done"}</label>
    {:else if item}<div class="vote"><VoteScale {room} {item}/></div>{/if}
  </div>
</div>

<style>
  .text { min-width:0; height:100%; container:text / inline-size; font-size:13px; line-height:1.42; }
  .inner { display:flex; flex-direction:column; justify-content:center; gap:8px; min-height:100%; }
  .says { display:flex; flex-direction:column; gap:3px; min-width:0; }
  .name { align-self:flex-start; max-width:100%; color:var(--ink); font-size:15px; font-weight:620; line-height:1.28; letter-spacing:-.014em; text-decoration:none; text-wrap:balance; overflow-wrap:anywhere; }
  button.name:hover, a.name:hover { color:var(--accent); }
  .gone { color:var(--muted); text-decoration:line-through; }
  .facts { display:flex; flex-wrap:wrap; column-gap:.32em; color:var(--muted); }
  /* A fact stays in one piece, and the dot stays behind it. */
  .facts > :global(span) { max-width:100%; }
  .facts > :global(span:not(:last-child))::after { content:"\a0·"; }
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
  .vote { display:none; container-type:inline-size; }
  .done { display:flex; align-items:center; gap:8px; color:var(--dim); cursor:pointer; }
  @container text (min-width:640px) {
    .inner { display:grid; grid-template-columns:minmax(0,1fr) 280px; align-items:center; gap:28px; }
    .vote { display:block; }
    .done { justify-self:end; }
  }
</style>
