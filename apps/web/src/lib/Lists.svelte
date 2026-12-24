<script lang="ts">
  import { tick, untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { goto } from "$app/navigation";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Check, ChevronRight, Ellipsis, Menu, Pencil, Plus, Trash } from "@whimsical-icons/lucide-svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import {
    defaultItemType,
    formatPlan,
    itemIcon,
    itemLead,
    itemTypeNames,
    itemTypes,
    listUnitKinds,
    sectionListItems,
    sectionTitles,
    type ItemType,
    type List,
    type ListItem,
    type ListOrder,
  } from "@repo/shared";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import { popover } from "./popover.ts";
  import type { Room } from "./room.svelte.ts";
  import Actions from "./blocks/Actions.svelte";
  import Card from "./blocks/Card.svelte";
  import Facts from "./blocks/Facts.svelte";
  import { memberName } from "./blocks/host.ts";
  import ChangeLog from "./ChangeLog.svelte";
  import ItemIcon from "./ItemIcon.svelte";
  import ListTabs from "./ListTabs.svelte";
  import UnitPickers from "./UnitPickers.svelte";
  import UnitText from "./UnitText.svelte";
  import VoteScale from "./VoteScale.svelte";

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

  const motion = 170;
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
  // Voting moves an item right away. Any other change waits until the pointer leaves the list, so nothing moves out from under a click. A finger never
  // hovers, so after a touch the order holds until the next one lands elsewhere.
  let items = $state<HTMLDivElement>();
  let held = $state.raw<ListOrder & { list: string; section?: string }>();
  const shown = $derived(current
    ? sectionListItems(current, room.user, held?.list === current.id ? held : undefined)
    : { needed: [], settled: [], suggested: [] });
  const foldKey = (section: string) => `list:${current?.id}:${section}`;
  // Photos make a wall of cards. Whatever has none, or is a task, is a line below them.
  const pictured = (item: ListItem) => !!item.photo && item.type !== "task";
  const rows = $derived.by(() => {
    const { needed, settled, suggested } = shown;
    const titles = current ? sectionTitles(current) : undefined;
    const lines = (section: string, list: ListItem[]) => [...list.filter(pictured), ...list.filter(item => !pictured(item))].map(item => ({ id: item.id, section, item, title: "", count: 0 }));
    const group = (section: string, title: string, list: ListItem[]) => list.length ? [
      { id: section, section, item: undefined, title, count: list.length },
      ...(room.folds.isOpen(foldKey(section), section !== "suggested") ? lines(section, list) : []),
    ] : [];
    return [
      ...(needed.length ? [...group("needed", titles!.needed, needed), ...group("settled", titles!.settled, settled)] : lines("settled", settled)),
      ...group("suggested", "Suggestions", suggested),
    ];
  });
  let width = $state(0);
  const beside = $derived.by(() => {
    // Two short sections share one row of cards where they fit, so one card never stretches into a banner.
    const both = [...shown.needed, ...shown.settled];
    return !!shown.needed.length && !!shown.settled.length && both.length * (width >= 1200 ? 292 : 252) + 56 <= width && both.every(pictured)
      && room.folds.isOpen(foldKey("needed"), true) && room.folds.isOpen(foldKey("settled"), true) ? both.length : 0;
  });
  // A voted item can travel the whole list, so longer trips get a little more time.
  const slide = (distance: number) => Math.min(280, motion + distance * 0.15);
  whenActive(document, "pointerover", e => {
    const target = e.target as Element;
    if (!items?.contains(target)) return void (held = undefined);
    const section = target.closest<HTMLElement>("[data-section]")?.dataset.section ?? held?.section;
    // Entering the other section keeps the order on screen, so taking a vote back there doesn't send the item up.
    if (!current || (held?.list === current.id && held.section === section)) return;
    const ids = (list: ListItem[]) => list.map(item => item.id);
    held = { list: current.id, section, needed: ids(shown.needed), settled: ids(shown.settled) };
  });
  // Leaving the window enters no other element.
  whenActive(document, "pointerout", e => {
    if (!e.relatedTarget && e.pointerType !== "touch") held = undefined;
  });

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
    const section = untrack(() => (["needed", "suggested"] as const).find(name => shown[name].some(item => item.id === target)) ?? "settled");
    untrack(() => room.folds.set(foldKey(section), true, section !== "suggested"));
    void tick().then(() => document.getElementById("list-" + target)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  });
