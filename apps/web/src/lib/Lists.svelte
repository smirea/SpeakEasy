<script lang="ts">
  import { tick, untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { goto } from "$app/navigation";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Check, ChevronRight, Ellipsis, Menu, Pencil, Plus, Trash, Trash2 } from "@whimsical-icons/lucide-svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import {
    defaultItemType,
    formatPlan,
    itemLead,
    itemTypeNames,
    itemTypes,
    listUnitKinds,
    orderList,
    type ItemType,
    type List,
    type ListItem,
    type ListLayout,
    type ListOrder,
  } from "@repo/shared";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import { popover } from "./popover.ts";
  import { touchTip } from "./touchTip.ts";
  import type { Room } from "./room.svelte.ts";
  import Actions from "./blocks/Actions.svelte";
  import Card from "./blocks/Card.svelte";
  import Facts from "./blocks/Facts.svelte";
  import RowCard from "./blocks/RowCard.svelte";
  import { memberName } from "./blocks/host.ts";
  import ChangeLog from "./ChangeLog.svelte";
  import ItemIcon from "./ItemIcon.svelte";
  import ListTabs from "./ListTabs.svelte";
  import UnitPickers from "./UnitPickers.svelte";
  import UnitText from "./UnitText.svelte";

  let {
    room,
    drawer,
    menu,
    menuButton = $bindable(),
  }: {
    room: Room;
    drawer: boolean;
    menu: () => void;
    menuButton?: HTMLButtonElement;
  } = $props();
  const isActive = useActive();

  // What was new when the view opened stays marked while the person reads it.
  const since = untrack(() => ({ all: room.trip?.seen ?? 0, looked: room.listsLooked }));

  const lists = $derived(room.trip?.lists ?? []);
  const current = $derived(room.list);
  const units = $derived(listUnitKinds(lists));
  let open = $state("");
  let confirming = $state(false);
  let renaming = $state("");
  let creating = $state(false);
  let name = $state("");
  let kind = $state<List["kind"]>("several");
  let trackDone = $state(false);
  let type = $state<ItemType>(defaultItemType);
  let drafts = $state<Record<string, string>>({});
  let adding = $state("");
  let located = "";
  // Sorted once, when the list opens. From then on nothing moves under the person, whoever votes and whatever arrives,
  // except trashing or restoring explicitly moves an item into or out of the dumpster.
  let found: (ListOrder & { list: string }) | undefined;
  const shown = $derived.by(() => {
    if (!current) return { items: [], suggested: [], trashed: [] };
    // A suggestion kept while they are folded away joins the list, or it would be out of sight.
    const held = found?.list === current.id ? { items: found.items, suggested: unfolded ? found.suggested : [], trashed: found.trashed } : undefined;
    found = { list: current.id, ...orderList(current, room.user, held) };
    const all = new Map(current.items.map(item => [item.id, item])), items = (ids: string[]) => ids.flatMap(id => all.get(id) ?? []);
    return { items: items(found.items), suggested: items(found.suggested), trashed: items(found.trashed) };
  });
  const foldKey = (section: string) => `list:${current?.id}:${section}`;
  // Everything people choose between is the same card, with a photo or without. Only a task, which nobody votes on, is a line, below them.
  const cardsFirst = (list: ListItem[]) => [...list.filter(item => item.type !== "task"), ...list.filter(item => item.type === "task")];
  // One they keep stays where it is, but no longer waits for an answer.
  const pending = $derived(shown.suggested.filter(item => item.suggested).length);
  const unfolded = $derived(room.folds.isOpen(foldKey("suggested"), false));
  const dumpsterOpen = $derived(room.folds.isOpen(foldKey("dumpster"), false));
  const currentLayout = $derived<ListLayout>(current?.layout ?? "cards");
  function toggle(id: string) {
    confirming = false;
    open = open === id ? "" : id;
  }
  function choose(list: List) {
    open = "";
    renaming = "";
    if (list.id !== current?.id) void goto(room.listsPath(list.id), { reset: false });
  }
  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    const added = await room.updateLists([{ op: "add-list", name, kind, type, ...(trackDone && { trackDone: true }) }]);
    if (added) {
      name = "";
      trackDone = false;
      creating = false;
      void goto(room.listsPath(added.results[0].list), { reset: false });
    }
  }
  async function rename(event: SubmitEvent, list: List) {
    event.preventDefault();
    const next = String(new FormData(event.currentTarget as HTMLFormElement).get("name") ?? "").trim();
    renaming = "";
    if (next && next !== list.name) await room.updateLists([{ op: "edit-list", list: list.id, name: next }]);
  }
  async function add(event: SubmitEvent, list: List) {
    event.preventDefault();
    const text = (drafts[list.id] ?? "").trim();
    if (!text || adding) return;
    adding = list.id;
    // The server finds out what a link is, with its photos, rating and price.
    const url = /^https?:\/\/\S+$/i.test(text) && URL.canParse(text) ? new URL(text) : undefined;
    const item = url ? { name: url.hostname.replace(/^www\./, ""), href: text } : { name: text.slice(0, 120) };
    if (await room.updateLists([{ op: "add-item", list: list.id, ...item }])) drafts[list.id] = "";
    adding = "";
  }
  function toggleDone(item: ListItem) {
    void room.setItemDone(item, !item.done);
  }
  $effect(() => {
    if (isActive() && current && room.connected) room.seeList(current.id);
  });
  whenActive(document, "visibilitychange", () => current && room.seeList(current.id));
  whenActive(
    document,
    "keydown",
    e => {
      if (e.defaultPrevented || e.key !== "Escape") return;
      if (open) { e.preventDefault(); open = ""; }
      else if (renaming) { e.preventDefault(); renaming = ""; }
    },
    { when: () => !!open || !!renaming },
  );
  // Bring the item a link names into view, once.
  $effect(() => {
    const target = room.listItem?.id ?? "";
    if (!target || located === target) return void (located = target);
    located = target;
    untrack(() => {
      if (shown.suggested.some(item => item.id === target)) room.folds.set(foldKey("suggested"), true, false);
      if (shown.trashed.some(item => item.id === target)) room.folds.set(foldKey("dumpster"), true, false);
    });
    void tick().then(() => document.getElementById("list-" + target)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  });
</script>

{#snippet entry(list: List, item: ListItem, inDumpster = false)}
  {@const fresh = item.n > Math.max(since.all, since.looked[list.id] ?? 0) && item.author !== room.user}
  {@const tracked = item.type === "task" || !!list.trackDone}
  {@const kept = !item.suggested && shown.suggested.includes(item)}
  {@const suggestion = {
    keep: () => void room.updateLists([{ op: "keep-item", item: item.id }]),
    dismiss: () => void room.removeWithUndo({ op: "remove-item", item: item.id }, `Dismissed ${item.name}`),
  }}
  {@const trash = !inDumpster && !item.suggested ? () => void room.setItemTrashed(item, true) : undefined}
  {@const dumpster = inDumpster ? {
    restore: () => void room.setItemTrashed(item, false),
    remove: () => void room.removeWithUndo({ op: "remove-item", item: item.id }, `Deleted ${item.name}`),
  } : undefined}
  {@const doneControl = tracked && !item.suggested && !inDumpster ? { on: !!item.done, toggle: () => toggleDone(item) } : undefined}
  {@const tag = inDumpster ? undefined : kept ? "Kept" : fresh && !item.suggested ? "New" : undefined}
  {#if item.type !== "task"}
    {#if (list.layout ?? "cards") === "rows"}
      <RowCard {room} {item} {tag} {suggestion} {trash} {dumpster} done={doneControl}
        onCover={photo => void room.updateLists([{ op: "edit-item", item: item.id, photo }])}/>
    {:else}
      <!-- Keep and Dismiss need the whole top of a narrow card. -->
      <Card {room} row={{ id: item.id, name: item.name, item, note: item.note, warnings: [] }} {tag} {suggestion} {trash} {dumpster} done={doneControl}/>
    {/if}
  {:else}
    {@const lead = itemLead(item, room, memberName(room))}
    {@const done = !!item.done}
    <article class="item" class:chosen={item.state === "pick"} class:done class:trashed={inDumpster} class:target={room.listTarget===item.id}
      {@attach feedback("ListItem", () => ({ name: item.name, state: item.state, done, source: item.source }))}>
      <button type="button" role="checkbox" class="check" class:checked={done} aria-checked={done} disabled={inDumpster} aria-label={`${item.name}: done`} title={inDumpster ? undefined : done ? "Done" : "Mark as done"} onclick={() => { if (!inDumpster) toggleDone(item); }}>
        <span class="done-box" aria-hidden="true">{#if done}<Check size={13} strokeWidth={2.7}/>{/if}</span>
      </button>
      <div class="says">
        <div class="line">
          {#if fresh && !inDumpster}<span class="fresh-dot" aria-label="New" title="Added since you last checked"></span>{/if}
          <button class="name" onclick={()=>room.open(item)}>{item.name}</button>
          <span class="facts">
            {#if lead.price}<b>{lead.price}</b>{/if}
            {#if lead.rating}<span><i>★</i> {lead.rating}</span>{/if}
            <Facts facts={lead.facts}/>
          </span>
        </div>
        {#each item.plans ?? [] as plan (plan.id)}
          <button type="button" class="when" class:confirmed={plan.confirmed} onclick={()=>room.planning={ item: item.id, plan: plan.id }}
            aria-label={`${formatPlan(plan)}, ${plan.confirmed ? "confirmed" : "tentative"}. Change`}>{formatPlan(plan)}{plan.confirmed ? ", confirmed" : ", tentative"}</button>
        {/each}
        {#if item.note}<p class="note"><UnitText {room} text={item.note}/></p>
        {:else if item.summary}<p class="note summary">{item.summary}</p>{/if}
      </div>
      {#if inDumpster}
        <div class="task-acts">
          <button type="button" class="task-text restore" aria-label={`Restore ${item.name}`} onclick={dumpster?.restore}>Restore</button>
          <button type="button" class="task-text danger" aria-label={`Delete ${item.name} permanently`} onclick={dumpster?.remove}>Delete</button>
        </div>
      {:else if item.suggested}
        <Actions {room} {item} {suggestion}/>
      {:else}
        <button type="button" class="task-btn task-trash danger" aria-label={`Move ${item.name} to dumpster`} title="Move to dumpster" {@attach touchTip} onclick={trash}><Trash2 size={15}/></button>
      {/if}
    </article>
  {/if}
{/snippet}

{#snippet actions(list: List)}
      <div class="anchor">
        <button class="icon new-btn" aria-label={"Options for " + list.name} aria-haspopup="menu" aria-expanded={open===list.id}
          onclick={()=>toggle(list.id)}><Ellipsis size={17}/></button>
        {#if open === list.id}
          <button class="away" aria-label="Close menu" onclick={()=>open=""}></button>
          <div {@attach popover} out:finishGesture class="popover options" role="menu"
            {@attach feedback("ListOptions", () => ({ kind: list.kind, trackDone: !!list.trackDone, items: list.items.length }))}>
            <div class="menu-units"><UnitPickers {room} show={units}/></div>
            {#each [["one", "Pick one"], ["several", "Pick several"]] as const as [value, label]}
              <button class="menu-item" role="menuitemradio" aria-checked={list.kind===value}
                onclick={()=>{open="";if (list.kind!==value) void room.updateLists([{ op: "edit-list", list: list.id, kind: value }]);}}>
                <span class="grow">{label}</span>{#if list.kind===value}<Check size={15}/>{/if}
              </button>
            {/each}
            <hr/>
            {#each itemTypeNames as value (value)}
              <button class="menu-item" role="menuitemradio" aria-checked={list.type===value}
                onclick={()=>{open="";if (list.type!==value) void room.updateLists([{ op: "edit-list", list: list.id, type: value }]);}}>
                <ItemIcon type={value} size={15}/><span class="grow">{itemTypes[value].label}</span>{#if list.type===value}<Check size={15}/>{/if}
              </button>
            {/each}
            <hr/>
            {#each [["cards", "Card grid"], ["rows", "Full rows"]] as const as [value, label]}
              <button class="menu-item" role="menuitemradio" aria-checked={(list.layout ?? "cards")===value}
                onclick={()=>{open="";if ((list.layout ?? "cards")!==value) void room.setListLayout(list.id, value);}}>
                <span class="grow">{label}</span>{#if (list.layout ?? "cards")===value}<Check size={15}/>{/if}
              </button>
            {/each}
            <hr/>
            <button class="menu-item" role="menuitemcheckbox" aria-checked={!!list.trackDone}
              onclick={()=>{open="";void room.updateLists([{ op: "edit-list", list: list.id, trackDone: !list.trackDone }]);}}>
              <span class="grow">Mark as done</span>{#if list.trackDone}<Check size={15}/>{/if}
            </button>
            <hr/>
            <button class="menu-item" role="menuitem" onclick={()=>{open="";renaming=list.id;}}><Pencil size={15}/>Rename</button>
            {#if room.admin}
              <button class="menu-item danger" role="menuitem"
                onclick={()=>{
                  // A list people filled in takes a second tap to delete.
                  if (list.items.length && !confirming) return void (confirming = true);
                  open = "";
                  void room.removeWithUndo(
                    { op: "remove-list", list: list.id },
                    `Deleted ${list.name}`,
                    res => { const restored = res.results[0]?.list; if (restored) void goto(room.listsPath(restored), { reset: false }); },
                  );
                  void goto(room.listsPath(), { replace: true, reset: false });
                }}>
                <Trash size={15}/>{confirming ? `Delete with its ${list.items.length} item${list.items.length === 1 ? "" : "s"}?` : "Delete list"}
              </button>
            {/if}
          </div>
        {/if}
      </div>
{/snippet}

<div class="view" {@attach feedback(undefined, () => ({ lists: lists.length, currency: room.currency, target: room.listTarget }))}>
  <header class="bar" {@attach feedback("ListsHeader", () => ({ lists: lists.length, current: current?.name }))}>
    <button bind:this={menuButton} class="icon mobile" aria-label="Open sidebar" aria-expanded={drawer} onclick={menu}>
      <Menu size={21}/>{#if room.unread}<i></i>{/if}
    </button>
    {#if !lists.length}<h1 class="display">Lists</h1>{/if}
    {#if current}
      <ListTabs {room} {lists} {current} {choose}/>
      <button class="icon new-btn" aria-label="New list" title="New list" aria-expanded={creating} onclick={()=>creating=!creating}>
        <Plus size={17}/>
      </button>
      <div class="layout-toggle" role="radiogroup" aria-label="Shared list layout" {@attach feedback("LayoutToggle", () => ({ layout: currentLayout }))}>
        <button type="button" role="radio" aria-checked={currentLayout === "cards"} aria-label="Card grid (shared)" title="Card grid (shared)" {@attach touchTip}
          onclick={() => { if (currentLayout !== "cards") void room.setListLayout(current.id, "cards"); }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="7" height="7" x="3" y="3"/><rect width="7" height="7" x="14" y="3"/><rect width="7" height="7" x="14" y="14"/><rect width="7" height="7" x="3" y="14"/></svg>
        </button>
        <button type="button" role="radio" aria-checked={currentLayout === "rows"} aria-label="Full rows (shared)" title="Full rows (shared)" {@attach touchTip}
          onclick={() => { if (currentLayout !== "rows") void room.setListLayout(current.id, "rows"); }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="7" x="3" y="3"/><rect width="18" height="7" x="3" y="14"/></svg>
        </button>
      </div>
      {@render actions(current)}
    {/if}
    <div class="bar-units"><UnitPickers {room} condensed show={units}/></div>
  </header>
  {#key current?.id}
  <div class="body">
    <div class="sheet">
      {#if creating || !lists.length}
        <form class="new" onsubmit={create} {@attach feedback("NewList", () => ({ kind, trackDone }))}>
          <!-- svelte-ignore a11y_autofocus -->
          <input class="field" aria-label="List name" placeholder="Where to stay, dinner spots, things to do…" maxlength="60" bind:value={name} autofocus/>
          <div class="kinds" role="radiogroup" aria-label="How many to pick">
            {#each [["one", "Pick one"], ["several", "Pick several"]] as const as [value, label]}
              <button type="button" role="radio" aria-checked={kind===value} onclick={()=>kind=value}>{label}</button>
            {/each}
          </div>
          <select class="new-type" aria-label="What it holds" bind:value={type}>
            {#each itemTypeNames as value (value)}<option {value}>{itemTypes[value].label}</option>{/each}
          </select>
          <button type="button" role="checkbox" class="new-done" class:checked={trackDone} aria-checked={trackDone}
            onclick={()=>trackDone=!trackDone}>
            <span>Mark as done</span>
            <span class="done-box" aria-hidden="true">{#if trackDone}<Check size={11} strokeWidth={2.7}/>{/if}</span>
          </button>
          <button class="btn primary" disabled={!name.trim()}>Add list</button>
        </form>
      {/if}
      {#if current}
        {@const list = current}
        <div class="list" id={"items-"+list.id} role="tabpanel" aria-label={list.name}
          {@attach feedback("List", () => ({ name: list.name, kind: list.kind, trackDone: !!list.trackDone, items: list.items.length }))}>
          {#if renaming === list.id}
            <form class="rename" onsubmit={e=>rename(e,list)}>
              <!-- svelte-ignore a11y_autofocus -->
              <input name="name" aria-label="List name" value={list.name} maxlength="60" required autofocus onblur={()=>renaming=""}/>
            </form>
          {/if}
            <div class="items" class:rows-layout={currentLayout === "rows"}>
              {#each cardsFirst(shown.items) as item (item.id)}
                <div id={"list-"+item.id} class={item.type === "task" ? "task-slot" : currentLayout === "rows" ? "row-slot" : "slot"} class:target={item.type !== "task" && room.listTarget===item.id} animate:flip={{ duration: 200 }}>
                  {@render entry(list, item)}
                </div>
              {/each}
              {#if shown.suggested.length}
                <h2><button class="fold" aria-expanded={unfolded} onclick={()=>room.folds.set(foldKey("suggested"), !unfolded, false)}
                  {@attach feedback("ListSuggestions", () => ({ count: pending, open: unfolded }))}>
                  <span class="turn" class:unfolded><ChevronRight size={17}/></span>Suggestions{#if pending}<span class="count num">{pending}</span>{/if}
                </button></h2>
                {#if unfolded}{#each cardsFirst(shown.suggested) as item (item.id)}
                  <div id={"list-"+item.id} class={item.type === "task" ? "task-slot" : currentLayout === "rows" ? "row-slot" : "slot"} class:target={item.type !== "task" && room.listTarget===item.id} animate:flip={{ duration: 200 }}>
                    {@render entry(list, item)}
                  </div>
                {/each}{/if}
              {/if}
              <form class="add" onsubmit={e=>add(e,list)}>
                <Plus size={15}/>
                <input aria-label={"Add to " + list.name} placeholder="Add an idea or paste a link…" maxlength="2048" disabled={adding===list.id}
                  bind:value={drafts[list.id]}/>
              </form>
              {#if shown.trashed.length}
                <h2 class="dumpster-head"><button class="fold dumpster-fold" aria-expanded={dumpsterOpen} onclick={()=>room.folds.set(foldKey("dumpster"), !dumpsterOpen, false)}
                  {@attach feedback("ListDumpster", () => ({ count: shown.trashed.length, open: dumpsterOpen }))}>
                  <span class="turn" class:unfolded={dumpsterOpen}><ChevronRight size={17}/></span><Trash2 size={15}/>Dumpster<span class="count num">{shown.trashed.length}</span>
                </button></h2>
                {#if dumpsterOpen}{#each cardsFirst(shown.trashed) as item (item.id)}
                  <div id={"list-"+item.id} class={item.type === "task" ? "task-slot" : currentLayout === "rows" ? "row-slot" : "slot"} class:target={item.type !== "task" && room.listTarget===item.id} animate:flip={{ duration: 200 }}>
                    {@render entry(list, item, true)}
                  </div>
                {/each}{/if}
              {/if}
            </div>
        </div>
      {/if}
      <div class="log"><ChangeLog {room} log={room.trip?.listLog ?? []} name="lists"/></div>
    </div>
  </div>
  {/key}
</div>

<style>
  .view { display:flex; flex-direction:column; flex:1; min-height:0; }
  .bar { position:relative; z-index:2; display:flex; align-items:center; gap:10px; height:var(--header); flex:none; padding:0 20px 0 28px; border-bottom:1px solid var(--line); }
  .bar-units { display:flex; justify-content:flex-end; flex:1 0 auto; min-width:0; max-width:100%; }
  .display { font-family:var(--display); font-weight:500; letter-spacing:-.025em; line-height:1.15; }
  .bar h1 { font-size:21px; }
  .body { flex:1; overflow:auto; overscroll-behavior:contain; --edge-pad:28px; padding-bottom:84px; container:lists / inline-size; }
  .new-btn { width:28px; height:28px; color:var(--muted); }
  .layout-toggle {
    display:inline-flex; align-items:center; flex:none; padding:2px; background:var(--soft); gap:1px;
  }
  .layout-toggle button {
    display:grid; place-items:center; width:26px; height:24px; color:var(--muted);
    transition:background-color 120ms, color 120ms, box-shadow 120ms;
  }
  .layout-toggle button:hover { color:var(--ink); }
  .layout-toggle [aria-checked="true"] { background:var(--surface); color:var(--ink); box-shadow:var(--border-shadow); }

  .anchor { position:relative; flex:none; }
  .away { position:fixed; inset:0; z-index:10; cursor:default; }
  .options { right:0; top:calc(100% + 4px); min-width:172px; }
  .options:popover-open { right:anchor(right); top:calc(anchor(bottom) + 4px); position-try-fallbacks:flip-block; }

  .menu-units { display:none; }
  .mobile { display:none; position:relative; }
  .mobile i { position:absolute; top:5px; right:3px; width:9px; height:9px; border-radius:50%; background:var(--accent); border:1px solid var(--surface); }

  .new { display:flex; align-items:center; gap:8px; padding:16px var(--edge-pad); border-bottom:1px solid var(--line); animation:reveal 150ms var(--ease-out-fast); }
  .new .field { flex:1; }
  .kinds { display:flex; flex:none; padding:3px; background:var(--soft); }
  .kinds button { padding:6px 10px; color:var(--dim); font-size:12.5px; font-weight:550; }
  .kinds [aria-checked="true"] { background:var(--surface); color:var(--ink); box-shadow:var(--border-shadow); }
  .new-done {
    display:inline-flex; align-items:center; gap:7px; flex:none; padding:7px 10px;
    background:var(--soft); color:var(--dim); font-size:12.5px; font-weight:550;
    transition:color 120ms, background-color 120ms;
  }
  .new-done:hover,.new-done.checked { color:var(--ink); }

  .new-type { flex:none; padding:7px 10px; background:var(--soft); color:var(--dim); font-size:12.5px; font-weight:550; }

  .list { position:relative; animation:reveal 150ms var(--ease-out-fast); }
  .rename { border-bottom:1px solid var(--accent); }
  .rename input { width:100%; padding:14px var(--edge-pad); border:0; outline:0; background:none; font-size:19px; font-weight:640; letter-spacing:-.02em; }
  /* Every card is the same size, however many there are. */
  .items { display:grid; grid-template-columns:repeat(auto-fill,minmax(250px,1fr)); gap:2px; padding:12px var(--edge-pad) 0; }
  .items.rows-layout { grid-template-columns:minmax(0,1fr); gap:12px; }
  /* Words keep the whole width, so the shade of a chosen one reaches both edges. */
  .items > :not(.slot, .row-slot) { grid-column:1 / -1; min-width:0; margin-inline:calc(-1 * var(--edge-pad)); }
  .slot { position:relative; height:304px; scroll-margin:20px; }
  .row-slot { position:relative; min-width:0; scroll-margin:20px; }
  .row-slot + .row-slot { padding-top:12px; border-top:1px solid var(--line); }
  .slot.target::after, .row-slot.target::after { content:""; position:absolute; inset:0; border:3px solid var(--accent); pointer-events:none; }
  /* Words alone need a line between them. */
  .task-slot + .task-slot { border-top:1px solid var(--line); }

  .fold {
    display:flex; align-items:center; gap:6px; width:100%; padding:12px var(--edge-pad) 9px calc(var(--edge-pad) - 4px); color:var(--ink);
    font-size:17px; font-weight:640; letter-spacing:-.02em; line-height:1.3; text-align:left; transition:color 115ms;
  }
  .fold:hover { color:var(--accent); }
  .dumpster-head { margin-top:16px; }
  .dumpster-fold { color:var(--muted); font-size:15px; }
  .dumpster-fold:hover { color:var(--ink); }
  .count { color:var(--muted); font-size:15px; font-weight:560; letter-spacing:0; }
  .turn { display:inline-flex; transition:transform 150ms var(--ease-out-fast); }
  .turn.unfolded { transform:rotate(90deg); }
  .item { position:relative; display:flex; align-items:flex-start; gap:0 12px; min-width:0; padding:7px var(--edge-pad); scroll-margin:20px; }
  .item.trashed .says, .item.trashed .check { opacity:.58; transition:opacity 150ms var(--ease-out-fast); }
  .item.trashed:hover .says { opacity:.92; }
  .item.trashed .check { cursor:default; }
  .task-acts { display:flex; align-items:center; gap:2px; flex:none; }
  .task-text {
    height:30px; padding:0 9px; font-size:12.5px; font-weight:620; color:var(--muted);
    transition:color 120ms, background-color 120ms;
  }
  .task-text.restore { color:var(--accent); }
  .task-text:hover { background:var(--soft); }
  .task-text.danger:hover { color:var(--danger); }
  .task-btn {
    display:grid; place-items:center; width:30px; height:30px; color:var(--muted);
    transition:opacity 130ms, color 120ms, background-color 120ms;
  }
  .task-btn:hover { background:var(--soft); color:var(--ink); }
  .task-btn.danger:hover { color:var(--danger); }
  @media (hover:hover) {
    .task-trash { opacity:0; }
    .item:hover .task-trash, .item:focus-within .task-trash { opacity:1; }
  }
  .item.chosen { --behind:color-mix(in srgb, var(--accent-soft) 50%, var(--surface)); background:var(--behind); }
  .item.target { box-shadow:inset 3px 0 0 var(--accent); }
  .item.done .says { opacity:.6; }
  .item.done .name { text-decoration:line-through; text-decoration-color:color-mix(in srgb, var(--muted) 65%, transparent); }
  .says { flex:1; min-width:0; font-size:13px; line-height:1.42; }
  .line { display:flex; flex-wrap:wrap; align-items:baseline; gap:0 12px; }
  .fresh-dot { width:7px; height:7px; flex:none; align-self:center; border-radius:50%; background:var(--accent); }
  .name { min-width:0; overflow-wrap:anywhere; color:var(--ink); font-size:15.5px; font-weight:600; letter-spacing:-.016em; line-height:1.6; text-align:start; }
  .name:hover { color:var(--accent); }
  .facts { display:flex; flex-wrap:wrap; gap:0 12px; color:var(--muted); }
  .facts b { color:var(--ink); font-weight:640; font-variant-numeric:tabular-nums; }
  .facts i { color:var(--accent); font-style:normal; }
  .when { display:block; color:var(--dim); font-variant-numeric:tabular-nums; }
  .when.confirmed { color:var(--accent); }
  .when:hover { text-decoration:underline; }
  .note { color:var(--dim); overflow-wrap:anywhere; text-wrap:pretty; }
  .summary { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden; color:var(--muted); }
  .check { display:grid; flex:none; place-items:center; width:39px; height:32px; margin:-3px -10px 0; }
  .done-box {
    display:inline-grid; place-items:center; width:19px; height:19px; flex:none; border:1.5px solid var(--edge); background:transparent; color:var(--accent-ink);
    transition:border-color 140ms, background-color 140ms, transform 160ms var(--ease-settle);
  }
  .check:hover .done-box, .new-done:hover .done-box { border-color:var(--muted); }
  .check.checked .done-box, .new-done.checked .done-box { border-color:var(--accent); background:var(--accent); }

  .num { font-variant-numeric:tabular-nums; }
  .add {
    display:flex; align-items:center; gap:9px; padding:9px var(--edge-pad); color:var(--muted);
    border-bottom:1px solid transparent; transition:border-color 140ms, color 140ms;
  }
  .add:focus-within { border-bottom-color:var(--accent); color:var(--ink); }
  .add input { flex:1; min-width:0; padding:6px 0; border:0; outline:0; background:none; font-size:13.5px; color:var(--ink); }

  .log { padding-inline:var(--edge-pad); }
  .check:active,.new-done:active { scale:.94; transition-duration:65ms; }
  .done-box :global(svg) { animation:appear 160ms var(--ease-settle); }
  @container lists (min-width:1200px) { .items:not(.rows-layout) { grid-template-columns:repeat(auto-fill,minmax(290px,1fr)); } .slot { height:346px; } }
  @container lists (max-width:620px) {
    .new { flex-wrap:wrap; }
    .new .field { flex-basis:100%; }
    .items:not(.rows-layout) { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .slot { height:236px; }
  }
  @media(max-width:760px) {
    .mobile { display:flex; }
    .bar { height:56px; gap:6px; padding:0 12px; }
    .bar-units { display:none; }
    .menu-units { display:block; min-width:236px; padding:4px 4px 8px; }
    .menu-units:not(:has(*)) { display:none; }
    .body { --edge-pad:14px; padding-bottom:64px; }
    .add input { font-size:16px; }
  }
  @media(max-width:480px) {
    .layout-toggle { display:none; }
  }
</style>
