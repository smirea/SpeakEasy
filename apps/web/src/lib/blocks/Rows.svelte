<script lang="ts">
  import { flip } from "svelte/animate";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { itemLead, voteWeights, type ViewGroup, type ViewRow } from "@repo/shared";
  import Cover from "./Cover.svelte";
  import { slim, type BlockHost } from "./host.ts";
  import ItemText from "./ItemText.svelte";

  let { room, groups, article = false }: { room: BlockHost; groups: ViewGroup[]; article?: boolean } = $props();
  const long = 9, first = 6;
  const all = $derived(groups.flatMap(group => group.rows));
  const orders = { listed: "As listed", votes: "Most wanted", rating: "Best rated", price: "Cheapest" };
  let search = $state(""), mine = $state(false), order = $state<keyof typeof orders>("listed"), whole = $state(false);
  const filtered = $derived(!!search.trim() || mine || order !== "listed");

  const score = (row: ViewRow) => Object.values(row.item?.votes ?? {}).reduce((sum, level) => sum + (voteWeights[level] ?? 0), 0);
  const sorters: Record<Exclude<typeof order, "listed">, (row: ViewRow) => number> = {
    votes: row => -score(row), rating: row => -(row.item?.rating ?? 0), price: row => row.item?.price ?? row.item?.pricePerPerson ?? Infinity,
  };
  const words = (row: ViewRow) => [row.name, row.note, row.item?.summary, ...(row.item ? itemLead(row.item, room).facts : [])].join(" ").toLowerCase();
  const shown = $derived.by((): ViewGroup[] => {
    const wanted = search.trim().toLowerCase();
    const keep = (row: ViewRow) => (!wanted || words(row).includes(wanted)) && (!mine || (!!row.item && !row.item.votes[room.user]));
    if (order !== "listed") {
      const by = sorters[order];
      return [{ rows: all.filter(keep).toSorted((a, b) => by(a) - by(b)) }];
    }
    let left = whole || article || filtered || all.length <= long ? Infinity : first;
    return groups.flatMap(group => {
      const rows = group.rows.filter(keep).slice(0, left);
      left -= rows.length;
      return rows.length ? [{ ...group, rows }] : [];
    });
  });
  // Without a single picture, a column of empty ones would only take room from the words.
  const pictures = $derived(all.some(row => row.item?.photo));
  const count = $derived(shown.reduce((sum, group) => sum + group.rows.length, 0));
</script>

<div class="rows" class:pictures {@attach feedback(undefined, () => ({ rows: all.length, shown: count, order, search }))}>
  {#if all.length > long}
    <div class="tools">
      <input type="search" placeholder={`Search ${all.length}`} aria-label="Search" bind:value={search}/>
      <button aria-pressed={mine} class:on={mine} onclick={() => (mine = !mine)}>Needs my vote</button>
      <select aria-label="Order" class:on={order !== "listed"} bind:value={order}>
        {#each Object.entries(orders) as [key, label] (key)}<option value={key}>{label}</option>{/each}
      </select>
    </div>
  {/if}
  {#each shown as group, g (group.title ?? g)}
    {#if group.title}<h4>{group.title}</h4>{/if}
    <div class="group">
      {#each group.rows as row (row.id)}
        <article class:slim={slim(row.item)} data-item={row.item?.id} animate:flip={{ duration: 180 }} {@attach feedback("ItemRow", () => ({ name: row.name }))}>
          {#if pictures}<div class="picture"><Cover {room} {row} show="rating"/></div>{/if}
          <div class="words"><ItemText {room} {row} over={pictures ? "rating" : undefined}/></div>
        </article>
      {/each}
    </div>
  {:else}<p class="none">Nothing matches.</p>{/each}
  {#if !filtered && count < all.length}<button class="more" onclick={() => (whole = true)}>Show all {all.length}</button>{/if}
</div>

<style>
  .rows { border-bottom:1px solid var(--line); }
  h4 { margin:0; padding:15px var(--gutter-end,0px) 9px var(--gutter-start,0px); border-top:1px solid var(--line); font-size:13.5px; font-weight:620; }
  .group { display:grid; grid-template-columns:minmax(0,1fr); padding-inline:var(--open,0px) var(--spare,0px); }
  article { display:grid; min-width:0; border-top:1px solid var(--line); }
  .pictures article { grid-template-columns:168px minmax(0,1fr); }
  .pictures article.slim { grid-template-columns:72px minmax(0,1fr); }
  .picture { min-height:128px; }
  .slim .picture { min-height:96px; }
  .words { min-width:0; padding:11px 16px 11px 15px; }
  .rows:not(.pictures) .words { padding-inline:calc(var(--gutter-start,0px) - var(--open,0px)) max(14px,calc(var(--gutter-end,0px) - var(--spare,0px))); }
  .tools { display:flex; align-items:center; gap:18px; padding:4px var(--gutter-end,0px) 5px var(--gutter-start,0px); border-top:1px solid var(--line); font-size:13px; }
  .tools input { flex:1; min-width:60px; padding:8px 0; border:0; outline:0; background:none; }
  .tools button, .tools select { flex:none; padding:8px 0; border:0; background:none; color:var(--muted); font-weight:540; }
  .tools .on { color:var(--accent); }
  .tools option { color:var(--ink); background:var(--surface); }
  .none { margin:0; padding:16px var(--gutter-end,0px) 16px var(--gutter-start,0px); border-top:1px solid var(--line); color:var(--muted); font-size:13px; }
  .more { width:100%; padding:12px var(--gutter-end,0px) 12px var(--gutter-start,0px); border-top:1px solid var(--line); color:var(--accent); font-size:13px; font-weight:560; }
  .more:hover { background:var(--soft); }
  @container block (min-width:860px) {
    .group { grid-template-columns:repeat(2,minmax(0,1fr)); }
    /* The last one alone takes both halves. */
    article:last-child:nth-child(odd) { grid-column:1 / -1; }
    article:nth-child(even) { border-inline-start:1px solid var(--line); }
    .rows:not(.pictures) article:nth-child(even) .words { padding-inline-start:18px; }
  }
  @container block (max-width:560px) {
    .pictures article:not(.slim) { grid-template-columns:132px minmax(0,1fr); }
    .pictures article.slim { grid-template-columns:56px minmax(0,1fr); }
    .words { padding:10px 12px 10px 13px; }
    .tools { flex-wrap:wrap; justify-content:space-between; gap:0 14px; }
    .tools input { flex:1 0 100%; font-size:16px; border-bottom:1px solid var(--line); }
  }
  @container block (max-width:340px) {
    .pictures article:not(.slim) { grid-template-columns:minmax(0,1fr); }
    .pictures article:not(.slim) .picture { height:150px; min-height:0; }
  }
</style>
