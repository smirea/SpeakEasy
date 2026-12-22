<script lang="ts">
  import { tick, untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { goto } from "$app/navigation";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Camera, Check, ChevronRight, Ellipsis, Menu, Pencil, Plus, Trash } from "@whimsical-icons/lucide-svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import {
    formatItemPrice,
    itemMapUrl,
    listStatus,
    listUnitKinds,
    rankListItems,
    type ItemState,
    type LinkPreview,
    type List,
    type ListItem,
  } from "@repo/shared";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import { getCachedPreview, setCachedPreview } from "./cache.ts";
  import { popover } from "./popover.ts";
  import type { Room } from "./room.svelte.ts";
  import CondensedPicker from "./CondensedPicker.svelte";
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
    show,
  }: {
    room: Room;
    drawer: boolean;
    menu: () => void;
    menuButton?: HTMLButtonElement;
    show: (item: ListItem) => void;
  } = $props();
  const isActive = useActive();

  const states = {
    idea: { value: "", label: "Idea", title: "Keep as an idea" },
    backup: { value: "backup", label: "Backup", title: "Make this the backup" },
    pick: { value: "pick", label: "Pick", title: "Pick this one" },
  } satisfies Record<ItemState, PickerOption>;
  const motion = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 170;
  // What was new when the view opened stays marked while the person reads it.
  const since = untrack(() => ({ all: room.trip?.seen ?? 0, looked: room.listsLooked }));

  const lists = $derived(room.trip?.lists ?? []);
  const current = $derived(room.list);
  const units = $derived(listUnitKinds(lists));
  let open = $state("");
  let confirming = $state(false);
  let removing = $state("");
  let renaming = $state("");
  let creating = $state(false);
  let name = $state("");
  let kind = $state<List["kind"]>("several");
  let trackDone = $state(false);
  let drafts = $state<Record<string, string>>({});
  let adding = $state("");
  let failed = $state<Record<string, boolean>>({});
  let located = "";
  // Items this person hasn't voted on come first, led by the ones others already did. Picked and done ones are settled.
  const live = $derived.by(() => {
    const ranked = current ? rankListItems(current) : [];
    const waiting = (item: ListItem) => !item.votes[room.user] && item.state !== "pick" && !(current?.trackDone && item.done);
    const needed = ranked.filter(waiting);
    const discussed = (item: ListItem) => Object.keys(item.votes).length > 0;
    return {
      needed: [...needed.filter(discussed), ...needed.filter(item => !discussed(item))],
      settled: ranked.filter(item => !waiting(item)),
    };
  });
  // Any other change waits until the pointer leaves the list, so nothing moves out from under a click. A finger never
  // hovers, so after a touch the order holds until the next one lands elsewhere.
  let items = $state<HTMLDivElement>();
  let held = $state.raw<{ list: string; section?: string; needed: string[]; settled: string[] }>();
  const shown = $derived.by(() => {
    if (!held || held.list !== current?.id) return live;
    const all = new Map([...live.needed, ...live.settled].map(item => [item.id, item]));
    const kept = (ids: string[]) => ids.flatMap(id => all.get(id) ?? []);
    // Voting is the one thing that moves an item right away: out of the top section, to the top of the one below.
    const needed = kept(held.needed).filter(item => !item.votes[room.user]);
    const settled = kept(held.settled);
    const placed = new Set([...needed, ...settled]);
    return {
      needed: [...needed, ...live.needed.filter(item => !placed.has(item))],
      settled: [...live.settled.filter(item => !placed.has(item)), ...settled],
    };
  });
  const foldKey = (section: string) => `list:${current?.id}:${section}`;
  const rows = $derived.by(() => {
    const { needed, settled } = shown;
    const row = (section: string) => (item: ListItem) => ({ id: item.id, section, item, title: "", count: 0 });
    if (!needed.length) return settled.map(row("settled"));
    const group = (section: string, title: string, list: ListItem[]) => [
      { id: section, section, item: undefined, title, count: list.length },
      ...(room.folds.isOpen(foldKey(section), true) ? list.map(row(section)) : []),
    ];
    return [
      ...group("needed", "Your input still needed", needed),
      ...(settled.length ? group("settled", "Voted or settled", settled) : []),
    ];
  });
  // A voted item can travel the whole list, so longer trips get a little more time.
  const slide = (distance: number) => motion && Math.min(280, motion + distance * 0.15);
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
    const added = await room.updateLists([{ op: "add-list", name, kind, ...(trackDone && { trackDone: true }) }]);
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
  function toggleDone(item: ListItem) {
    void room.setItemDone(item, !item.done);
  }
  function removeItem(item: ListItem) {
    if (removing !== item.id) return void (removing = item.id);
    removing = "";
    void room.updateLists([{ op: "remove-item", item: item.id }]);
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
      else if (removing) { e.preventDefault(); removing = ""; }
    },
    { when: () => !!open || !!renaming || !!removing },
  );
  // Safari doesn't focus a tapped button, so its blur can't take back the question.
  whenActive(
    document,
    "pointerdown",
    e => { if (!(e.target as Element).closest(".remove.sure")) removing = ""; },
    { when: () => !!removing },
  );
  // Bring the item a link names into view, once.
  $effect(() => {
    const target = room.listItem?.id ?? "";
    if (!target || located === target) return void (located = target);
    located = target;
    const section = untrack(() => shown.needed.some(item => item.id === target) ? "needed" : "settled");
    untrack(() => room.folds.set(foldKey(section), true, true));
    void tick().then(() => document.getElementById("list-" + target)
      ?.scrollIntoView({ block: "nearest", behavior: motion ? "smooth" : "auto" }));
  });
