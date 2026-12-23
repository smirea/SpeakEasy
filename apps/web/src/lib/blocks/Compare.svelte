<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { compareItems, type PartOf, type ViewGroup } from "@repo/shared";
  import UnitText from "../UnitText.svelte";
  import VoteScale from "../VoteScale.svelte";
  import Cover from "./Cover.svelte";
  import { memberName, type BlockHost } from "./host.ts";

  // The same facts side by side. A phone writes each label above its row, so the places get the whole width.
  let { room, part, groups }: { room: BlockHost; part: PartOf<"items">; groups: ViewGroup[] } = $props();
  const rows = $derived(groups.flatMap(group => group.rows));
  // Votes have their own row, and the picture says the rating.
  const facts = $derived(compareItems(rows.map(row => row.item), part.show, room, memberName(room)).filter(fact => fact.key !== "votes" && (part.show || fact.key !== "rating")));
  const notes = $derived(rows.some(row => row.note));
  const votes = $derived(rows.some(row => row.item));
</script>

<div class="compare" class:two={rows.length < 3} class:plain={!rows.some(row => row.item?.photo)} style:--count={rows.length}
  {@attach feedback(undefined, () => ({ items: rows.map(row => row.name), facts: facts.map(fact => fact.label) }))}>
  <span class="corner"></span>
  {#each rows as row (row.id)}<div class="picture" data-item={row.item?.id}><Cover {room} {row} show="name"/></div>{/each}
  {#each facts as fact (fact.key)}
    <span class="label">{fact.label}</span>
    {#each fact.cells as cell, i (i)}<div class="cell" class:best={cell.best} class:none={!cell.text}>{cell.text || "–"}</div>{/each}
  {/each}
  {#if notes}<span class="label">Why</span>{#each rows as row (row.id)}<div class="cell note">{#if row.note}<UnitText {room} text={row.note}/>{/if}</div>{/each}{/if}
  {#if votes}
    <span class="label">Votes</span>
    {#each rows as row (row.id)}<div class="cell vote">{#if row.item}<div><VoteScale {room} item={row.item}/></div>{/if}</div>{/each}
    <span class="label empty"></span>
    {#each rows as { id, item } (id)}
      {#if item}<button class="cell pick" class:picked={item.state === "pick"} aria-pressed={item.state === "pick"} onclick={() => room.setItemState(item, item.state === "pick" ? "idea" : "pick")}>{item.state === "pick" ? "✓ Picked" : "Pick this one"}</button>
      {:else}<div class="cell"></div>{/if}
    {/each}
  {/if}
</div>

<style>
  .compare {
    display:grid; grid-template-columns:auto repeat(var(--count),minmax(224px,1fr)); padding-inline-end:var(--spare,0px); overflow-x:auto; overscroll-behavior-x:contain; scrollbar-width:none;
    border-block:1px solid var(--line); font-size:13.5px; line-height:1.4;
  }
  .picture { height:clamp(168px,19cqi,250px); border-inline-start:2px solid var(--surface); }
  .plain .picture { height:112px; }
  .label, .corner { position:sticky; left:0; z-index:2; padding:9px 18px 9px var(--gutter-start,0px); background:var(--surface); color:var(--muted); font-size:12.5px; white-space:nowrap; }
  .label { border-top:1px solid var(--line); }
  .cell { min-width:0; padding:8px 14px; border-top:1px solid var(--line); border-inline-start:1px solid var(--line); font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
  .best { color:var(--accent); font-weight:640; }
  .none { color:var(--muted); }
  .note { color:var(--dim); }
  .vote > div { container-type:inline-size; }
  .pick { padding-block:12px; color:var(--accent); font-weight:600; }
  .pick:hover { background:var(--soft); }
  .picked { background:var(--accent-soft); }
  @container block (max-width:640px) {
    .compare { grid-template-columns:repeat(var(--count),minmax(212px,58cqi)); }
    .two { grid-template-columns:repeat(var(--count),minmax(0,1fr)); }
    .corner, .label.empty { display:none; }
    .label { grid-column:1 / -1; justify-self:start; padding:8px 14px 0; border:0; font-size:11.5px; }
    .cell { padding-top:1px; border-inline:0; border-top:0; border-bottom:1px solid var(--line); }
    .pick { padding-block:12px; border-bottom:0; }
    .picture { height:172px; }
    .picture:nth-child(2) { border:0; }
  }
</style>
