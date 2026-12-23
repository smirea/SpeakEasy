<script lang="ts">
  import { flip } from "svelte/animate";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { arrangeRows, rowOrders, type RowOrder, type ViewGroup } from "@repo/shared";
  import type { BlockHost } from "./host.ts";
  import ItemPhoto from "./ItemPhoto.svelte";
  import ItemText from "./ItemText.svelte";

  let { room, groups, article = false }: { room: BlockHost; groups: ViewGroup[]; article?: boolean } = $props();
  const long = 9, first = 6;
  const all = $derived(groups.flatMap(group => group.rows));
  let search = $state(""), mine = $state(false), order = $state<RowOrder>("listed"), whole = $state(false);
  const filtered = $derived(!!search.trim() || mine || order !== "listed");

  const shown = $derived.by((): ViewGroup[] => {
    const arranged = arrangeRows(groups, { search, mine, order }, room.user, room);
    let left = whole || article || filtered || all.length <= long ? Infinity : first;
    return arranged.flatMap(group => {
      const rows = group.rows.slice(0, left);
      left -= rows.length;
      return rows.length ? [{ ...group, rows }] : [];
    });
  });
  const count = $derived(shown.reduce((sum, group) => sum + group.rows.length, 0));
</script>

<div class="rows" {@attach feedback(undefined, () => ({ rows: all.length, shown: count, order, search }))}>
  {#if all.length > long}
    <div class="tools">
      <input type="search" placeholder={`Search ${all.length}`} aria-label="Search" bind:value={search}/>
      <button aria-pressed={mine} class:on={mine} onclick={() => (mine = !mine)}>Needs my vote</button>
      <select aria-label="Order" class:on={order !== "listed"} bind:value={order}>
        {#each Object.entries(rowOrders) as [key, label] (key)}<option value={key}>{label}</option>{/each}
      </select>
    </div>
  {/if}
  {#each shown as group, g (group.title ?? g)}
    {#if group.title}<h4>{group.title}</h4>{/if}
    {#each group.rows as row (row.id)}
      <article data-item={row.item?.id} animate:flip={{ duration: 180 }} {@attach feedback("ItemRow", () => ({ name: row.name }))}>
        <button class="cover" tabindex="-1" aria-label={row.name} disabled={!row.item} onclick={() => row.item && room.open(row.item)}><ItemPhoto {room} item={row.item}/></button>
        <div class="words"><ItemText {room} {row}/></div>
      </article>
    {/each}
  {:else}<p class="none">Nothing matches.</p>{/each}
  {#if !filtered && count < all.length}<button class="more" onclick={() => (whole = true)}>Show all {all.length}</button>{/if}
</div>

<style>
  .rows { border-bottom:1px solid var(--line); }
  h4 { margin:0; padding:15px var(--gutter-end,0px) 7px var(--gutter-start,0px); border-top:1px solid var(--line); font-size:13px; font-weight:620; }
  article { display:grid; grid-template-columns:132px minmax(0,1fr); gap:15px; min-height:106px; padding-inline:var(--gutter-start,0px) var(--gutter-end,0px); border-top:1px solid var(--line); }
  .cover { display:block; min-height:100%; overflow:hidden; contain:size; }
  .cover:disabled { opacity:1; }
  @media(hover:hover) { .cover:not(:disabled):hover :global(img) { scale:1.03; } }
  .words { min-width:0; padding:10px 0 9px; }
  .tools { display:flex; align-items:center; gap:18px; padding:4px var(--gutter-end,0px) 6px var(--gutter-start,0px); border-top:1px solid var(--line); font-size:12.5px; }
  .tools input { flex:1; min-width:60px; padding:7px 0; border:0; outline:0; background:none; }
  .tools button, .tools select { flex:none; padding:7px 0; border:0; background:none; color:var(--muted); font-weight:540; }
  .tools .on { color:var(--accent); }
  .tools option { color:var(--ink); background:var(--surface); }
  .none { margin:0; padding:16px var(--gutter-end,0px) 16px var(--gutter-start,0px); border-top:1px solid var(--line); color:var(--muted); font-size:13px; }
  .more { width:100%; padding:11px var(--gutter-end,0px) 11px var(--gutter-start,0px); border-top:1px solid var(--line); color:var(--accent); font-size:13px; font-weight:560; }
  .more:hover { background:var(--soft); }
  @container block (max-width:560px) {
    article { grid-template-columns:104px minmax(0,1fr); gap:13px; padding-inline-start:0; }
    .tools { gap:14px; }
    .tools input { font-size:16px; }
  }
  @container block (max-width:300px) {
    article { grid-template-columns:minmax(0,1fr); gap:0; padding-inline:0; }
    .cover { height:112px; min-height:0; }
  }
</style>
