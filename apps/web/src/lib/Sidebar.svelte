<script lang="ts">
  import { tick } from "svelte";
  import { flip } from "svelte/animate";
  import {
    ArrowLeftRight,
    Bell,
    BellOff,
    Bot,
    BuildingComplex,
    Check,
    ChevronDown,
    CircleCheck,
    ChevronsUpDown,
    Hash,
    Headphones,
    LogOut,
    MessageSquarePlus,
    Plus,
    Settings,
    UserRound,
    UserRoundPlus,
    X,
  } from "@whimsical-icons/lucide-svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import { popover } from "./popover.ts";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import { startReorderDrag, touchHoldDrag } from "./dragOrder.ts";
  import { channelName, eventsOn, listStatus, rowLabels, type Channel, type List, type Session, type Space } from "@repo/shared";
  import type { Dialog } from "./dialogs.ts";
  import type { Room } from "./room.svelte.ts";
  import ThemePicker from "./ThemePicker.svelte";
  import UnitPickers from "./UnitPickers.svelte";
  import ItemIcon from "./ItemIcon.svelte";
  import Mark from "./Mark.svelte";
  import SpaceIcon from "./SpaceIcon.svelte";
  import Avatar from "./Avatar.svelte";

  let {
    room,
    space,
    session,
    open,
    logout,
    close,
  }: {
    room: Room;
    space: Space;
    session: Session;
    open: (dialog: Dialog, target?: string) => void;
    logout: () => Promise<void>;
    close: () => void;
  } = $props();
  const isActive = useActive();
  const motion = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 160;
  let menu = $state(false);
  let profile = $state(false);
  let groups: HTMLDivElement;
  let listsScroller = $state<HTMLElement>();
  let dragged: (() => boolean) | undefined;
  let listDragged: (() => boolean) | undefined;
  let draggingList = $state(false);
  let pending = $state.raw<string[]>();
  let announcement = $state("");
  const channels = $derived.by(() => {
    const order = pending ?? room.state.preferences.channelOrder ?? [];
    const rank = new Map(order.map((id, i) => [id, i]));
    return room.channels.filter(c => !c.dm).sort((a, b) =>
      (rank.get(a.id) ?? order.length) - (rank.get(b.id) ?? order.length));
  });
  const tripLists = $derived(room.trip?.lists ?? []);
  const today = $derived(room.itinerary ? eventsOn(room.itinerary, room.today) : []);
  const sortableLists = $derived(tripLists.length > 1);
  const direct = $derived(room.channels.filter(c => c.dm));
  const people = $derived(room.members.filter(m => m.kind === "human"));
  const agents = $derived(room.members.filter(m => m.kind === "agent"));

  async function move(channel: Channel, to: number) {
    const order = channels.map(c => c.id);
    const from = order.indexOf(channel.id);
    if (from < 0 || from === to || to < 0 || to >= order.length) return;
    order.splice(from, 1);
    order.splice(to, 0, channel.id);
    announcement = `#${channel.name} moved to position ${to + 1} of ${order.length}`;
    // Show every move immediately, but only send the latest order after an in-flight save.
    const saving = !!pending;
    pending = order;
    if (saving) return;
    while (pending) {
      const channelOrder: string[] = pending;
      try {
        await room.updatePreferences({ channelOrder });
      } catch (error) {
        if (pending === channelOrder) room.report(error);
      }
      if (pending === channelOrder) pending = undefined;
    }
  }

  async function moveByKey(e: KeyboardEvent & { currentTarget: HTMLAnchorElement }, channel: Channel) {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const link = e.currentTarget;
    void move(channel, channels.indexOf(channel) + (e.key === "ArrowUp" ? -1 : 1));
    await tick();
    link.focus();
    link.scrollIntoView({ block: "nearest" });
  }
  function moveList(list: List, to: number) {
    const moved = room.moveList(list.id, to);
    if (moved) announcement = `${list.name} moved to position ${moved.position} of ${moved.total}`;
  }
  async function moveListByKey(e: KeyboardEvent & { currentTarget: HTMLAnchorElement }, list: List) {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const link = e.currentTarget;
    moveList(list, tripLists.indexOf(list) + (e.key === "ArrowUp" ? -1 : 1));
    await tick();
    link.focus();
    link.scrollIntoView({ block: "nearest" });
  }
  function hide() {
    menu = false;
    profile = false;
  }
  function show(dialog: Dialog, target?: string) {
    hide();
    open(dialog, target);
  }
  $effect(() => {
    if (!isActive()) {
      menu = false;
      profile = false;
    }
  });
  whenActive(
    document,
    "keydown",
    e => {
      if (!e.defaultPrevented && e.key === "Escape") {
        e.preventDefault();
        hide();
      }
    },
    { when: () => menu || profile },
  );
