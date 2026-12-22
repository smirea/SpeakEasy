<script lang="ts">
  import { tick, untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { goto } from "$app/navigation";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Camera, Check, ChevronDown, ChevronRight, Ellipsis, Menu, Pencil, Plus, Trash } from "@whimsical-icons/lucide-svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import {
    formatItemPrice,
    itemMapUrl,
    listStatus,
    listUnitKinds,
    rankListItems,
    voteLabels,
    voteLevels,
    type ItemState,
    type LinkPreview,
    type List,
    type ListItem,
  } from "@repo/shared";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import { getCachedPreview, setCachedPreview } from "./cache.ts";
  import { startReorderDrag } from "./dragOrder.ts";
  import { popover } from "./popover.ts";
  import type { Room } from "./room.svelte.ts";
  import Avatar from "./Avatar.svelte";
  import CurrencyPicker from "./CurrencyPicker.svelte";
  import UnitPickers from "./UnitPickers.svelte";
  import UnitText from "./UnitText.svelte";

  let {
    room,
    drawer,
    menu,
    menuButton = $bindable(),
    show,
  }: {
    room: Room;
    drawer: boolean;
    menu: () => void;
    menuButton?: HTMLButtonElement;
    show: (item: ListItem) => void;
  } = $props();
  const isActive = useActive();

  const states: Record<ItemState, string> = { pick: "Pick", backup: "Backup", idea: "Idea" };
  const oneStates: readonly ItemState[] = ["pick", "backup", "idea"];
  const severalStates: readonly ItemState[] = ["pick", "idea"];
  const motion = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 170;
  // What was new when the view opened stays marked while the person reads it.
  const since = untrack(() => room.trip?.seen ?? 0);

  const lists = $derived(room.trip?.lists ?? []);
  const single = $derived(lists.length === 1 ? lists[0] : undefined);
  const units = $derived(listUnitKinds(lists));
  const priced = $derived(units.currency);
  const hasPickers = $derived(priced || units.distance || units.temperature);
  let open = $state("");
  let confirming = $state(false);
  let renaming = $state("");
  let creating = $state(false);
  let name = $state("");
  let kind = $state<List["kind"]>("several");
  let trackDone = $state(false);
  let drafts = $state<Record<string, string>>({});
  let adding = $state("");
  let failed = $state<Record<string, boolean>>({});
  let scroller = $state<HTMLDivElement>();
  let draggingList = $state(false);
  let listDragged: (() => boolean) | undefined;
  let announcement = $state("");
  let located = "";

  function stateChoices(list: List) {
    return list.kind === "one" ? oneStates : severalStates;
  }
  function toggle(id: string) {
    confirming = false;
    open = open === id ? "" : id;
  }
  function isOpen(list: List) {
    return room.folds.isOpen("list:" + list.id, true);
  }
  function fold(list: List) {
    const next = !isOpen(list);
    room.folds.set("list:" + list.id, next, true);
    // A link into a list opens it, so folding that list leaves the link. Otherwise the next reload would open it again.
    if (!next && (room.listTarget === list.id || list.items.some(item => item.id === room.listTarget)))
      void goto(room.listsPath(), { replace: true, reset: false });
  }
  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    if (await room.updateLists([{ op: "add-list", name, kind, ...(trackDone && { trackDone: true }) }])) {
      name = "";
      trackDone = false;
      creating = false;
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
    let item: Record<string, unknown> = { name: text.slice(0, 120) };
    if (/^https?:\/\/\S+$/i.test(text) && URL.canParse(text) && text.length <= 2048) {
      const normalized = new URL(text);
      normalized.hash = "";
      const hit = getCachedPreview(normalized.href);
      const preview = hit.hit
        ? hit.value
        : await room
            .call<LinkPreview | null>(`preview?url=${encodeURIComponent(normalized.href)}`, undefined, "GET", "default")
            .then(result => {
              setCachedPreview(normalized.href, result);
              return result;
            })
            .catch(() => null);
      const photo = preview?.image && /^https?:\/\//i.test(preview.image) && preview.image.length <= 2048 ? preview.image : undefined;
      item = { name: (preview?.title.trim() || new URL(text).hostname.replace(/^www\./, "")).slice(0, 120), href: text, photo };
    }
    if (await room.updateLists([{ op: "add-item", list: list.id, ...item }])) drafts[list.id] = "";
    adding = "";
  }
  function setState(item: ListItem, state: ItemState) {
    open = "";
    if (state !== item.state) void room.setItemState(item, state);
  }
  function toggleDone(item: ListItem) {
    void room.setItemDone(item, !item.done);
  }
  function removeItem(item: ListItem) {
    if (!confirming) return void (confirming = true);
    open = "";
    void room.updateLists([{ op: "remove-item", item: item.id }]);
  }
  function moveList(list: List, to: number) {
    const moved = room.moveList(list.id, to);
    if (moved) announcement = `${list.name} moved to position ${moved.position} of ${moved.total}`;
  }
  async function moveListByKey(e: KeyboardEvent & { currentTarget: HTMLButtonElement }, list: List, bareArrows = false) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    if (!bareArrows && !e.altKey) return;
    if (bareArrows && (e.ctrlKey || e.metaKey || e.shiftKey)) return;
    e.preventDefault();
    const button = e.currentTarget;
    moveList(list, lists.indexOf(list) + (e.key === "ArrowUp" ? -1 : 1));
    await tick();
    button.focus();
    button.scrollIntoView({ block: "nearest" });
  }
  function beginListDrag(e: PointerEvent & { currentTarget: HTMLElement }, list: List) {
    if (lists.length < 2 || renaming === list.id || !scroller) return;
    const section = e.currentTarget.closest("section.list") as HTMLElement | null;
    if (!section) return;
    listDragged = startReorderDrag(e, {
      row: section,
      scroller,
      grip: ".drag-handle",
      ignore: ".anchor, input, a",
      onStart: () => { open = ""; },
      drop: to => {
        draggingList = true;
        moveList(list, to);
        void tick().then(() => (draggingList = false));
      },
    });
  }

  $effect(() => {
    if (isActive() && room.newItems.length && room.connected) room.seeLists();
  });
  whenActive(document, "visibilitychange", () => room.seeLists());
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
  // Bring the list or item a link names into view, once.
  $effect(() => {
    const target = room.listTarget;
    if (!target || !room.trip) return void (located = "");
    if (located === target) return;
    const list = room.trip.lists.find(entry => entry.id === target || entry.items.some(item => item.id === target));
    if (!list) return;
    located = target;
    untrack(() => room.folds.set("list:" + list.id, true, true));
    void tick().then(() => document.getElementById("list-" + target)
      ?.scrollIntoView({ block: "nearest", behavior: motion ? "smooth" : "auto" }));
  });
