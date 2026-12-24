<script lang="ts">
  import { flip } from "svelte/animate";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { arrangeRows, rowOrders, type RowOrder, type ViewGroup } from "@repo/shared";
  import Cover from "./Cover.svelte";
  import type { BlockHost } from "./host.ts";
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
  // Without a single picture, a column of empty ones would only take room from the words.
  const pictures = $derived(all.some(row => row.item?.photo));
  const count = $derived(shown.reduce((sum, group) => sum + group.rows.length, 0));
</script>

<div class="rows" class:pictures {@attach feedback(undefined, () => ({ rows: all.length, shown: count, order, search }))}>
  {#if all.length > long || filtered}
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
    <div class="group">
      {#each group.rows as row (row.id)}
        <article data-item={row.item?.id} animate:flip={{ duration: 180 }} {@attach feedback("ItemRow", () => ({ name: row.name }))}>
          {#if pictures}<div class="picture"><Cover {room} {row} show="rating"/></div>{/if}
          <div class="words"><ItemText {room} {row} pictured={pictures}/></div>
        </article>
      {/each}
    </div>
  {:else}<p class="none">Nothing matches.</p>{/each}
  {#if !filtered && count < all.length}<button class="more" onclick={() => (whole = true)}>Show all {all.length}</button>{/if}
</div>

<style>
  .rows { padding-inline:var(--gutter-start,0px) var(--gutter-end,0px); }
  h4 { margin:0; padding:15px 0 9px; font-size:13.5px; font-weight:620; }
  .group { display:grid; gap:8px 24px; grid-template-columns:minmax(0,1fr); }
  article { display:grid; min-width:0; }
  /* Pictures already tell rows apart. Words alone need a line. */
  .rows:not(.pictures) article + article { border-top:1px solid var(--line); }
  .pictures article { grid-template-columns:clamp(168px,34%,216px) minmax(0,1fr); }
  .picture { min-height:118px; }
  .words { min-width:0; padding:3px 0 2px 15px; }
  .rows:not(.pictures) .group { row-gap:0; }
  .rows:not(.pictures) .words { padding:9px 0 10px; }
  .tools { display:flex; align-items:center; gap:22px; padding:2px 0 5px; font-size:13px; }
  .tools input { flex:0 1 240px; min-width:60px; padding:8px 0; border:0; outline:0; background:none; }
  .tools button, .tools select { flex:none; padding:8px 0; border:0; background:none; color:var(--muted); font-weight:540; }
  .tools .on { color:var(--accent); }
  .tools option { color:var(--ink); background:var(--surface); }
  .none { margin:0; padding:16px 0; color:var(--muted); font-size:13px; }
  .more { padding:12px 0; color:var(--accent); font-size:13px; font-weight:560; }
  .more:hover { text-decoration:underline; text-underline-offset:3px; }
  @container block (min-width:860px) {
    .group { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .rows:not(.pictures) article:nth-child(2) { border-top:0; }
  }
  @container block (min-width:1750px) {
    .group { grid-template-columns:repeat(3,minmax(0,1fr)); }
    .rows:not(.pictures) article:nth-child(3) { border-top:0; }
  }
  @container block (max-width:560px) {
    .pictures article { grid-template-columns:124px minmax(0,1fr); }
    .picture { min-height:98px; }
    .words { padding-inline-start:12px; }
    .tools { flex-wrap:wrap; justify-content:space-between; gap:0 14px; }
    .tools input { flex:1 0 100%; font-size:16px; }
  }
  @container block (max-width:340px) {
    .pictures article { grid-template-columns:minmax(0,1fr); }
    .pictures article .picture { height:150px; min-height:0; }
  }
</style>