</script>

{#snippet entry(list: List, item: ListItem)}
  {@const fresh = item.n > Math.max(since.all, since.looked[list.id] ?? 0) && item.author !== room.user}
  {@const tracked = item.type === "task" || !!list.trackDone}
  {@const suggestion = {
    keep: () => void room.updateLists([{ op: "keep-item", item: item.id }]),
    dismiss: () => void room.removeWithUndo({ op: "remove-item", item: item.id }, `Dismissed ${item.name}`),
  }}
  {#if pictured(item)}
    <div id={"list-"+item.id} class="slot" class:target={room.listTarget===item.id}>
      <Card {room} row={{ id: item.id, name: item.name, item, note: item.note, warnings: [] }} tag={fresh ? "New" : undefined} {suggestion}
        done={tracked ? { on: !!item.done, toggle: () => toggleDone(item) } : undefined}/>
    </div>
  {:else}
    {@const lead = itemLead(item, room, memberName(room))}
    {@const done = tracked && !!item.done}
    <article id={"list-"+item.id} class="item" class:chosen={item.state === "pick"} class:done class:target={room.listTarget===item.id}
      {@attach feedback("ListItem", () => ({ name: item.name, state: item.state, ...(tracked && { done }), votes: item.votes, source: item.source }))}>
      {#if tracked}<button type="button" role="checkbox" class="check" class:checked={done} aria-checked={done} aria-label={`${item.name}: done`} title={done ? "Done" : "Mark as done"} onclick={() => toggleDone(item)}>
        <span class="done-box" aria-hidden="true">{#if done}<Check size={13} strokeWidth={2.7}/>{/if}</span>
      </button>{:else}<span class="type"><ItemIcon type={itemIcon(item).icon} size={17}/></span>{/if}
      <div class="says">
        <div class="line">
          {#if fresh}<span class="fresh-dot" aria-label="New" title="Added since you last checked"></span>{/if}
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
      {#if item.type !== "task"}<div class="foot"><div class="votes"><VoteScale {room} {item}/></div><Actions {room} {item} {suggestion}/></div>{/if}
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
            <div class="items" class:beside={!!beside} style:--across={beside || undefined} bind:this={items} bind:clientWidth={width}>
              {#each rows as row (row.id)}
                <div class="entry" class:picture={!!row.item && pictured(row.item)} style:--span={row.item ? undefined : row.count} data-section={row.section} animate:flip={{ duration: slide }}>
                  {#if row.item}{@render entry(list, row.item)}{:else}
                    {@const usual = row.section !== "suggested"}
                    {@const unfolded = room.folds.isOpen(foldKey(row.section), usual)}
                    <h2><button class="fold" aria-expanded={unfolded} onclick={()=>room.folds.set(foldKey(row.section), !unfolded, usual)}
                      {@attach feedback("ListSection", () => ({ section: row.section, count: row.count, open: unfolded }))}>
                      <span class="turn" class:unfolded><ChevronRight size={17}/></span>{row.title}<span class="count num">{row.count}</span>
                    </button></h2>
                  {/if}
                </div>
              {/each}
              <form class="add" onsubmit={e=>add(e,list)}>
                <Plus size={15}/>
                <input aria-label={"Add to " + list.name} placeholder="Add an idea or paste a link…" maxlength="2048" disabled={adding===list.id}
                  bind:value={drafts[list.id]}/>
              </form>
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
  /* Scroll anchoring would follow a voted item down the list. */
  .body { flex:1; overflow:auto; overflow-anchor:none; overscroll-behavior:contain; --edge-pad:28px; padding-bottom:84px; container:lists / inline-size; }
  .new-btn { width:28px; height:28px; color:var(--muted); }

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
  /* The last row of cards fills up, so none stands beside a hole. */
  .items { display:flex; flex-wrap:wrap; gap:2px; padding-inline:var(--edge-pad); }
  .items > * { flex:1 0 100%; min-width:0; }
  /* Words keep the whole width, so the shade of a chosen one reaches both edges. */
  .items > :not(.picture) { flex-basis:calc(100% + 2 * var(--edge-pad)); margin-inline:calc(-1 * var(--edge-pad)); }
  .items > .picture { flex:1 1 250px; }
  /* Two sections beside each other: their titles in one line, their cards in the next. */
  .beside { display:grid; grid-template-columns:repeat(var(--across),minmax(0,1fr)); }
  .beside > * { grid-column:1/-1; }
  .beside > .picture:not([data-section="suggested"]) { grid-column:auto; grid-row:2; }
  .beside > :is([data-section="needed"],[data-section="settled"]):not(.picture) { grid-column:span var(--span); grid-row:1; }
  .slot { position:relative; height:304px; scroll-margin:20px; }
  .slot.target::after { content:""; position:absolute; inset:0; border:3px solid var(--accent); pointer-events:none; }
  /* Words alone need a line between them. */
  .entry:has(.item) + .entry:has(.item) { border-top:1px solid var(--line); }

  .fold {
    display:flex; align-items:center; gap:6px; width:100%; padding:12px var(--edge-pad) 9px calc(var(--edge-pad) - 4px); color:var(--ink);
    font-size:17px; font-weight:640; letter-spacing:-.02em; line-height:1.3; text-align:left; transition:color 115ms;
  }
  .fold:hover { color:var(--accent); }
  .count { color:var(--muted); font-size:15px; font-weight:560; letter-spacing:0; }
  .turn { display:inline-flex; transition:transform 150ms var(--ease-out-fast); }
  .turn.unfolded { transform:rotate(90deg); }
  .item { position:relative; display:flex; align-items:flex-start; gap:0 12px; min-width:0; padding:7px var(--edge-pad); scroll-margin:20px; }
  .item.chosen { --behind:color-mix(in srgb, var(--accent-soft) 50%, var(--surface)); background:var(--behind); }
  .item.target { box-shadow:inset 3px 0 0 var(--accent); }
  .item.done .says { opacity:.6; }
  .item.done .name { text-decoration:line-through; text-decoration-color:color-mix(in srgb, var(--muted) 65%, transparent); }
  .type { flex:none; width:19px; padding-top:4px; color:var(--muted); line-height:0; }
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
  .foot { display:flex; flex:none; align-items:center; gap:14px; }
  .votes { width:250px; container-type:inline-size; }
  .foot > :global(.actions) { justify-content:flex-end; min-width:172px; color:var(--dim); }

  .add {
    display:flex; align-items:center; gap:9px; padding:9px var(--edge-pad); color:var(--muted);
    border-bottom:1px solid transparent; transition:border-color 140ms, color 140ms;
  }
  .add:focus-within { border-bottom-color:var(--accent); color:var(--ink); }
  .add input { flex:1; min-width:0; padding:6px 0; border:0; outline:0; background:none; font-size:13.5px; color:var(--ink); }

  .log { padding-inline:var(--edge-pad); }
  .check:active,.new-done:active { scale:.94; transition-duration:65ms; }
  .done-box :global(svg) { animation:appear 160ms var(--ease-settle); }
  @container lists (min-width:761px) { .items > .picture { max-width:460px; } }
  @container lists (min-width:1200px) { .items > .picture { flex-basis:290px; } .slot { height:346px; } }
  @container lists (max-width:620px) {
    .new { flex-wrap:wrap; }
    .new .field { flex-basis:100%; }
    .items > .picture { flex-basis:43.5%; }
    .slot { height:236px; }
    .item:has(.foot) { flex-wrap:wrap; }
    .foot { flex:1 0 100%; justify-content:space-between; padding-left:31px; }
    .votes { flex:1; width:auto; max-width:230px; }
    .foot > :global(.actions) { min-width:0; }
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
</style>
