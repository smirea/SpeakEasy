<script lang="ts">
  import { tick, untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { goto } from "$app/navigation";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Check, ChevronRight, Ellipsis, Menu, Pencil, Plus, Trash } from "@whimsical-icons/lucide-svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import {
    defaultItemType,
    formatItemPrice,
    formatPlan,
    itemIcon,
    itemLead,
    itemMapUrl,
    itemTypeNames,
    itemTypes,
    listUnitKinds,
    sectionListItems,
    type ItemState,
    type ItemType,
    type List,
    type ListItem,
    type ListOrder,
  } from "@repo/shared";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import { popover } from "./popover.ts";
  import type { Room } from "./room.svelte.ts";
  import Cover from "./blocks/Cover.svelte";
  import { memberName, slim } from "./blocks/host.ts";
  import ChangeLog from "./ChangeLog.svelte";
  import CondensedPicker from "./CondensedPicker.svelte";
  import ItemIcon from "./ItemIcon.svelte";
  import ListTabs from "./ListTabs.svelte";
  import type { PickerOption } from "./SegmentedPicker.svelte";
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

  const states = {
    idea: { value: "", label: "Idea", title: "Keep as an idea" },
    backup: { value: "backup", label: "Backup", title: "Make this the backup" },
    pick: { value: "pick", label: "Pick", title: "Pick this one" },
  } satisfies Record<ItemState, PickerOption>;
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
  let items = $state<HTMLDivElement>(), width = $state(0);
  // A phone gives the picture the whole width, with the name, rating and price on it.
  const narrow = $derived(width > 0 && width <= 620);
  let held = $state.raw<ListOrder & { list: string; section?: string }>();
  const shown = $derived(current
    ? sectionListItems(current, room.user, held?.list === current.id ? held : undefined)
    : { needed: [], settled: [], suggested: [] });
  const foldKey = (section: string) => `list:${current?.id}:${section}`;
  const rows = $derived.by(() => {
    const { needed, settled, suggested } = shown;
    // Two stand beside each other in a wide pane. The last of an odd number takes both places.
    const row = (section: string) => (item: ListItem, i: number, all: ListItem[]) => ({ id: item.id, section, item, title: "", count: 0, alone: i === all.length - 1 && i % 2 === 0 });
    const group = (section: string, title: string, list: ListItem[]) => list.length ? [
      { id: section, section, item: undefined, title, count: list.length, alone: false },
      ...(room.folds.isOpen(foldKey(section), section !== "suggested") ? list.map(row(section)) : []),
    ] : [];
    return [
      ...(needed.length ? [...group("needed", "Your input still needed", needed), ...group("settled", "Voted or settled", settled)] : settled.map(row("settled"))),
      ...group("suggested", "Suggestions", suggested),
    ];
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

{#snippet check(item: ListItem, label: string, on: boolean, onclick: () => void)}
  <button type="button" role="checkbox" class="check" class:checked={on} aria-checked={on} aria-label={`${item.name}: ${label}`} {onclick}>
    <span>{label}</span>
    <span class="done-box" aria-hidden="true">{#if on}<Check size={11} strokeWidth={2.7}/>{/if}</span>
  </button>
{/snippet}

{#snippet entry(list: List, item: ListItem, pictures: boolean)}
  {@const map = itemMapUrl(item)}
  {@const prices = formatItemPrice(item, room.currency, room.rates)}
  {@const fresh = item.n > Math.max(since.all, since.looked[list.id] ?? 0) && item.author !== room.user}
  {@const chosen = item.state === "pick"}
  {@const done = !!(list.trackDone && item.done)}
  {@const facts = itemLead({ ...item, place: undefined }, room, memberName(room)).facts}
  {@const over = narrow && !!item.photo}
  <article id={"list-"+item.id} class="item" class:chosen class:done class:pictures={pictures && (!narrow || over)} class:slim={slim(item)} class:target={room.listTarget===item.id}
    {@attach feedback("ListItem", () => ({ name: item.name, state: item.state, ...(list.trackDone && { done }), votes: item.votes, source: item.source }))}>
    {#if pictures && (!narrow || over)}<div class="picture"><Cover {room} row={{ id: item.id, name: item.name, item, warnings: [] }} show={over ? "all" : "rating"}/></div>{/if}
    <div class="says">
      {#if !over}<div class="head">
        {#if fresh}<span class="fresh-dot" aria-label="New" title="Added since you last checked"></span>{/if}
        {#if pictures && narrow}<ItemIcon type={itemIcon(item).icon} size={16}/>{/if}<button class="name" onclick={()=>room.open(item)}>{item.name}</button>
        {#if prices.total || prices.perPerson}
          <span class="price"><b>{prices.total ?? prices.perPerson}</b>{#if !prices.total}{" "}each{:else if prices.perPerson}{" "}<small>{prices.perPerson} each</small>{/if}</span>
        {/if}
        {#if list.trackDone}{@render check(item, "done", done, () => toggleDone(item))}{/if}
      </div>{/if}
      <div class="facts">
        {#if over && fresh}<span class="recent">New</span>{/if}
        {#if (!pictures || (narrow && !over)) && item.rating !== undefined}<span><i>★</i> {item.rating}{#if item.reviews !== undefined}{" "}({item.reviews.toLocaleString()}){/if}</span>{/if}
        {#if map}<a href={map} target="_blank" rel="noopener noreferrer" aria-label={item.place ? `${item.place} in Google Maps` : `Open ${item.name} in Google Maps`}>{item.place ?? "Map"}</a>{/if}
        {#each facts as fact, i (i)}<span><UnitText {room} text={fact}/></span>{/each}
        {#if over && prices.total && prices.perPerson}<span>{prices.perPerson} each</span>{/if}
      </div>
      {#each item.plans ?? [] as plan (plan.id)}
        <button type="button" class="when" class:confirmed={plan.confirmed} onclick={()=>room.planning={ item: item.id, plan: plan.id }}
          aria-label={`${formatPlan(plan)}, ${plan.confirmed ? "confirmed" : "tentative"}. Change`}>{formatPlan(plan)}{plan.confirmed ? ", confirmed" : ", tentative"}</button>
      {/each}
      {#if item.note}<p class="note"><UnitText {room} text={item.note}/></p>
      {:else if item.summary}<p class="note summary">{item.summary}</p>{/if}
      <div class="foot">
        {#if item.type !== "task"}<VoteScale {room} {item}/>{:else if !list.trackDone || over}{@render check(item, "done", !!item.done, () => toggleDone(item))}{/if}
        {#if over && list.trackDone && item.type !== "task"}{@render check(item, "done", done, () => toggleDone(item))}{/if}
        {#if item.suggested}
          <div class="suggestion"><button onclick={()=>void room.updateLists([{ op: "keep-item", item: item.id }])}>Keep</button><button onclick={()=>void room.removeWithUndo({ op: "remove-item", item: item.id }, `Dismissed ${item.name}`)}>Dismiss</button></div>
        {:else if item.type !== "task"}<div class="choice">
          <CondensedPicker condensed={narrow} label={`Status of ${item.name}`} feedbackName="ItemStatePicker" value={item.state === "idea" ? "" : item.state}
            options={list.kind === "one" ? [states.idea, states.backup, states.pick] : [states.idea, states.pick]}
            onChoose={state => void room.setItemState(item, (state || "idea") as ItemState)}/>
        </div>{/if}
      </div>
    </div>
  </article>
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
        {@const pictures = list.items.some(item => item.photo)}
        <div class="list" id={"items-"+list.id} role="tabpanel" aria-label={list.name}
          {@attach feedback("List", () => ({ name: list.name, kind: list.kind, trackDone: !!list.trackDone, items: list.items.length }))}>
          {#if renaming === list.id}
            <form class="rename" onsubmit={e=>rename(e,list)}>
              <!-- svelte-ignore a11y_autofocus -->
              <input name="name" aria-label="List name" value={list.name} maxlength="60" required autofocus onblur={()=>renaming=""}/>
            </form>
          {/if}
            <div class="items" bind:this={items} bind:clientWidth={width}>
              {#each rows as row (row.id)}
                <div class="entry" class:title={!row.item} class:alone={row.alone} data-section={row.section} animate:flip={{ duration: slide }}>
                  {#if row.item}{@render entry(list, row.item, pictures)}{:else}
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
  .items { display:grid; gap:2px; grid-template-columns:minmax(0,1fr); }
  .entry { display:grid; min-width:0; }
  /* Pictures already tell rows apart. Words alone need a line. */
  .entry:has(.item:not(.pictures)) + .entry:has(.item:not(.pictures)) { border-top:1px solid var(--line); }

  .fold {
    display:flex; align-items:center; gap:6px; width:100%; padding:12px var(--edge-pad) 9px calc(var(--edge-pad) - 4px); color:var(--ink);
    font-size:17px; font-weight:640; letter-spacing:-.02em; line-height:1.3; text-align:left; transition:color 115ms;
  }
  .fold:hover { color:var(--accent); }
  .count { color:var(--muted); font-size:15px; font-weight:560; letter-spacing:0; }
  .turn { display:inline-flex; transition:transform 150ms var(--ease-out-fast); }
  .turn.unfolded { transform:rotate(90deg); }
  .item { position:relative; display:grid; grid-template-columns:minmax(0,1fr); min-width:0; scroll-margin:20px; }
  .item.pictures { grid-template-columns:clamp(200px,34%,300px) minmax(0,1fr); }
  .item.pictures.slim { grid-template-columns:72px minmax(0,1fr); }
  .item.slim .picture { min-height:0; }
  .item.chosen { --behind:color-mix(in srgb, var(--accent-soft) 50%, var(--surface)); background:var(--behind); }
  .item.target { box-shadow:inset 3px 0 0 var(--accent); }
  .item.done :is(.picture, .head, .facts, .note) { opacity:.6; }
  .item.done .name { text-decoration:line-through; text-decoration-color:color-mix(in srgb, var(--muted) 65%, transparent); }
  .picture { min-height:156px; }
  .says { display:flex; flex-direction:column; gap:3px; min-width:0; padding:10px 20px 10px 18px; font-size:13px; line-height:1.42; }
  .foot:not(:has(*)) { display:none; }
  .item:not(.pictures) .says { padding-inline:var(--edge-pad); }
  .head { display:flex; align-items:baseline; gap:4px 9px; }
  .head > :global(svg) { flex:none; align-self:center; color:var(--muted); }
  .fresh-dot { width:7px; height:7px; flex:none; align-self:center; border-radius:50%; background:var(--accent); }
  .name { flex:1; min-width:0; overflow-wrap:anywhere; color:var(--ink); font-size:17px; font-weight:630; letter-spacing:-.02em; line-height:1.28; }
  .name:hover { color:var(--accent); }
  .price { flex:none; color:var(--muted); text-align:end; font-variant-numeric:tabular-nums; }
  .price b { color:var(--ink); font-size:16px; font-weight:650; }
  .price small { display:block; font-size:12px; }
  .facts { display:flex; flex-wrap:wrap; column-gap:.32em; color:var(--dim); }
  .facts > :not(:last-child)::after { content:"\a0·"; display:inline-block; color:var(--muted); }
  .facts i { color:var(--accent); font-style:normal; }
  .facts .recent { color:var(--accent); font-weight:640; }
  .facts a { color:inherit; text-decoration:underline; text-decoration-color:color-mix(in srgb,currentColor 38%,transparent); text-underline-offset:3px; }
  .facts a:hover { color:var(--accent); }
  .when { align-self:flex-start; color:var(--dim); font-variant-numeric:tabular-nums; }
  .when.confirmed { color:var(--accent); }
  .when:hover { text-decoration:underline; }
  .note { color:var(--dim); overflow-wrap:anywhere; text-wrap:pretty; }
  .summary { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden; color:var(--muted); }
  .check {
    display:inline-flex; align-items:center; gap:6px; flex:none;
    padding:3px 6px; margin:-2px -6px 0 0; border-radius:7px;
    color:var(--muted); font-size:12px; font-weight:540; line-height:1.2;
    transition:color 120ms, background-color 120ms;
  }
  .check:hover { background:var(--soft); color:var(--ink); }
  .check.checked { color:var(--accent); }
  .done-box {
    display:inline-grid; place-items:center; width:15px; height:15px; flex:none;
    border-radius:4.5px; border:1.5px solid var(--edge); background:transparent; color:var(--accent-ink);
    transition:border-color 140ms, background-color 140ms, transform 160ms var(--ease-settle);
  }
  .check:hover .done-box, .new-done:hover .done-box { border-color:var(--muted); }
  .check.checked .done-box, .new-done.checked .done-box { border-color:var(--accent); background:var(--accent); }

  .suggestion { display:flex; gap:18px; margin-left:auto; padding-bottom:5px; font-size:13px; font-weight:560; }
  .suggestion button { color:var(--muted); }
  .suggestion button:first-child { color:var(--accent); }
  .suggestion button:hover { text-decoration:underline; }
  .num { font-variant-numeric:tabular-nums; }
  .foot { margin-top:auto; container-type:inline-size; display:flex; flex-wrap:wrap; align-items:flex-end; justify-content:space-between; gap:8px; padding-top:6px; }
  .choice { display:flex; flex:none; height:28px; margin-left:auto; }
  .choice > :global(.picker) { flex:none; border-radius:0; }

  .add {
    display:flex; align-items:center; gap:9px; padding:9px var(--edge-pad); color:var(--muted);
    border-bottom:1px solid transparent; transition:border-color 140ms, color 140ms;
  }
  .add:focus-within { border-bottom-color:var(--accent); color:var(--ink); }
  .add input { flex:1; min-width:0; padding:6px 0; border:0; outline:0; background:none; font-size:13.5px; color:var(--ink); }

  .log { padding-inline:var(--edge-pad); }
  .check:active,.new-done:active { scale:.94; transition-duration:65ms; }
  .done-box :global(svg) { animation:appear 160ms var(--ease-settle); }
  /* Two beside each other once each has room for its picture and everything about it. */
  @container lists (min-width:1080px) {
    .items { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .items > :is(.title, .alone, .add) { grid-column:1 / -1; }
    /* With the whole width, votes stand beside the words. */
    .alone .says:has(.foot > *) { display:grid; grid-template-columns:minmax(0,1fr) 520px; align-content:center; gap:3px 40px; }
    .alone .says > * { grid-column:1; justify-self:start; }
    .alone .head { justify-self:stretch; }
    .alone .foot { grid-area:1 / 2 / span 8; align-self:center; justify-self:stretch; margin:0; padding:0; }
  }
  @container lists (max-width:620px) {
    .new { flex-wrap:wrap; }
    .new .field { flex-basis:100%; }
    .item.pictures { grid-template-columns:minmax(0,1fr); }
    .picture { min-height:0; height:clamp(140px,40cqi,220px); }
    .says { gap:4px; padding:7px var(--edge-pad) 9px; }
    .name { font-size:16px; }
    .foot { flex-wrap:nowrap; align-items:center; gap:14px; padding-top:4px; }
    /* Its choices open over the votes, so nothing moves. */
    .choice { position:relative; z-index:3; width:74px; }
    .choice > :global(.picker) { position:absolute; inset:0 0 0 auto; width:max-content; max-width:none; background:var(--soft); }
    .choice > :global(.picker .active:not(.original)) { color:var(--accent); }
  }
  @media(max-width:760px) {
    .mobile { display:flex; }
    .bar { height:56px; gap:6px; padding:0 12px; }
    .bar-units { display:none; }
    .menu-units { display:block; min-width:236px; padding:4px 4px 8px; }
    .menu-units:not(:has(*)) { display:none; }
    .body { --edge-pad:14px; padding-bottom:64px; }
    .choice { height:34px; }
    .add input { font-size:16px; }
  }
</style>