</script>

{#snippet link(channel:Channel)}
  {@const sortable = !channel.dm && channels.length > 1}
  <a href={room.path(channel)} class="channel" class:current={room.channelId===channel.id} class:unread={!!channel.unread}
    aria-current={room.channel?.id===channel.id ? "page" : undefined} title={channel.dm ? "Public agent conversation" : channel.description}
    draggable={sortable ? false : undefined} aria-keyshortcuts={sortable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
    onkeydown={sortable ? e=>moveByKey(e,channel) : undefined}
    onpointerdown={e=>dragged=sortable ? startReorderDrag(e,{scroller:groups,drop:to=>move(channel,to)}) : undefined}
    onclick={e=>{if(e.detail && dragged?.()) e.preventDefault(); else close();}}>
    {#if channel.dm}<ArrowLeftRight size={16}/>{:else}
      <span class:grip={sortable} aria-hidden="true" title={sortable ? "Drag to reorder · Alt + ↑ or ↓" : undefined}><Hash size={16} strokeWidth={2.1}/></span>
    {/if}
    <span class="grow truncate" class:agent-name={channel.dm}>{channelName(channel,room.members)}</span>
    {#if room.presence.huddles[channel.id]}
      {@const people=room.presence.huddles[channel.id].participants}
      <span class="live" {@attach feedback("HuddleBadge", () => ({ count: people.length }))} title={people.map(p=>room.member(p.member).name).join(", ")} aria-label={people.length+" in huddle"}>
        <Headphones size={15}/>{people.length}
      </span>
    {/if}
    {#if channel.unread}
      <b {@attach feedback("UnreadBadge", () => ({ capped: channel.unread > 99 }))}>{channel.unread>99 ? "99+" : channel.unread}</b>
    {/if}
  </a>
{/snippet}

<nav aria-label="Workspace" {@attach feedback(undefined, () => ({ workspaceMenu: menu, accountMenu: profile }))}>
  {#if menu || profile}<button class="away" aria-label="Close menu" onclick={hide}></button>{/if}
  <div class="top">
    <button class="workspace" aria-expanded={menu} aria-label="Switch workspace" onclick={()=>{menu=!menu;if(menu)profile=false;}}>
      {#if space.icon}<SpaceIcon {space} size={30}/>{:else}<Mark size={30}/>{/if}
      <span class="grow truncate">{space.name}</span><ChevronsUpDown size={16}/>
    </button>
    <button class="icon hide" aria-label="Close navigation" onclick={close}><X size={18}/></button>
    {#if menu}
      <div {@attach popover} out:finishGesture class="popover spaces" {@attach feedback("WorkspaceMenu", () => ({ count: session.spaces.length }))}>
        <div class="heading">Workspaces</div>
        {#each session.spaces as item}
          <a class="menu-item" href={`/${encodeURIComponent(item.slug)}`} aria-current={item.id===space.id ? "true" : undefined} onclick={hide}>
            <SpaceIcon space={item} size={22}/>
            <span class="grow truncate">{item.name}</span>
            {#if item.id===space.id}<Check size={16}/>{/if}
          </a>
        {/each}
        <hr/>
        <button class="menu-item" onclick={()=>show("create")}><Plus size={16}/>New workspace</button>
        <button class="menu-item" onclick={()=>show("invite")}><UserRoundPlus size={16}/>Invite someone</button>
        <button class="menu-item" onclick={()=>show("people")}><Bot size={16}/>Manage members</button>
        <button class="menu-item" onclick={()=>show("workspace")}><Settings size={16}/>Workspace settings</button>
        {#if session.role === "stefan"}
          <button class="menu-item" onclick={()=>show("workspaces")}><BuildingComplex size={16}/>Manage workspaces</button>
        {/if}
      </div>
    {/if}
  </div>
  <div class="groups" bind:this={groups}>
    <section aria-label="Channels" {@attach feedback("Channels", () => ({ count: channels.length }))}>
      <div class="heading">Channels<button class="icon tiny" aria-label="Create channel" title="Create channel" onclick={()=>show("channel")}><Plus size={16}/></button></div>
      <div class="channels">
        {#each channels as channel (channel.id)}{@render link(channel)}{/each}
      </div>
      <span class="sr-only" role="status">{announcement}</span>
    </section>
    {#if direct.length}
      <section aria-label="Agent DMs" {@attach feedback("AgentDMs", () => ({ count: direct.length }))}>
        <div class="heading" title="Agent conversations are visible to everyone">Agent DMs</div>
        {#each direct as channel (channel.id)}{@render link(channel)}{/each}
      </section>
    {/if}
    <section aria-label="Agents" {@attach feedback("Agents", () => ({ count: agents.length }))}>
      <div class="heading">
        <button onclick={()=>show("people")}>Agents</button>
        <button class="icon tiny" aria-label="Add agent" title="Add agent" onclick={()=>show("agent")}><Plus size={16}/></button>
      </div>
      {#each agents as member (member.id)}
        {@const online = !!(room.integrationMap.get(member.id)?.connected || room.presence.machines[member.id])}
        <button class="person" onclick={()=>show("member",member.id)} title={member.name}>
          <Avatar {room} {member} size={25} {online} ring="var(--side)"/>
          <span class="agent-name grow truncate">{member.name}</span>
          {#if !online}
            <small class="truncate" {@attach feedback("AgentStatus", () => ({ online }))}>Disconnected</small>
          {/if}
        </button>
      {:else}
        <button class="add" onclick={()=>show("agent")}><Bot size={17}/>Add an agent</button>
      {/each}
    </section>
    <section aria-label="People" {@attach feedback("People", () => ({ count: people.length }))}>
      <div class="heading">
        <button onclick={()=>show("people")}>People</button>
        <button class="icon tiny" title="Invite someone" aria-label="Invite someone" onclick={()=>show("invite")}><UserRoundPlus size={15}/></button>
      </div>
      {#each people as member (member.id)}
        <button class="person" onclick={()=>show("member",member.id)} title={member.name}>
          <Avatar {room} {member} size={25} online={room.presence.online.includes(member.id)} ring="var(--side)"/>
          <span class="truncate">{member.name}</span>{#if member.id === room.user}<small>you</small>{/if}
        </button>
      {/each}
      {#if people.length === 1}
        <button class="add" onclick={()=>show("invite")}><Plus size={16}/>Invite people</button>
      {/if}
    </section>
  </div>
  {#if room.trip}
    {@const fresh = room.newItems}
    <section class="lists plans" aria-label="Itinerary" {@attach feedback("ItineraryPeek", () => ({ today: today.length, total: room.itinerary?.total }))}>
      <a href={room.itineraryPath()} class="channel" class:current={!!room.itineraryRoute} aria-current={room.itineraryRoute ? "page" : undefined} onclick={close}>
        <ItemIcon type="itinerary"/>
        <span class="grow truncate">Itinerary</span>
        {#if today.length}<small>Today</small>{:else if room.itinerary?.total}<small>{room.itinerary.total} scheduled</small>{/if}
      </a>
      {#each today as row (row.entry.plan.id + row.kind)}
        <a href={room.itineraryPath(row.entry.item.id)} class="peek" onclick={close}>
          {#if row.time}<span class="time">{row.time}</span>{/if}
          <span class="grow truncate">{rowLabels[row.kind] && rowLabels[row.kind] + ": "}{row.entry.item.name}</span>
        </a>
      {/each}
    </section>
    <section class="lists" bind:this={listsScroller} aria-label="Lists" {@attach feedback("ListsPeek", () => ({ lists: tripLists.length, fresh: fresh.length }))}>
      <a href={room.listsPath()} class="channel" class:current={!!room.listsRoute} class:unread={!!fresh.length}
        aria-current={room.listsRoute && !room.list ? "page" : undefined} onclick={close}>
        <CircleCheck size={16}/>
        <span class="grow truncate">Lists</span>
        {#if fresh.length}<b>{fresh.length>99 ? "99+" : fresh.length}</b>{/if}
      </a>
      {#each fresh.slice(0,3) as {item, list} (item.id)}
        <a href={room.listsPath(item.id)} class="peek fresh" title={`${room.member(item.author).name} added this to ${list.name}`} onclick={close}>
          <Avatar {room} member={room.member(item.author)} size={18}/>
          <span class="grow truncate">{item.name}</span><small class="truncate">{list.name}</small>
        </a>
      {/each}
      <div class="list-links" {@attach touchHoldDrag}>
        {#each tripLists as list (list.id)}
          {@const status = listStatus(list)}
          <a href={room.listsPath(list.id)} class="peek" class:has-pick={!!status.picked} class:current={!!room.listsRoute && room.list?.id===list.id}
            aria-current={room.listsRoute && room.list?.id===list.id ? "page" : undefined}
            title={status.picked}
            animate:flip={{ duration: draggingList ? 0 : motion }}
            draggable={sortableLists ? false : undefined}
            aria-keyshortcuts={sortableLists ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
            onkeydown={sortableLists ? e=>moveListByKey(e,list) : undefined}
            onpointerdown={e=>listDragged=sortableLists && listsScroller
              ? startReorderDrag(e,{
                  scroller:listsScroller,
                  grip:null,
                  drop:to=>{
                    draggingList = true;
                    moveList(list, to);
                    void tick().then(() => (draggingList = false));
                  },
                })
              : undefined}
            onclick={e=>{if(e.detail && listDragged?.()) e.preventDefault(); else close();}}>
            <span class="peek-row">
              <span class="grow truncate">{list.name}</span>
              {#if status.picked}
                <span class="picked-check" aria-hidden="true"><Check size={12}/></span>
              {:else}
                <small class="count" class:settled={status.settled}>{#if status.settled}<Check size={12}/>{/if}<span>{status.text}</span></small>
              {/if}
            </span>
            {#if status.picked}
              <span class="picked-name truncate">{status.picked}</span>
            {/if}
          </a>
        {/each}
      </div>
    </section>
  {/if}
  <footer {@attach feedback("AccountBar", () => ({ connected: room.connected }))}>
    <button class="profile" aria-label="Account menu" aria-expanded={profile} onclick={()=>{profile=!profile;if(profile)menu=false;}}>
      <Avatar {room} member={room.me} size={31} online={room.connected} ring="var(--side)"/>
      <span class="truncate">{room.me.name || session.user?.name}</span><ChevronDown size={14}/>
    </button>
    <button class="icon" aria-label="Notification settings" title="Notification settings" onclick={()=>show("notifications")}>
      {#if room.state.preferences.notify.level === "never"}<BellOff size={17}/>{:else}<Bell size={17}/>{/if}
    </button>
    {#if profile}
      <div {@attach popover} out:finishGesture class="popover account" {@attach feedback("AccountMenu", () => ({ feedbackEnabled: !!globalThis.__feedbackEngine }))}>
        <div class="address truncate">{session.local ? "Local development" : session.user?.email}</div>
        <ThemePicker/>
        <div class="pref-pickers">
          <UnitPickers {room}/>
        </div>
        <hr/>
        <button class="menu-item" onclick={()=>show("member",room.user)}><UserRound size={16}/>Your profile</button>
        <button class="menu-item" onclick={()=>show("notifications")}><Bell size={16}/>Notifications</button>
        {#if globalThis.__feedbackEngine}
          <button class="menu-item" onclick={()=>{hide();close();globalThis.__feedbackEngine?.countdown();}}>
            <MessageSquarePlus size={16}/>Send feedback
          </button>
        {/if}
        <button class="menu-item" onclick={()=>{hide();logout().catch(room.report);}}><LogOut size={16}/>{session.local ? "Switch person" : "Sign out"}</button>
      </div>
    {/if}
  </footer>
</nav>

<style>
  nav { display:flex; height:100%; flex-direction:column; position:relative; color:var(--dim); }
  .top { height:var(--header); display:flex; align-items:center; padding:0 13px; flex:none; position:relative; }
  .workspace,.profile { display:flex; align-items:center; min-width:0; gap:10px; border-radius:9px; color:var(--ink); }
  .workspace { font-family:var(--display); width:100%; padding:7px 6px; font-size:16px; font-weight:670; letter-spacing:-.03em; }
  .workspace :global(svg),.profile :global(svg) { color:var(--muted); }
  .hide { display:none; }
  .groups { overflow:auto; flex:1; padding:11px 12px 24px; }
  section + section { margin-top:24px; }
  .heading { font-weight:580; color:var(--muted); display:flex; justify-content:space-between; align-items:center; font-size:12px; padding:0 4px 0 10px; min-height:28px; margin-bottom:4px; }
  .heading .icon { color:var(--muted); }
  .channel,.add,.person { display:flex; align-items:center; width:100%; gap:10px; min-height:35px; padding:6px 10px; line-height:1.3; font-size:13.5px; border-radius:8px; margin:1px 0; font-weight:460; }
  .channel { color:inherit; }
  .channel[draggable="false"] { user-select:none; -webkit-user-select:none; }
  .grip { display:flex; padding:9px; margin:-9px; cursor:grab; touch-action:none; -webkit-touch-callout:none; }
  .channel:global([data-dragging]) { position:relative; z-index:1; background:var(--surface); box-shadow:var(--shadow); }
  .channel:global([data-dragging]),.channel:global([data-dragging]) .grip { cursor:grabbing; }
  .channel :global(svg) { color:var(--muted); }
  .live { display:flex; align-items:center; gap:4px; font-size:12px; font-weight:620; color:var(--accent); }
  .channel .live :global(svg) {color:inherit;}
  .channel b { font-size:11px; font-weight:670; min-width:19px; text-align:center; color:var(--accent-ink); background:var(--accent); border-radius:9px; padding:2px 5px; }
  .channel.unread { color:var(--ink); font-weight:660; }
  .profile:hover, .workspace:hover, .channel:hover,.person:hover,.add:hover { background:var(--hover); color:var(--ink); }
  .channel.current { color:var(--accent); background:var(--accent-soft); font-weight:610; }
  .channel.current :global(svg) { color:var(--accent); }
  .add { color:var(--muted); font-size:13px; font-weight:440; }
  .person { color:var(--ink); font-size:13px; padding-left:8px; }
  .person small { color:var(--muted); font-size:11px; max-width:48%; }
  .lists { flex:none; max-height:38%; overflow:auto; padding:8px 12px; border-top:1px solid var(--line); }
  .plans { max-height:26%; margin:0; padding-bottom:4px; }
  .plans + .lists { margin-top:0; padding-top:0; border-top:0; }
  .channel small { flex:none; color:var(--muted); font-size:11.5px; font-weight:440; font-variant-numeric:tabular-nums; }
  .channel.current small { color:inherit; }
  .peek .time { flex:none; width:36px; color:var(--muted); font-variant-numeric:tabular-nums; }
  .list-links { display:flex; flex-direction:column; gap:2px; margin-top:2px; }
  .peek { display:flex; align-items:center; gap:8px; min-height:27px; padding:3px 10px; border-radius:7px; color:inherit; font-size:12.5px; }
  .list-links .peek { flex-direction:column; align-items:stretch; justify-content:center; gap:1px; padding:4px 10px; }
  .list-links .peek.has-pick { padding-block:5px; }
  .list-links .peek[draggable="false"] { user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; }
  .peek-row { display:flex; align-items:center; gap:8px; min-width:0; width:100%; }
  .picked-check { display:inline-flex; align-items:center; flex:none; color:var(--accent); }
  .picked-name { font-size:11.5px; line-height:1.3; color:var(--accent); font-weight:460; }
  .peek:global([data-dragging]) { position:relative; z-index:1; background:var(--surface); box-shadow:var(--shadow); color:var(--ink); cursor:grabbing; }
  .peek:hover { background:var(--hover); color:var(--ink); }
  .peek.fresh,.peek.current { color:var(--ink); }
  .peek.fresh { font-weight:600; animation:reveal 160ms var(--ease-out-fast); }
  .peek small { display:flex; align-items:center; gap:3px; min-width:0; max-width:55%; color:var(--muted); font-size:11.5px; font-weight:440; }
  .peek small.count { flex:none; max-width:none; font-variant-numeric:tabular-nums; }
  .peek small.settled { color:var(--accent); }
  footer { display:flex; align-items:center; justify-content:space-between; gap:6px; border-top:1px solid var(--line); padding:11px 13px calc(11px + env(safe-area-inset-bottom)); position:relative; }
  .profile { padding:6px; font-size:13px; font-weight:580; }
  .away { position:fixed; inset:0; cursor:default; z-index:12; }
  .spaces,.account { left:12px; min-width:calc(100% - 24px); max-width:calc(100% - 24px); overflow:auto; max-height:75dvh; }
  .spaces { top:calc(100% - 5px); }
  .account { bottom:calc(100% - 4px); }
  .spaces:popover-open,.account:popover-open { left:calc(anchor(left) + 12px); min-width:calc(anchor-size(width) - 24px); max-width:calc(anchor-size(width) - 24px); }
  .spaces:popover-open { top:calc(anchor(bottom) - 5px); }
  .account:popover-open { bottom:calc(anchor(top) - 4px); }
  .address { font-size:12px; color:var(--muted); padding:8px 10px; }
  .pref-pickers { padding:2px 8px 8px; }
  @media(prefers-reduced-motion:no-preference) {
    .channels:has(:global([data-dragging])) .channel:not(:global([data-dragging])),
    .list-links:has(:global([data-dragging])) .peek:not(:global([data-dragging])) { transition:translate 140ms var(--ease-settle); }
    .channel:global([data-dragging]),.peek:global([data-dragging]) { scale:1.015; }
    .person :global(.avatar:not(:has(svg))) { transition:transform 180ms var(--ease-settle); }
    .person:hover :global(.avatar:not(:has(svg))) { transform:rotate(-4deg) scale(1.06); }
    .person:active :global(.avatar:not(:has(svg))) { transform:scale(.9); transition-duration:65ms; }
  }
  @media(max-width:760px) {
    .hide { display:flex; }
    .groups { padding:15px 15px 28px; }
    .person,.channel,.add { min-height:40px; font-size:15px; }
    .lists { padding-inline:15px; }
    .peek { min-height:34px; font-size:14px; }
    .picked-name { font-size:12.5px; }
    .heading { font-size:13px; }
  }
</style>
