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
  const facts = $derived(compareItems(rows.map(row => row.item), part.show, room, memberName(room)).filter(fact => fact.key !== "votes" && fact.key !== "rating"));
  const notes = $derived(rows.some(row => row.note));
  const votes = $derived(rows.some(row => row.item));
</script>

<div class="compare" class:two={rows.length < 3} class:plain={!rows.some(row => row.item?.photo)} style:--count={rows.length}
  {@attach feedback(undefined, () => ({ items: rows.map(row => row.name), facts: facts.map(fact => fact.label) }))}>
  <span class="corner"></span>
  {#each rows as row (row.id)}<div class="picture" data-item={row.item?.id}><Cover {room} {row} show="name"/></div>{/each}
  {#each facts as fact, f (fact.key)}
    <span class="label" class:band={f % 2}><span>{fact.label}</span></span>
    {#each fact.cells as cell, i (i)}<div class="cell" class:band={f % 2} class:best={cell.best} class:none={!cell.text}>{cell.text || "–"}</div>{/each}
  {/each}
  {#if notes}<span class="label"><span>Why</span></span>{#each rows as row (row.id)}<div class="cell note">{#if row.note}<UnitText {room} text={row.note}/>{/if}</div>{/each}{/if}
  {#if votes}
    <span class="label"><span>Votes</span></span>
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
    display:grid; grid-template-columns:auto repeat(var(--count),minmax(224px,1fr)); padding-inline-end:var(--gutter-end,0px); overflow-x:auto; overscroll-behavior-x:contain; scrollbar-width:none;
    font-size:13.5px; line-height:1.4;
  }
  .picture { height:clamp(168px,19cqi,250px); border-inline-end:2px solid var(--surface); }
  .plain .picture { height:112px; }
  .label, .corner { position:sticky; left:0; z-index:2; padding:7px 18px 7px var(--gutter-start,0px); background:var(--ground,var(--surface)); color:var(--muted); font-size:12.5px; white-space:nowrap; }
  .cell { min-width:0; padding:6px 14px; font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
  /* Every other row is a shade lighter, so the eye stays on it across a wide table. */
  .cell.band { background:color-mix(in srgb,var(--soft) 45%,var(--surface)); }
  .best { color:var(--accent); font-weight:640; }
  .none { color:var(--muted); }
  .note { color:var(--dim); }
  .vote > div { container-type:inline-size; }
  .pick { padding-block:12px; border-inline-end:2px solid var(--surface); background:var(--soft); color:var(--accent); font-weight:600; text-align:center; }
  .pick:hover { background:var(--hover); }
  .picked { background:var(--accent-soft); }
  @container block (max-width:640px) {
    .compare { grid-template-columns:repeat(var(--count),minmax(168px,44cqi)); padding-inline-start:var(--gutter-start,0px); }
    .two { grid-template-columns:repeat(var(--count),minmax(0,1fr)); }
    .corner, .label.empty { display:none; }
    .label { position:static; grid-column:1 / -1; padding:4px 14px 0; font-size:11.5px; line-height:1.3; }
    /* The label stays in view while the places scroll past. */
    .label span { position:sticky; left:14px; }
    .label.band { background:color-mix(in srgb,var(--soft) 45%,var(--surface)); }
    .cell { padding-block:0 5px; }
    .pick { padding-block:12px; }
    .picture { height:172px; }
  }
</style>
