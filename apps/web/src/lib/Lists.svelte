<script lang="ts">
  import { tick, untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Check, ChevronDown, Ellipsis, ExternalLink, Menu, Pencil, Plus, Trash } from "@whimsical-icons/lucide-svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import {
    convert,
    formatPrice,
    listStatus,
    voteLevels,
    type ItemState,
    type LinkPreview,
    type List,
    type ListItem,
  } from "@repo/shared";
  import { cached, remember } from "./api.ts";
  import { popover } from "./popover.ts";
  import type { Room } from "./room.svelte.ts";
  import Avatar from "./Avatar.svelte";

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

  const levels = { must: "Must", want: "Want", willing: "Willing", no: "No" };
  const states = { idea: "Idea", pick: "Pick", backup: "Backup", done: "Done" };
  const weight = { must: 3, want: 2, willing: 1, no: -1 };
  const motion = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 170;
  const foldKey = untrack(() => "lists-folded:" + room.space.id);
  // What was new when the view opened stays marked while the person reads it.
  const since = untrack(() => room.trip?.seen ?? 0);

  const lists = $derived(room.trip?.lists ?? []);
  const single = $derived(lists.length === 1 ? lists[0] : undefined);
  const currencies = $derived(Object.keys(room.rates?.rates ?? {}).sort());
  let folded = $state<Record<string, boolean>>(cached(foldKey) ?? {});
  let open = $state("");
  let confirming = $state(false);
  let renaming = $state("");
  let creating = $state(false);
  let name = $state("");
  let kind = $state<List["kind"]>("several");
  let drafts = $state<Record<string, string>>({});
  let adding = $state("");
  let failed = $state<Record<string, boolean>>({});
  let located = "";

  // Winners first, then the ideas people want most.
  function ranked(list: List) {
    const group = (item: ListItem) =>
      item.state === "pick" || (item.state === "done" && list.kind === "one") ? 0 : item.state === "backup" ? 1 : item.state === "idea" ? 2 : 3;
    const score = (item: ListItem) => Object.values(item.votes).reduce((sum, level) => sum + weight[level], 0);
    return list.items.toSorted((a, b) => group(a) - group(b) || score(b) - score(a) || a.n - b.n);
  }
  function price(item: ListItem) {
    const shown = convert(item.price!, item.currency, room.currency, room.rates);
    return formatPrice(shown.amount, shown.currency);
  }
  function where(item: ListItem) {
    const query = item.lat !== undefined && item.lng !== undefined ? `${item.lat},${item.lng}` : item.place;
    return query && "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query);
  }
  function toggle(id: string) {
    confirming = false;
    open = open === id ? "" : id;
  }
  function fold(list: List, next = !folded[list.id]) {
    folded = { ...folded, [list.id]: next };
    remember(foldKey, folded);
  }
  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    if (await room.updateLists([{ op: "add-list", name, kind }])) {
      name = "";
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
      const preview = await room.call<LinkPreview | null>("preview", { url: text }).catch(() => null);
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

  $effect(() => {
    if (room.newItems.length && room.connected) room.seeLists();
  });
  // Bring the list or item a link names into view, once.
  $effect(() => {
    const target = room.listTarget;
    if (!target || !room.trip) return void (located = "");
    if (located === target) return;
    const list = room.trip.lists.find(entry => entry.id === target || entry.items.some(item => item.id === target));
    if (!list) return;
    located = target;
    if (untrack(() => folded[list.id])) fold(list, false);
    void tick().then(() => document.getElementById("list-" + target)
      ?.scrollIntoView({ block: "nearest", behavior: motion ? "smooth" : "auto" }));
  });
</script>

<svelte:document onvisibilitychange={()=>room.seeLists()} onkeydown={e=>{
  if (e.defaultPrevented || e.key !== "Escape") return;
  if (open) { e.preventDefault(); open = ""; }
  else if (renaming) { e.preventDefault(); renaming = ""; }
}}/>

{#snippet heading(list: List, only: boolean)}
  {@const status = listStatus(list)}
  <div class="heading" class:only>
    {#if renaming === list.id}
      <form class="grow" onsubmit={e=>rename(e,list)}>
        <!-- svelte-ignore a11y_autofocus -->
        <input class="field" name="name" aria-label="List name" value={list.name} maxlength="60" required autofocus
          onblur={()=>renaming=""}/>
      </form>
    {:else}
      {#if only}
        <h1 class="truncate">{list.name}</h1>
      {:else}
        <button class="fold" aria-expanded={!folded[list.id]} aria-controls={"items-"+list.id} onclick={()=>fold(list)}>
          <ChevronDown size={16}/><h2 class="truncate">{list.name}</h2>
        </button>
      {/if}
      <span class="status" class:settled={status.settled} title={list.kind === "one" ? "Picks one" : "Picks several"}>
        {#if status.settled}<Check size={13}/>{/if}<span class="truncate">{status.text}</span>
      </span>
      <div class="anchor">
        <button class="icon tiny" aria-label={"Options for " + list.name} aria-haspopup="menu" aria-expanded={open===list.id}
          onclick={()=>toggle(list.id)}><Ellipsis size={17}/></button>
        {#if open === list.id}
          <button class="away" aria-label="Close menu" onclick={()=>open=""}></button>
          <div {@attach popover} out:finishGesture class="popover options" role="menu"
            {@attach feedback("ListOptions", () => ({ kind: list.kind, items: list.items.length }))}>
            {#each [["one", "Pick one"], ["several", "Pick several"]] as const as [value, label]}
              <button class="menu-item" role="menuitemradio" aria-checked={list.kind===value}
                onclick={()=>{open="";if (list.kind!==value) void room.updateLists([{ op: "edit-list", list: list.id, kind: value }]);}}>
                <span class="grow">{label}</span>{#if list.kind===value}<Check size={15}/>{/if}
              </button>
            {/each}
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
    {/if}
  </div>
{/snippet}

<div class="view" {@attach feedback(undefined, () => ({ lists: lists.length, currency: room.currency, target: room.listTarget }))}>
  <header class="bar">
    <button bind:this={menuButton} class="icon mobile" aria-label="Open sidebar" aria-expanded={drawer} onclick={menu}>
      <Menu size={21}/>{#if room.unread}<i></i>{/if}
    </button>
    {#if single}{@render heading(single, true)}{:else}<h1 class="grow">Lists</h1>{/if}
    {#if currencies.length}
      <select class="currency" aria-label="Currency" title="Show every price in this currency" value={room.currency}
        onchange={({ currentTarget: select })=>room.updatePreferences({ currency: select.value }).catch(error=>{
          select.value = room.currency;
          room.report(error);
        })}>
        <option value="">As listed</option>
        {#each currencies as code}<option>{code}</option>{/each}
      </select>
    {/if}
    <button class="btn" aria-label="New list" aria-expanded={creating || !lists.length} disabled={!lists.length} onclick={()=>creating=!creating}>
      <Plus size={15}/><span>New list</span>
    </button>
  </header>
  <div class="body">
    {#if creating || !lists.length}
      <form class="new" onsubmit={create} {@attach feedback("NewList", () => ({ kind }))}>
        <!-- svelte-ignore a11y_autofocus -->
        <input class="field" aria-label="List name" placeholder="Where to stay, things to do…" maxlength="60" bind:value={name} autofocus/>
        <div class="kinds" role="radiogroup" aria-label="How many to pick">
          {#each [["one", "Pick one"], ["several", "Pick several"]] as const as [value, label]}
            <button type="button" role="radio" aria-checked={kind===value} onclick={()=>kind=value}>{label}</button>
          {/each}
        </div>
        <button class="btn primary" disabled={!name.trim()}>Add list</button>
      </form>
    {/if}
    {#each lists as list (list.id)}
      <section id={"list-"+list.id} class="list" class:target={room.listTarget===list.id} aria-label={list.name}
        {@attach feedback("List", () => ({ name: list.name, kind: list.kind, items: list.items.length, folded: !!folded[list.id] }))}>
        {#if !single}{@render heading(list, false)}{/if}
        {#if single || !folded[list.id]}
          <div class="items" id={"items-"+list.id}>
            {#each ranked(list) as item (item.id)}
              {@const map = where(item)}
              {@const mine = item.votes[room.user]}
              <article id={"list-"+item.id} class="item {item.state}" class:target={room.listTarget===item.id}
                class:fresh={item.n > since && item.author !== room.user} animate:flip={{ duration: motion }}
                {@attach feedback("ListItem", () => ({ name: item.name, state: item.state, votes: item.votes, source: item.source }))}>
                {#if item.photo && !failed[item.photo]}
                  <img class="photo" src={room.base + "/preview-image?url=" + encodeURIComponent(item.photo)} alt="" loading="lazy"
                    onerror={()=>failed[item.photo!]=true}/>
                {/if}
                <div class="details">
                  <div class="title">
                    <a class="name" href={room.listsPath(item.id)} title={item.source ? "Show where this came from" : undefined}
                      onclick={e=>{e.preventDefault();show(item);}}>{item.name}</a>
                    {#if item.href}
                      <a class="icon tiny" href={item.href} target="_blank" rel="noopener noreferrer" aria-label={"Open the link for " + item.name}><ExternalLink size={14}/></a>
                    {/if}
                    <div class="grow"></div>
                    <div class="anchor">
                      <button class="state" aria-label={`${states[item.state]}. Change the state of ${item.name}`} aria-haspopup="menu"
                        aria-expanded={open===item.id} onclick={()=>toggle(item.id)}>{states[item.state]}<ChevronDown size={12}/></button>
                      {#if open === item.id}
                        <button class="away" aria-label="Close menu" onclick={()=>open=""}></button>
                        <div {@attach popover} out:finishGesture class="popover options" role="menu"
                          {@attach feedback("ItemState", () => ({ state: item.state, kind: list.kind }))}>
                          {#each ["idea", "pick", "backup", "done"] as const as state}
                            {#if state !== "backup" || list.kind === "one"}
                              <button class="menu-item" role="menuitemradio" aria-checked={item.state===state} onclick={()=>setState(item,state)}>
                                <span class="grow">{states[state]}</span>{#if item.state===state}<Check size={15}/>{/if}
                              </button>
                            {/if}
                          {/each}
                          <hr/>
                          <button class="menu-item danger" role="menuitem"
                            onclick={()=>{open="";void room.updateLists([{ op: "remove-item", item: item.id }]);}}><Trash size={15}/>Remove</button>
                        </div>
                      {/if}
                    </div>
                  </div>
                  {#if item.rating !== undefined || item.price !== undefined || map}
                    <div class="meta">
                      {#if item.rating !== undefined}<span>★ {item.rating}{#if item.reviews !== undefined}&nbsp;({item.reviews.toLocaleString()}){/if}</span>{/if}
                      {#if item.price !== undefined}<span>{price(item)}</span>{/if}
                      {#if map}
                        <a href={map} target="_blank" rel="noopener noreferrer" aria-label={`${item.place ?? item.name} in Google Maps`}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>{item.place ?? "Map"}
                        </a>
                      {/if}
                    </div>
                  {/if}
                  {#if item.extras?.length}
                    <ul class="extras">{#each item.extras as [label, value]}<li>{label ? label + ": " : ""}{value}</li>{/each}</ul>
                  {/if}
                  {#if item.note}<p class="note">{item.note}</p>{/if}
                  <div class="votes" role="group" aria-label={"Your vote on " + item.name}>
                    {#each voteLevels as level}
                      {@const voters = Object.keys(item.votes).filter(id => item.votes[id] === level).map(id => room.member(id))}
                      <button class="vote {level}" class:mine={mine===level} aria-pressed={mine===level}
                        aria-label={levels[level] + (voters.length ? ": " + voters.map(voter => voter.name).join(", ") : "")}
                        title={voters.map(voter => voter.name).join(", ") || undefined}
                        onclick={()=>room.vote(item, mine===level ? null : level)}>
                        {levels[level]}{#each voters as voter (voter.id)}<Avatar {room} member={voter} size={16}/>{/each}
                      </button>
                    {/each}
                  </div>
                </div>
              </article>
            {/each}
            <form class="add" onsubmit={e=>add(e,list)}>
              <Plus size={15}/>
              <input aria-label={"Add to " + list.name} placeholder="Add a name or paste a link" maxlength="2048" disabled={adding===list.id}
                bind:value={drafts[list.id]}/>
            </form>
          </div>
        {/if}
      </section>
    {/each}
  </div>
</div>

<style>
  .view { display:flex; flex-direction:column; flex:1; min-height:0; }
  .bar { display:flex; align-items:center; gap:10px; height:var(--header); flex:none; padding:0 20px 0 25px; border-bottom:1px solid var(--line); }
  h1 { font-size:17px; }
  h2 { font-size:15px; }
  .body { flex:1; overflow:auto; overscroll-behavior:contain; padding:18px 25px 60px; }
  .body > * { max-width:720px; margin-inline:auto; }
  .heading { display:flex; align-items:center; gap:9px; min-width:0; min-height:34px; }
  .heading.only { flex:1; }
  .fold { display:flex; align-items:center; gap:6px; min-width:0; padding:4px 6px 4px 2px; margin-left:-4px; border-radius:7px; }
  .fold:hover { background:var(--soft); }
  .fold :global(svg) { color:var(--muted); }
  /* The status takes only the room the list's name leaves. */
  .status { display:flex; align-items:center; gap:4px; flex:1 1 0; min-width:0; color:var(--muted); font-size:12.5px; font-weight:480; }
  .status :global(svg) { flex:none; }
  .status.settled { color:var(--accent); font-weight:600; }
  .anchor { position:relative; flex:none; }
  .away { position:fixed; inset:0; z-index:10; cursor:default; }
  .options { right:0; top:calc(100% + 4px); min-width:172px; }
  .options:popover-open { right:anchor(right); top:calc(anchor(bottom) + 4px); position-try-fallbacks:flip-block; }
  .currency { padding:7px 8px; border:1px solid var(--edge); border-radius:9px; background:var(--surface); font-size:13px; font-weight:550; }
  .mobile { display:none; position:relative; }
  .mobile i { position:absolute; top:5px; right:3px; width:9px; height:9px; border-radius:50%; background:var(--accent); border:1px solid var(--surface); }
  .new { display:flex; align-items:center; gap:8px; margin-bottom:22px; animation:reveal 150ms var(--ease-out-fast); }
  .new .field { flex:1; }
  .kinds { display:flex; flex:none; padding:3px; border-radius:10px; background:var(--soft); }
  .kinds button { padding:6px 10px; border-radius:7px; color:var(--dim); font-size:12.5px; font-weight:550; }
  .kinds [aria-checked="true"] { background:var(--surface); color:var(--ink); box-shadow:var(--border-shadow); }
  .list + .list { margin-top:26px; }
  .list.target > .heading h2 { color:var(--accent); }
  .items { display:flex; flex-direction:column; gap:8px; margin-top:8px; }
  .item { display:flex; gap:12px; padding:12px; border:1px solid var(--line); border-radius:13px; background:var(--surface); animation:reveal 150ms var(--ease-out-fast); }
  .item.pick { border-color:var(--accent); }
  .item.done { opacity:.72; }
  .item.target { border-color:var(--accent); box-shadow:0 0 0 3px var(--accent-soft); }
  .item.fresh.target { box-shadow:inset 3px 0 var(--accent), 0 0 0 3px var(--accent-soft); }
  .item.fresh { box-shadow:inset 3px 0 var(--accent); }
  .photo { width:64px; height:64px; flex:none; border-radius:9px; object-fit:cover; background:var(--soft); }
  .details { display:flex; flex:1; flex-direction:column; gap:6px; min-width:0; }
  .title { display:flex; align-items:center; gap:4px; min-height:26px; }
  .name { min-width:0; overflow-wrap:anywhere; color:var(--ink); font-size:14.5px; font-weight:630; line-height:1.3; text-decoration:none; }
  .name:hover { color:var(--accent); }
  .state { display:flex; align-items:center; gap:3px; padding:3px 6px 3px 9px; border:1px solid var(--line); border-radius:999px; color:var(--muted); font-size:11.5px; font-weight:620; }
  .state:hover { background:var(--soft); color:var(--ink); }
  .pick .state,.done .state { border-color:var(--accent); background:var(--accent); color:var(--accent-ink); }
  .backup .state { border-color:var(--accent); color:var(--accent); }
  .meta { display:flex; flex-wrap:wrap; gap:3px 12px; color:var(--dim); font-size:12.5px; }
  .meta a { display:inline-flex; align-items:center; gap:3px; color:inherit; text-decoration:none; }
  .meta a:hover { color:var(--accent); }
  .extras,.note { margin:0; color:var(--muted); font-size:12.5px; overflow-wrap:anywhere; }
  .extras { padding-left:17px; list-style:disc; }
  .votes { display:flex; flex-wrap:wrap; gap:5px; margin-top:2px; }
  .vote { display:inline-flex; align-items:center; gap:4px; min-height:26px; padding:3px 10px; border:1px solid var(--line); border-radius:999px; color:var(--muted); font-size:12px; font-weight:600; }
  .vote:hover { background:var(--soft); color:var(--ink); }
  .vote.mine { border-color:var(--accent); background:var(--accent-soft); color:var(--accent); }
  .vote.no.mine { border-color:var(--danger); background:transparent; color:var(--danger); }
  .vote :global(.avatar) { border-radius:50%; }
  .add { display:flex; align-items:center; gap:8px; padding:0 12px; border:1px dashed var(--edge); border-radius:13px; color:var(--muted); transition:border-color 120ms; }
  .add:focus-within { border-color:var(--accent); border-style:solid; }
  .add input { flex:1; min-width:0; padding:10px 0; border:0; outline:0; background:none; font-size:13.5px; }
  @media(prefers-reduced-motion:no-preference) {
    .vote:active,.state:active { scale:.94; transition-duration:65ms; }
    .vote :global(.avatar) { animation:appear 170ms var(--ease-settle); }
  }
  @media(max-width:760px) {
    .mobile { display:flex; }
    .bar { gap:6px; padding:0 10px; }
    .body { padding:14px 12px 50px; }
    .btn span { display:none; }
    .new { flex-wrap:wrap; }
    .new .field { flex-basis:100%; }
    .photo { width:52px; height:52px; }
    .vote { min-height:32px; padding-inline:11px; }
    .add input { font-size:16px; }
  }
</style>
