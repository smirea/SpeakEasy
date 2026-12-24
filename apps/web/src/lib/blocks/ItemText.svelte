<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatClockText, formatPlan, itemLead, itemMark, priceChange, type ViewRow } from "@repo/shared";
  import UnitText from "../UnitText.svelte";
  import VoteScale from "../VoteScale.svelte";
  import Actions from "./Actions.svelte";
  import Facts from "./Facts.svelte";
  import { memberName, type BlockHost } from "./host.ts";

  // What a row says beside its picture: the facts people compare first and why it is here. Everyone's votes stand under
  // them, or at the end of a wide row. A narrow row leaves them to the line on its picture and to the place itself.
  let { room, row, pictured = false, whole = false }: {
    room: BlockHost;
    row: ViewRow;
    /** Its picture already says the rating. */
    pictured?: boolean;
    /** It has the room to say everything. */
    whole?: boolean;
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

<div class="text" class:whole {@attach feedback(undefined, () => ({ name: row.name, votes: item?.votes, warnings: row.warnings }))}>
  <div class="inner">
    <div class="says">
      {#if item}<div class="head"><button class="name" onclick={() => room.open(item)}>{row.name}</button>{#if item.type !== "task"}<Actions {room} {item}/>{/if}</div>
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
      {#if plan}<div class="plan" class:confirmed={plan.confirmed}>{formatPlan(plan, room.timeFormat)}{plan.confirmed ? ", confirmed" : ""}</div>{/if}
      {#each row.warnings as warning (warning)}<div class="warning">{formatClockText(warning, room.timeFormat)}</div>{/each}
      {#if row.note}<p class="note"><UnitText {room} text={row.note}/></p>
{/if}
      {#if item?.summary && (whole || !row.note)}<p class="note summary">{item.summary}</p>{/if}
      {#if whole && item?.quotes?.[0]}{@const quote = item.quotes[0]}<p class="note quote">“{quote.text}”{#if quote.by}{" "}<small>{quote.by}</small>{/if}</p>{/if}
    </div>
    {#if item?.type === "task"}
      <label class="done"><input type="checkbox" checked={!!item.done} onchange={() => room.setItemDone(item, !item.done)}/>{item.done ? "Done" : "Mark as done"}</label>
    {:else if item}<div class="vote"><VoteScale {room} {item}/></div>{/if}
  </div>
</div>

<style>
  .text { min-width:0; height:100%; container:text / inline-size; font-size:13px; line-height:1.42; }
  .inner { display:flex; flex-direction:column; justify-content:space-between; gap:7px; min-height:100%; }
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
  .head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; }
  .head > :global(.actions) { flex:none; margin-block:-6px; color:var(--muted); }
  .vote { display:none; max-width:290px; margin-inline-start:-2px; container-type:inline-size; }
  /* Five words on every row would repeat themselves all the way down. */
  .vote :global(.stop:not(.no, .must, .mine, :hover, :focus-visible) .level) { opacity:0; }
  .done { display:flex; align-items:center; gap:8px; color:var(--dim); cursor:pointer; }
  .quote { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; line-clamp:3; overflow:hidden; color:var(--muted); font-style:italic; }
  .quote small { font-size:12px; font-style:normal; opacity:.85; }
  .whole { font-size:14px; }
  .whole .name { font-size:21px; letter-spacing:-.026em; }
  .whole .says { gap:6px; }
  .whole .summary { -webkit-line-clamp:4; line-clamp:4; }
  .whole .inner { gap:12px; }
  @container text (min-width:270px) { .vote { display:block; } }
  @container text (max-width:300px) { .head > :global(.actions) { display:none; } }
  @container text (min-width:700px) {
    .inner { display:grid; grid-template-columns:minmax(0,1fr) 290px; align-items:center; gap:28px; }
    .done { justify-self:end; }
  }
</style>