</script>

{#snippet check(item: ListItem, label: string, on: boolean, onclick: () => void)}
  <button type="button" role="checkbox" class="check" class:checked={on} aria-checked={on} aria-label={`${item.name}: ${label}`} {onclick}>
    <span>{label}</span>
    <span class="done-box" aria-hidden="true">{#if on}<Check size={11} strokeWidth={2.7}/>{/if}</span>
  </button>
{/snippet}

{#snippet entry(list: List, item: ListItem, photos: boolean)}
  {@const map = itemMapUrl(item)}
  {@const prices = formatItemPrice(item, room.currency, room.rates)}
  {@const fresh = item.n > Math.max(since.all, since.looked[list.id] ?? 0) && item.author !== room.user}
  {@const externalOnly = !item.source && !!item.href}
  {@const chosen = item.state === "pick"}
  {@const done = !!(list.trackDone && item.done)}
  <article id={"list-"+item.id} class="item" class:chosen class:done
    class:plain={!photos} class:target={room.listTarget===item.id}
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
          {@render check(item, "done", done, () => toggleDone(item))}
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
      <VoteScale {room} {item}/>
      <div class="choice" class:chosen>
        <CondensedPicker label={`Status of ${item.name}`} feedbackName="ItemStatePicker" value={item.state === "idea" ? "" : item.state}
          options={list.kind === "one" ? [states.idea, states.backup, states.pick] : [states.idea, states.pick]}
          onChoose={state => void room.setItemState(item, (state || "idea") as ItemState)}/>
      </div>
    </div>
    <button type="button" class="remove" class:sure={removing===item.id}
      aria-label={removing===item.id ? `Remove ${item.name} with its votes?` : `Remove ${item.name}`}
      title={removing===item.id ? undefined : "Remove"}
      onclick={()=>removeItem(item)} onblur={()=>{if (removing===item.id) removing="";}}
      onpointerleave={e=>{if (e.pointerType!=="touch" && removing===item.id) removing="";}}>
      <Trash size={14}/>{#if removing===item.id}<span>Remove?</span>{/if}
    </button>
  </article>
{/snippet}

{#snippet summary(list: List)}
  {@const status = listStatus(list)}
  <div class="summary" {@attach feedback("ListSummary", () => ({ kind: list.kind, status: status.text }))}>
    {#if renaming === list.id}
      <form class="grow" onsubmit={e=>rename(e,list)}>
        <!-- svelte-ignore a11y_autofocus -->
        <input class="field" name="name" aria-label="List name" value={list.name} maxlength="60" required autofocus
          onblur={()=>renaming=""}/>
      </form>
    {:else}
      <span class="status" class:settled={status.settled}>
        <span class="mode">{list.kind === "one" ? "Pick one" : "Pick several"}</span>
        <span aria-hidden="true">·</span>
        {#if status.settled}<Check size={12}/>{/if}<span class="truncate num">{status.settled ? status.text : `${list.items.length} option${list.items.length === 1 ? "" : "s"}`}</span>
      </span>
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
                void goto(room.listsPath(), { replace: true, reset: false });
              }}>
              <Trash size={15}/>{confirming ? `Delete with its ${list.items.length} item${list.items.length === 1 ? "" : "s"}?` : "Delete list"}
            </button>
          </div>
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
    <h1 class={lists.length ? "sr-only" : "display"}>Lists</h1>
    {#if current}
      <ListTabs {room} {lists} {current} {choose}/>
      <button class="icon new-btn" aria-label="New list" title="New list" aria-expanded={creating} onclick={()=>creating=!creating}>
        <Plus size={17}/>
      </button>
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
        {@const photos = list.items.some(item => item.photo && !failed[item.photo])}
        <div class="list" id={"items-"+list.id} role="tabpanel" aria-label={list.name}
          {@attach feedback("List", () => ({ name: list.name, kind: list.kind, trackDone: !!list.trackDone, items: list.items.length }))}>
          {@render summary(list)}
            <div class="items" bind:this={items}>
              {#each rows as row (row.id)}
                <div class="entry" data-section={row.section} animate:flip={{ duration: slide }}>
                  {#if row.item}{@render entry(list, row.item, photos)}{:else}
                    {@const unfolded = room.folds.isOpen(foldKey(row.section), true)}
                    <h2><button class="fold" aria-expanded={unfolded} onclick={()=>room.folds.set(foldKey(row.section), !unfolded, true)}
                      {@attach feedback("ListSection", () => ({ section: row.section, count: row.count, open: unfolded }))}>
                      <span class="turn" class:unfolded><ChevronRight size={13}/></span>{row.title}<span class="count num">{row.count}</span>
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
  .body { flex:1; overflow:auto; overflow-anchor:none; overscroll-behavior:contain; padding:28px clamp(18px,4vw,44px) 84px; container-type:inline-size; }
  .sheet { max-width:860px; margin-inline:auto; }

  .new-btn { width:28px; height:28px; color:var(--muted); }

  .summary { display:flex; align-items:center; justify-content:space-between; gap:12px; min-width:0; min-height:28px; }
  .status { display:inline-flex; align-items:center; gap:5px; min-width:0; color:var(--muted); font-size:12px; font-weight:480; }
  .status .mode { font-size:10.5px; font-weight:620; letter-spacing:.09em; text-transform:uppercase; white-space:nowrap; opacity:.82; }
  .status.settled { color:var(--accent); }
  .status.settled .mode { color:var(--muted); }
  .quiet { color:var(--muted); }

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

  .list { animation:reveal 150ms var(--ease-out-fast); }
  .items { display:flex; flex-direction:column; gap:28px; margin-top:14px; }

  .fold {
    display:flex; align-items:center; gap:6px; padding:5px 6px; margin:-5px 0 -5px -8px; border-radius:7px; color:var(--muted);
    font-size:10.5px; font-weight:620; letter-spacing:.09em; line-height:1.4; text-transform:uppercase; transition:color 115ms;
  }
  .fold:hover { color:var(--ink); }
  .count { color:var(--ink); font-size:12px; letter-spacing:0; }
  .turn { display:inline-flex; transition:transform 150ms var(--ease-out-fast); }
  .turn.unfolded { transform:rotate(90deg); }
  /* A heading sits closer to its items than items do to each other. */
  .entry:has(> h2) { margin-bottom:-5px; }
  .entry[data-section="settled"]:has(> h2):not(:first-child) { padding-top:20px; border-top:1px solid var(--line); }

  .item {
    --pad-x:0px; --pad-y:0px; position:relative; display:grid; grid-template-columns:200px minmax(0,1fr); grid-template-rows:auto auto auto 1fr;
    grid-template-areas:"media head" "media facts" "media note" "media foot"; column-gap:20px;
  }
  /* Margins, not a row gap: an item without facts or a note would keep the gaps around its empty rows. */
  .facts, .note { margin:7px 0 0; }
  .item.plain { grid-template-columns:minmax(0,1fr); grid-template-areas:"head" "facts" "note" "foot"; }
  .item.chosen, .item.target { --pad-x:14px; --pad-y:12px; margin:-12px -14px; padding:12px 14px; border-radius:16px; }
  .item.chosen { --behind:color-mix(in srgb, var(--accent-soft) 50%, var(--surface)); background:var(--behind); }
  .item.target { box-shadow:inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 55%, transparent); }
  .item.done > :not(.foot, .remove) { opacity:.6; }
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
  /* As wide as the longest closed value. Open, it slides over the vote scale instead of pushing it. */
  .choice { position:relative; z-index:2; display:flex; justify-content:flex-end; flex:none; width:66px; height:28px; margin-right:-9px; }
  .choice > :global(.picker) { flex:none; border-radius:7px; }
  .choice.chosen :global(.active) { color:var(--accent); }

  .remove {
    position:absolute; z-index:1; top:calc(var(--pad-y) + var(--y)); left:calc(var(--pad-x) + var(--x)); --x:8px; --y:8px;
    display:inline-flex; align-items:center; justify-content:center; gap:6px; min-width:26px; height:26px; padding:0 6px; border-radius:7px;
    background:color-mix(in srgb, var(--surface) 88%, transparent); color:var(--dim); font-size:12px; font-weight:560; white-space:nowrap;
    opacity:0; pointer-events:none; transition:opacity 120ms, color 120ms, background-color 120ms;
  }
  /* Without a photo, the name makes room for it. */
  .plain .remove { --x:-6px; --y:-3px; }
  .plain .title-line { transition:translate 140ms var(--ease-out-fast); }
  .plain:is(:hover, :has(.remove:focus-visible)) .title-line { translate:22px; }
  .item:hover .remove, .remove:focus-visible, .remove.sure { opacity:1; pointer-events:auto; }
  .remove:hover { background:var(--surface); color:var(--danger); }
  .remove.sure { background:var(--danger); color:var(--surface); }

  .add {
    display:flex; align-items:center; gap:8px; padding:6px 2px; color:var(--muted);
    border-bottom:1px solid transparent; transition:border-color 140ms, color 140ms;
  }
  .add:focus-within { border-bottom-color:var(--accent); color:var(--ink); }
  .add input { flex:1; min-width:0; padding:6px 0; border:0; outline:0; background:none; font-size:13.5px; color:var(--ink); }

  @media(prefers-reduced-motion:no-preference) {
    .check:active,.remove:active,.new-done:active { scale:.94; transition-duration:65ms; }
    .done-box :global(svg) { animation:appear 160ms var(--ease-settle); }
  }
  @media(hover:none) {
    .remove { opacity:.75; pointer-events:auto; }
    .plain .title-line { padding-left:22px; }
    .plain:is(:hover, :has(.remove:focus-visible)) .title-line { translate:none; }
  }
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
    .head .check { grid-area:1 / 2; margin-left:8px; }
    .prices { flex-flow:row wrap; align-items:baseline; gap:0 5px; grid-column:1 / -1; }
    .meta { grid-column:1 / -1; }
  }
  @media(max-width:760px) {
    .mobile { display:flex; }
    .bar { height:56px; gap:6px; padding:0 12px; }
    .bar-units { max-width:calc(100% - 76px); }
    .body { padding:18px 14px 64px; }
    .new { flex-wrap:wrap; }
    .new .field { flex-basis:100%; }
    .choice { height:34px; }
    .add input { font-size:16px; }
  }
</style>
