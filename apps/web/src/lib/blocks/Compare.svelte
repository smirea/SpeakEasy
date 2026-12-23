<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { compareItems, type PartOf, type ViewGroup } from "@repo/shared";
  import UnitText from "../UnitText.svelte";
  import VoteScale from "../VoteScale.svelte";
  import { memberName, type BlockHost } from "./host.ts";
  import ItemPhoto from "./ItemPhoto.svelte";

  let { room, part, groups }: { room: BlockHost; part: PartOf<"items">; groups: ViewGroup[] } = $props();
  const rows = $derived(groups.flatMap(group => group.rows));
  const facts = $derived(compareItems(rows.map(row => row.item), part.show, room, memberName(room)).filter(fact => fact.key !== "votes"));
  const notes = $derived(rows.some(row => row.note));
  const votes = $derived(rows.some(row => row.item));
</script>

<div class="compare" {@attach feedback(undefined, () => ({ items: rows.map(row => row.name), facts: facts.map(fact => fact.label) }))}>
  <table>
    <thead>
      <tr>
        <td></td>
        {#each rows as row (row.id)}
          <th scope="col" data-item={row.item?.id}>
            <button disabled={!row.item} onclick={() => row.item && room.open(row.item)}><span class="cover"><ItemPhoto {room} item={row.item}/></span><span class="name">{row.name}</span></button>
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each facts as fact (fact.key)}
        <tr><th scope="row">{fact.label}</th>{#each fact.cells as cell, i (i)}<td class:best={cell.best}>{cell.text || "–"}</td>{/each}</tr>
      {/each}
      {#if notes}<tr><th scope="row">Why</th>{#each rows as row (row.id)}<td class="note">{#if row.note}<UnitText {room} text={row.note}/>{/if}</td>{/each}</tr>{/if}
      {#if votes}
        <tr><th scope="row">Votes</th>{#each rows as row (row.id)}<td class="vote">{#if row.item}<div><VoteScale {room} item={row.item}/></div>{/if}</td>{/each}</tr>
        <tr>
          <th scope="row"></th>
          {#each rows as { id, item } (id)}
            <td class="pick">
              {#if item}<button class:picked={item.state === "pick"} aria-pressed={item.state === "pick"} onclick={() => room.setItemState(item, item.state === "pick" ? "idea" : "pick")}>{item.state === "pick" ? "Picked" : "Pick this one"}</button>{/if}
            </td>
          {/each}
        </tr>
      {/if}
    </tbody>
  </table>
</div>

<style>
  .compare { overflow-x:auto; overscroll-behavior-x:contain; scrollbar-width:none; border-block:1px solid var(--line); }
  table { min-width:100%; border-collapse:separate; border-spacing:0; font-size:13px; line-height:1.4; }
  th, td { padding:8px 14px 8px 0; border-top:1px solid var(--line); text-align:start; font-weight:400; vertical-align:top; }
  thead :is(th, td) { padding-block:0 9px; border:0; }
  tr > :last-child { padding-inline-end:max(14px,var(--gutter-end,0px)); }
  tr > :first-child { position:sticky; left:0; z-index:1; width:1px; padding-inline:var(--gutter-start,0px) 16px; background:var(--surface); color:var(--muted); font-size:12px; white-space:nowrap; }
  tr > :not(:first-child) { min-width:168px; }
  thead button { display:block; width:100%; }
  thead button:disabled { opacity:1; }
  .cover { display:block; height:104px; margin-inline-end:-12px; overflow:hidden; }
  tr > :last-child .cover { margin-inline-end:calc(var(--spare,0px) - max(14px,var(--gutter-end,0px))); }
  .name { display:block; margin-top:9px; font-size:14px; font-weight:600; line-height:1.3; letter-spacing:-.012em; }
  @media(hover:hover) { thead button:enabled:hover { .name { color:var(--accent); } :global(img) { scale:1.03; } } }
  td { font-variant-numeric:tabular-nums; }
  .best { color:var(--accent); font-weight:600; }
  .note { color:var(--dim); }
  .vote > div { container-type:inline-size; }
  .pick button { margin-block:2px; color:var(--accent); font-weight:560; }
  .pick button:hover { text-decoration:underline; }
  .pick .picked::before { content:"✓ "; }
  @container block (max-width:560px) {
    tr > :first-child { padding-inline:min(var(--gutter-start,14px),20px) 12px; }
    tr > :not(:first-child) { min-width:min(150px,38cqi); }
  }
</style>