</script>

{#snippet heading(list: List, only: boolean)}
  {@const status = listStatus(list)}
  <!-- The pick is the first row below, so its name only helps while the list is folded. -->
  {@const named = status.settled && (only || !status.picked || !isOpen(list))}
  {@const sortable = !only && renaming !== list.id && lists.length > 1}
  <!-- Keyboard reordering lives on the drag-handle and fold buttons; the heading provides a wider mouse drag target. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="heading" class:only class:sortable onpointerdown={sortable ? e => beginListDrag(e, list) : undefined}>
    {#if renaming === list.id}
      <form class="grow" onsubmit={e=>rename(e,list)}>
        <!-- svelte-ignore a11y_autofocus -->
        <input class="field" name="name" aria-label="List name" value={list.name} maxlength="60" required autofocus
          onblur={()=>renaming=""}/>
      </form>
    {:else}
      <div class="heading-main">
        {#if only}
          <h1 class="display truncate">{list.name}</h1>
        {:else}
          <button class="fold" aria-expanded={isOpen(list)} aria-controls={"items-"+list.id}
            aria-keyshortcuts={lists.length > 1 ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
            onkeydown={lists.length > 1 ? e => moveListByKey(e, list) : undefined}
            onclick={e => { if (e.detail && listDragged?.()) return; fold(list); }}>
            <span class="chevron" aria-hidden="true"><ChevronRight size={15}/></span><h2 class="display">{list.name}</h2>
          </button>
        {/if}
        <span class="status" class:settled={named} title={list.kind === "one" ? "Picks one" : "Picks several"}>
          <span class="mode">{list.kind === "one" ? "Pick one" : "Pick several"}</span>
          <span aria-hidden="true">·</span>
          {#if named}<Check size={12}/>{/if}<span class="truncate num">{named ? status.text : list.items.length}</span>
        </span>
      </div>
      <div class="heading-actions">
        <div class="anchor">
          <button class="icon tiny quiet" aria-label={"Options for " + list.name} aria-haspopup="menu" aria-expanded={open===list.id}
            onclick={()=>toggle(list.id)}><Ellipsis size={17}/></button>
          {#if open === list.id}
            <button class="away" aria-label="Close menu" onclick={()=>open=""}></button>
            <div {@attach popover} out:finishGesture class="popover options" role="menu"
              {@attach feedback("ListOptions", () => ({ kind: list.kind, trackDone: !!list.trackDone, items: list.items.length }))}>
              {#each [["one", "Pick one"], ["several", "Pick several"]] as const as [value, label]}
                <button class="menu-item" role="menuitemradio" aria-checked={list.kind===value}
                  onclick={()=>{open="";if (list.kind!==value) void room.updateLists([{ op: "edit-list", list: list.id, kind: value }]);}}>
                  <span class="grow">{label}</span>{#if list.kind===value}<Check size={15}/>{/if}
                </button>
              {/each}
              <hr/>
              <button class="menu-item" role="menuitemcheckbox" aria-checked={!!list.trackDone}
                onclick={()=>{open="";void room.updateLists([{ op: "edit-list", list: list.id, trackDone: !list.trackDone }]);}}>
                <span class="grow">Mark as done</span>{#if list.trackDone}<Check size={15}/>{/if}
              </button>
              <hr/>
              <button class="menu-item" role="menuitem" onclick={()=>{open="";renaming=list.id;}}><Pencil size={15}/>Rename</button>
              <button class="menu-item danger" role="menuitem"
                onclick={()=>{
                  // A list people filled in takes a second tap to delete.
                  if (list.items.length && !confirming) return void (confirming = true);
                  open = "";
                  void room.updateLists([{ op: "remove-list", list: list.id }]);
                }}>
                <Trash size={15}/>{confirming ? `Delete with its ${list.items.length} item${list.items.length === 1 ? "" : "s"}?` : "Delete list"}
              </button>
            </div>
          {/if}
        </div>
        {#if !only && lists.length > 1}
          <button type="button" class="drag-handle" aria-label={`Reorder ${list.name}`}
            title="Drag to reorder · ↑ or ↓" aria-keyshortcuts="ArrowUp ArrowDown Alt+ArrowUp Alt+ArrowDown"
            onkeydown={e => moveListByKey(e, list, true)}>
            <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true">
              <circle cx="3.5" cy="3.5" r="1.25"/><circle cx="8.5" cy="3.5" r="1.25"/>
              <circle cx="3.5" cy="8" r="1.25"/><circle cx="8.5" cy="8" r="1.25"/>
              <circle cx="3.5" cy="12.5" r="1.25"/><circle cx="8.5" cy="12.5" r="1.25"/>
            </svg>
          </button>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

<div class="view" {@attach feedback(undefined, () => ({ lists: lists.length, currency: room.currency, target: room.listTarget }))}>
  <header class="bar" {@attach feedback("ListsHeader", () => ({ lists: lists.length, priced, currency: room.currency }))}>
    <button bind:this={menuButton} class="icon mobile" aria-label="Open sidebar" aria-expanded={drawer} onclick={menu}>
      <Menu size={21}/>{#if room.unread}<i></i>{/if}
    </button>
    {#if single}{@render heading(single, true)}{:else}<h1 class="display grow">Lists</h1>{/if}
    {#if hasPickers}
      <div class="bar-units">
        {#if priced}<CurrencyPicker {room}/>{/if}
        {#if units.distance || units.temperature}<UnitPickers {room} showDistance={units.distance} showTemperature={units.temperature}/>{/if}
      </div>
    {/if}
    <button class="new-btn" aria-label="New list" aria-expanded={creating || !lists.length} disabled={!lists.length} onclick={()=>creating=!creating}>
      <Plus size={15}/><span>New list</span>
    </button>
  </header>
  <div class="body" bind:this={scroller}>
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
          <button type="button" role="checkbox" class="new-done" class:checked={trackDone} aria-checked={trackDone}
            onclick={()=>trackDone=!trackDone}>
            <span>Mark as done</span>
            <span class="done-box" aria-hidden="true">{#if trackDone}<Check size={11} strokeWidth={2.7}/>{/if}</span>
          </button>
          <button class="btn primary" disabled={!name.trim()}>Add list</button>
        </form>
      {/if}
      <div class="list-stack">
      {#each lists as list (list.id)}
        {@const choices = stateChoices(list)}
        {@const photos = list.items.some(item => item.photo && !failed[item.photo])}
        <section id={"list-"+list.id} class="list" class:target={room.listTarget===list.id} aria-label={list.name}
          animate:flip={{ duration: draggingList ? 0 : motion }}
          {@attach feedback("List", () => ({ name: list.name, kind: list.kind, trackDone: !!list.trackDone, items: list.items.length, open: isOpen(list) }))}>
          {#if !single}{@render heading(list, false)}{/if}
          {#if single || isOpen(list)}
            <div class="items" id={"items-"+list.id}>
              {#each rankListItems(list) as item (item.id)}
                {@const map = itemMapUrl(item)}
                {@const prices = formatItemPrice(item, room.currency, room.rates)}
                {@const mine = item.votes[room.user]}
                {@const fresh = item.n > since && item.author !== room.user}
                {@const externalOnly = !item.source && !!item.href}
                {@const chosen = item.state === "pick"}
                {@const done = !!(list.trackDone && item.done)}
                <article id={"list-"+item.id} class="item" class:chosen class:done
                  class:plain={!photos} class:target={room.listTarget===item.id}
                  animate:flip={{ duration: motion }}
                  {@attach feedback("ListItem", () => ({ name: item.name, state: item.state, ...(list.trackDone && { done }), votes: item.votes, source: item.source }))}>
                  {#if item.photo && !failed[item.photo]}
                    <a class="media" href={externalOnly ? item.href : room.listsPath(item.id)}
                      target={externalOnly ? "_blank" : undefined}
                      rel={externalOnly ? "noopener noreferrer" : undefined}
                      aria-label={item.source ? `Show source for ${item.name}` : item.href ? `Open ${item.name}` : item.name}
                      onclick={e=>{ if (!externalOnly) { e.preventDefault(); show(item); } }}>
                      <img class="photo" src={room.base + "/preview-image?url=" + encodeURIComponent(item.photo)} alt={item.name} loading="lazy"
                        onerror={()=>failed[item.photo!]=true}/>
                    </a>
                  {:else if photos}
                    <span class="media blank" aria-hidden="true"><Camera size={22}/></span>
                  {/if}
                  <div class="head">
                    <div class="title-line">
                      {#if fresh}<span class="fresh-dot" aria-label="New" title="Added since you last checked"></span>{/if}
                      <a class="name" href={externalOnly ? item.href : room.listsPath(item.id)}
                        target={externalOnly ? "_blank" : undefined}
                        rel={externalOnly ? "noopener noreferrer" : undefined}
                        title={item.source ? "Show where this came from" : undefined}
                        onclick={e=>{ if (!externalOnly) { e.preventDefault(); show(item); } }}>{item.name}</a>
                    </div>
                    <div class="head-end">
                      {#if prices.total || prices.perPerson}
                        <div class="prices">
                          {#if prices.total && prices.perPerson}
                            <span class="price-main">{prices.total}</span>
                            <span class="price-sub">{prices.perPerson} / person</span>
                          {:else if prices.total}
                            <span class="price-main">{prices.total}</span>
                            <span class="price-sub">total</span>
                          {:else}
                            <span class="price-main">{prices.perPerson}</span>
                            <span class="price-sub">/ person</span>
                          {/if}
                        </div>
                      {/if}
                      {#if list.trackDone}
                        <button type="button" role="checkbox" class="done-toggle" class:checked={done}
                          aria-checked={done}
                          aria-label={done ? `Mark ${item.name} not done` : `Mark ${item.name} done`}
                          onclick={()=>toggleDone(item)}>
                          <span>done</span>
                          <span class="done-box" aria-hidden="true">{#if done}<Check size={11} strokeWidth={2.7}/>{/if}</span>
                        </button>
                      {/if}
                    </div>
                    {#if item.rating !== undefined || map}
                      <div class="meta">
                        {#if item.rating !== undefined}
                          <span class="rating"><span class="star" aria-hidden="true">★</span> <span class="num">{item.rating}</span>{#if item.reviews !== undefined}<span class="reviews num">({item.reviews.toLocaleString()})</span>{/if}</span>
                        {/if}
                        {#if map}
                          <a class="map-link" href={map} target="_blank" rel="noopener noreferrer"
                            aria-label={item.place ? `${item.place} in Google Maps` : `Open ${item.name} in Google Maps`}>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
                            <span>{item.place ?? "Map"}</span>
                          </a>
                        {/if}
                      </div>
                    {/if}
                  </div>
                  {#if item.extras?.length}
                    <div class="facts">
                      {#each item.extras as [label, value]}
                        <span class="fact">{#if label}<span class="fact-label">{label}</span>{" "}{/if}<UnitText {room} text={value}/></span>
                      {/each}
                    </div>
                  {/if}
                  {#if item.note}<p class="note"><UnitText {room} text={item.note}/></p>{/if}
                  <div class="foot">
                    <div class="votes" role="group" aria-label={"Your vote on " + item.name}>
                      {#each voteLevels as level}
                        {@const voters = Object.keys(item.votes).filter(id => item.votes[id] === level).map(id => room.member(id))}
                        <button class="vote {level}" class:mine={mine===level} class:voted={voters.length > 0 && mine !== level}
                          aria-pressed={mine===level}
                          aria-label={voteLabels[level] + (voters.length ? ": " + voters.map(voter => voter.name).join(", ") : "")}
                          title={voters.map(voter => voter.name).join(", ") || undefined}
                          onclick={()=>room.vote(item, mine===level ? null : level)}>
                          {voteLabels[level]}{#each voters as voter (voter.id)}<Avatar {room} member={voter} size={18}/>{/each}
                        </button>
                      {/each}
                    </div>
                    <div class="anchor">
                      <button class="state {item.state}" class:chosen aria-label={`Status of ${item.name}: ${states[item.state]}`}
                        aria-haspopup="menu" aria-expanded={open===item.id} onclick={()=>toggle(item.id)}>
                        {#if chosen}<Check size={13}/>{/if}{states[item.state]}<ChevronDown size={13}/>
                      </button>
                      {#if open === item.id}
                        <button class="away" aria-label="Close menu" onclick={()=>open=""}></button>
                        <div {@attach popover} out:finishGesture class="popover options" role="menu"
                          {@attach feedback("ItemOptions", () => ({ state: item.state, kind: list.kind }))}>
                          {#each choices as state (state)}
                            <button class="menu-item" role="menuitemradio" aria-checked={item.state===state} onclick={()=>setState(item, state)}>
                              <span class="grow">{states[state]}</span>{#if item.state===state}<Check size={15}/>{/if}
                            </button>
                          {/each}
                          <hr/>
                          <button class="menu-item danger" role="menuitem" onclick={()=>removeItem(item)}>
                            <Trash size={15}/>{confirming ? "Remove with its votes?" : "Remove"}
                          </button>
                        </div>
                      {/if}
                    </div>
                  </div>
                </article>
              {/each}
              <form class="add" onsubmit={e=>add(e,list)}>
                <Plus size={15}/>
                <input aria-label={"Add to " + list.name} placeholder="Add an idea or paste a link…" maxlength="2048" disabled={adding===list.id}
                  bind:value={drafts[list.id]}/>
              </form>
            </div>
          {/if}
        </section>
      {/each}
      </div>
    </div>
  </div>
  <span class="sr-only" role="status">{announcement}</span>
</div>

<style>
  .view { display:flex; flex-direction:column; flex:1; min-height:0; }
  .bar { display:flex; align-items:center; gap:12px; min-height:var(--header); flex:none; padding:0 24px 0 28px; border-bottom:1px solid var(--line); }
  .bar-units { display:inline-flex; align-items:center; flex:none; gap:6px; }
  .display { font-family:var(--display); font-weight:500; letter-spacing:-.025em; line-height:1.15; }
  .bar h1 { font-size:21px; }
  .body { flex:1; overflow:auto; overscroll-behavior:contain; padding:28px clamp(18px,4vw,44px) 84px; container-type:inline-size; }
  .sheet { max-width:860px; margin-inline:auto; }

  .new-btn {
    display:inline-flex; align-items:center; gap:6px; flex:none; padding:6px 11px; border-radius:9px;
    color:var(--dim); font-size:13px; font-weight:550;
  }
  .new-btn:hover:not(:disabled) { background:var(--soft); color:var(--ink); }

  .heading { display:flex; align-items:flex-end; justify-content:space-between; gap:12px; min-width:0; }
  .heading.only { flex:1; align-items:center; }
  .heading.sortable { user-select:none; -webkit-user-select:none; }
  .heading-main { display:flex; align-items:baseline; flex-wrap:wrap; gap:4px 12px; min-width:0; flex:1; }
  .heading.only .heading-main { align-items:center; gap:10px; }
  .heading-actions { display:flex; align-items:center; gap:2px; flex:none; }
  .drag-handle {
    display:inline-flex; align-items:center; justify-content:center; flex:none;
    width:26px; height:26px; border-radius:7px; color:var(--muted);
    opacity:.65; cursor:grab; touch-action:none; -webkit-touch-callout:none;
    transition:opacity 115ms, color 115ms, background-color 115ms;
  }
  .heading:hover .drag-handle, .drag-handle:focus-visible { opacity:1; }
  .drag-handle:hover { color:var(--ink); background:var(--hover); }
  .fold { display:inline-flex; align-items:center; gap:8px; min-width:0; padding:2px 6px 2px 0; margin-left:-2px; border-radius:8px; color:var(--ink); }
  .fold:hover { color:var(--accent); }
  .chevron { display:inline-flex; color:var(--muted); transition:transform 160ms var(--ease-out-fast); }
  .fold[aria-expanded="true"] .chevron { transform:rotate(90deg); }
  .list h2 { min-width:0; font-size:22px; overflow-wrap:anywhere; }
  .status { display:inline-flex; align-items:center; gap:5px; min-width:0; color:var(--muted); font-size:12px; font-weight:480; }
  .status .mode { font-size:10.5px; font-weight:620; letter-spacing:.09em; text-transform:uppercase; white-space:nowrap; opacity:.82; }
  .status :global(svg) { flex:none; }
  .status.settled { color:var(--accent); }
  .status.settled .mode { color:var(--muted); }
  .quiet { color:var(--muted); opacity:.7; }
  .heading:hover .quiet, .quiet:focus-visible, .quiet[aria-expanded="true"] { opacity:1; }

  .anchor { position:relative; flex:none; }
  .away { position:fixed; inset:0; z-index:10; cursor:default; }
  .options { right:0; top:calc(100% + 4px); min-width:172px; }
  .options:popover-open { right:anchor(right); top:calc(anchor(bottom) + 4px); position-try-fallbacks:flip-block; }

  .mobile { display:none; position:relative; }
  .mobile i { position:absolute; top:5px; right:3px; width:9px; height:9px; border-radius:50%; background:var(--accent); border:1px solid var(--surface); }

  .new { display:flex; align-items:center; gap:8px; margin-bottom:28px; padding-bottom:20px; border-bottom:1px solid var(--line); animation:reveal 150ms var(--ease-out-fast); }
  .new .field { flex:1; }
  .kinds { display:flex; flex:none; padding:3px; border-radius:10px; background:var(--soft); }
  .kinds button { padding:6px 10px; border-radius:7px; color:var(--dim); font-size:12.5px; font-weight:550; }
  .kinds [aria-checked="true"] { background:var(--surface); color:var(--ink); box-shadow:var(--border-shadow); }
  .new-done {
    display:inline-flex; align-items:center; gap:7px; flex:none; padding:7px 10px; border-radius:10px;
    background:var(--soft); color:var(--dim); font-size:12.5px; font-weight:550;
    transition:color 120ms, background-color 120ms;
  }
  .new-done:hover,.new-done.checked { color:var(--ink); }

  .list + .list { margin-top:48px; }
  .list:global([data-dragging]) {
    position:relative; z-index:2; background:var(--surface); border-radius:14px;
    box-shadow:0 0 0 16px var(--surface), 0 0 0 17px var(--line), var(--shadow);
    cursor:grabbing; user-select:none; -webkit-user-select:none;
  }
  .list:global([data-dragging]) .drag-handle, .list:global([data-dragging]) .fold { cursor:grabbing; }
  .list.target > .heading h2 { color:var(--accent); }
  .items { display:flex; flex-direction:column; gap:28px; margin-top:22px; }

  .item {
    position:relative; display:grid; grid-template-columns:200px minmax(0,1fr); grid-template-rows:auto auto auto 1fr;
    grid-template-areas:"media head" "media facts" "media note" "media foot"; column-gap:20px;
  }
  /* Margins, not a row gap: an item without facts or a note would keep the gaps around its empty rows. */
  .facts, .note { margin:7px 0 0; }
  .item.plain { grid-template-columns:minmax(0,1fr); grid-template-areas:"head" "facts" "note" "foot"; }
  .item.chosen, .item.target { margin:-12px -14px; padding:12px 14px; border-radius:16px; }
  .item.chosen { background:color-mix(in srgb, var(--accent-soft) 50%, transparent); }
  .item.target { box-shadow:inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 55%, transparent); }
  .item.done > :not(.foot) { opacity:.6; }
  .item.done .name { text-decoration:line-through; text-decoration-color:color-mix(in srgb, var(--muted) 65%, transparent); }

  .media { grid-area:media; position:relative; min-height:150px; border-radius:10px; overflow:hidden; background:var(--soft); display:block; }
  .media.blank { display:grid; place-items:center; color:color-mix(in srgb, var(--muted) 55%, transparent); background:color-mix(in srgb, var(--soft) 65%, transparent); }
  .photo {
    position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block;
    transition:transform 260ms var(--ease-out-fast);
  }
  .media:hover .photo { transform:scale(1.035); }

  .head { grid-area:head; display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:baseline; gap:4px 16px; }
  .title-line { display:flex; align-items:center; gap:7px; min-width:0; }
  .fresh-dot { width:6px; height:6px; flex:none; border-radius:50%; background:var(--accent); }
  .name {
    min-width:0; overflow-wrap:anywhere; color:var(--ink); font-size:16px; font-weight:600;
    letter-spacing:-.018em; line-height:1.3; text-decoration:none;
  }
  .name:hover { color:var(--accent); }

  .head-end { grid-area:1 / 2 / span 2; display:flex; align-items:flex-start; gap:12px; }
  .prices { display:flex; flex-direction:column; align-items:flex-end; font-variant-numeric:tabular-nums; line-height:1.3; }
  .price-main { font-size:15.5px; font-weight:630; color:var(--ink); white-space:nowrap; }
  .price-sub { font-size:11.5px; color:var(--muted); white-space:nowrap; }
  .done-toggle {
    display:inline-flex; align-items:center; gap:6px; flex:none;
    padding:3px 6px; margin:-2px -6px 0 0; border-radius:7px;
    color:var(--muted); font-size:12px; font-weight:540; line-height:1.2;
    transition:color 120ms, background-color 120ms;
  }
  .done-toggle:hover { background:var(--soft); color:var(--ink); }
  .done-toggle.checked { color:var(--accent); }
  .done-box {
    display:inline-grid; place-items:center; width:15px; height:15px; flex:none;
    border-radius:4.5px; border:1.5px solid var(--edge); background:transparent; color:var(--accent-ink);
    transition:border-color 140ms, background-color 140ms, transform 160ms var(--ease-settle);
  }
  .done-toggle:hover .done-box, .new-done:hover .done-box { border-color:var(--muted); }
  .done-toggle.checked .done-box, .new-done.checked .done-box { border-color:var(--accent); background:var(--accent); }

  .meta { grid-column:1; display:flex; flex-wrap:wrap; align-items:center; gap:4px 14px; color:var(--dim); font-size:13px; }
  .rating { display:inline-flex; align-items:center; gap:3px; }
  .star { color:var(--accent); }
  .num { font-variant-numeric:tabular-nums; }
  .reviews { color:var(--muted); margin-left:2px; }
  .map-link {
    display:inline-flex; align-items:center; gap:4px; color:var(--dim); text-decoration:none;
    transition:color 115ms;
  }
  .map-link:hover { color:var(--accent); }

  .facts { grid-area:facts; display:flex; flex-wrap:wrap; gap:2px 16px; color:var(--dim); font-size:12.5px; line-height:1.45; }
  .fact-label { color:var(--muted); }
  .note { grid-area:note; color:var(--muted); font-size:13px; line-height:1.45; overflow-wrap:anywhere; text-wrap:pretty; }

  .foot { grid-area:foot; display:flex; flex-wrap:wrap; align-items:flex-end; justify-content:space-between; gap:8px; padding-top:10px; }
  .votes { display:flex; flex-wrap:wrap; align-items:center; gap:5px; }
  .vote, .state {
    display:inline-flex; align-items:center; gap:5px; height:28px; padding:0 11px; border-radius:999px;
    color:var(--muted); font-size:12px; font-weight:560;
  }
  .vote { box-shadow:inset 0 0 0 1px var(--line); }
  .vote:hover { background:var(--soft); color:var(--ink); }
  .vote.voted { background:var(--soft); color:var(--ink); }
  .vote.mine { background:var(--accent-soft); color:var(--accent); box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent); }
  .vote.no.mine { background:color-mix(in srgb, var(--danger) 14%, transparent); color:var(--danger); box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--danger) 35%, transparent); }
  .vote :global(.avatar) { margin-right:-3px; border-radius:50%; }

  .state { margin-right:-8px; padding:0 8px; }
  .state:hover, .state[aria-expanded="true"] { background:var(--soft); color:var(--ink); }
  .state.backup { color:var(--ink); }
  .state.chosen { color:var(--accent); }

  .add {
    display:flex; align-items:center; gap:8px; padding:6px 2px; color:var(--muted);
    border-bottom:1px solid transparent; transition:border-color 140ms, color 140ms;
  }
  .add:focus-within { border-bottom-color:var(--accent); color:var(--ink); }
  .add input { flex:1; min-width:0; padding:6px 0; border:0; outline:0; background:none; font-size:13.5px; color:var(--ink); }

  @media(prefers-reduced-motion:no-preference) {
    .list-stack:has(:global([data-dragging])) .list:not(:global([data-dragging])) { transition:translate 170ms var(--ease-settle); }
    .list:global([data-dragging]) { scale:1.008; }
    .vote:active,.state:active,.done-toggle:active,.new-done:active { scale:.94; transition-duration:65ms; }
    .done-box :global(svg) { animation:appear 160ms var(--ease-settle); }
    .vote :global(.avatar) { animation:appear 170ms var(--ease-settle); }
  }
  @media(hover:none) { .drag-handle { opacity:.65; } }
  @container (max-width: 620px) {
    .new { flex-wrap:wrap; }
    .new .field { flex-basis:100%; }
    .item { grid-template-columns:104px minmax(0,1fr); grid-template-areas:"media head" "facts facts" "note note" "foot foot"; column-gap:13px; }
    .facts, .note { margin-top:9px; }
    .foot { padding-top:12px; }
    .item:not(.plain) { grid-template-rows:auto; }
    .media { min-height:88px; }
    .head { column-gap:0; align-content:start; }
    .head-end { display:contents; }
    .done-toggle { grid-area:1 / 2; margin-left:8px; }
    .heading:not(.only) { align-items:flex-start; }
    .list h2 { font-size:20px; }
    .prices { flex-flow:row wrap; align-items:baseline; gap:0 5px; grid-column:1 / -1; }
    .meta { grid-column:1 / -1; }
    /* Five votes fill a phone's width, so the status shares whichever line the last one lands on. */
    .foot { justify-content:flex-start; gap:6px 4px; }
    .votes { display:contents; }
    .vote { padding:0 9px; }
    .foot > .anchor { margin-left:auto; }
  }
  @media(max-width:760px) {
    .mobile { display:flex; }
    .bar { flex-wrap:wrap; gap:8px; padding:8px 12px; }
    .bar-units { flex-basis:100%; order:3; flex-wrap:wrap; }
    .body { padding:18px 14px 64px; }
    .list:global([data-dragging]) { box-shadow:0 0 0 10px var(--surface), 0 0 0 11px var(--line), var(--shadow); }
    .new-btn span { display:none; }
    .new-btn { padding:8px; }
    .new { flex-wrap:wrap; }
    .new .field { flex-basis:100%; }
    .vote, .state { height:34px; }
    .add input { font-size:16px; }
  }
  @media(max-width:720px) {
    .drag-handle { width:36px; height:36px; }
  }
</style>
