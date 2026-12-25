<script lang="ts">
  import { onMount, tick, untrack, type Snippet } from "svelte";
  import { goto } from "$app/navigation";
  import { updated } from "$app/state";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import {
    ArrowLeftRight,
    Hash,
    Menu,
    PanelRightClose,
    PanelRightOpen,
    Settings as Gear,
    X,
  } from "@whimsical-icons/lucide-svelte";
  import { channelName, findItem, type Artifact, type ListItem, type Session, type Space } from "@repo/shared";
  import { acquireRoom, suspendAllRooms } from "./room.svelte.ts";
  import { provideActive, whenActive } from "./activity.svelte.ts";
  import { mobileViewport } from "./viewport.svelte.ts";
  import { enableAudio } from "./notifications.ts";
  import { preview } from "./preview.svelte.ts";
  import { cached, remember } from "./api.ts";
  import { holdReload } from "./app-update.ts";
  import { isMobileViewport, retainStableLru } from "./cache.ts";
  import type { Dialog } from "./dialogs.ts";
  import Mark from "./Mark.svelte";
  import MessageNotification from "./MessageNotification.svelte";
  import Sidebar from "./Sidebar.svelte";
  import Conversation from "./Conversation.svelte";
  import NotifyAsk from "./NotifyAsk.svelte";
  import ItemIcon from "./ItemIcon.svelte";
  import Pages from "./Pages.svelte";
  import PanelTabs from "./PanelTabs.svelte";
  import ItemSheet from "./ItemSheet.svelte";
  import Itinerary from "./Itinerary.svelte";
  import Lists from "./Lists.svelte";
  import LockedDialog from "./LockedDialog.svelte";
  import PlanDialog from "./PlanDialog.svelte";
  import ManageWorkspaces from "./ManageWorkspaces.svelte";
  import Settings from "./Settings.svelte";
  import UndoToast from "./UndoToast.svelte";
  import UpdateNotice from "./UpdateNotice.svelte";

  let {
    space,
    session,
    active = true,
    switchSpace,
    logout,
  }: {
    space: Space;
    session: Session;
    active?: boolean;
    switchSpace: (session: Session, opened?: string) => Promise<void>;
    logout: () => Promise<void>;
  } = $props();

  function boundWidth(value: number) {
    return Math.max(335, Math.min(value, window.innerWidth - 650));
  }

  provideActive(() => active);
  const room = untrack(() => {
    const instance = acquireRoom(space, session.user!.id, () => session.role);
    if (active) instance.setActive(true, space, () => session.role);
    return instance;
  });
  const viewport = mobileViewport();
  let drawer = $state(false);
  let sidebar: HTMLDivElement;
  let menuButton = $state<HTMLButtonElement>();
  let dialog = $state<Dialog | "">("");
  let target = $state("");
  const conversations: Record<string, Conversation | undefined> = {};
  let expanded = $state(false);
  /** Too narrow for two things side by side, so what opens comes up over the conversation. */
  let compact = $state(window.innerWidth <= 760);
  let width = $state(boundWidth(cached<number>("pane-width") ?? Math.round(window.innerWidth * 0.345)));
  let resize = $state(false);
  const lists = $derived(!!room.listsRoute && !!room.trip);
  const planner = $derived(!lists && room.showsItinerary);
  // In the lists view the pane holds the page the chosen item came from.
  let sourceOpen = $state(false);
  const source = $derived(lists && sourceOpen ? room.listSource : undefined);
  const panel = $derived(lists ? !!source : planner || (!!room.page && room.showPages));
  /** Whether the panel is over the conversation instead of beside it. */
  const covered = $derived(panel && (compact || expanded));
  // Only the ID, so a vote doesn't ask the page to scroll to the item again.
  const focus = $derived(source ? room.listItem?.id : undefined);
  const shownItem = $derived(room.shown ? findItem(room.trip, room.shown)?.item : undefined);
  const title = $derived(lists ? "Lists" : room.channel ? channelName(room.channel, room.everyone) : space.name);

  // Keep recently visited channels mounted in stable DOM order so switching channels is instant.
  let channelSlots = $state.raw<string[]>(untrack(() => (room.channelId ? [room.channelId] : [])));
  const channelRecency: string[] = untrack(() => (room.channelId ? [room.channelId] : []));
  $effect.pre(() => {
    const id = room.channelId;
    if (!id) {
      if (channelSlots.length) {
        const valid = channelSlots.filter(cid => room.channelMap.has(cid));
        if (valid.length !== channelSlots.length) channelSlots = valid;
      }
      return;
    }
    const limit = isMobileViewport() ? 4 : 6;
    channelSlots = retainStableLru(channelSlots, channelRecency, id, limit, cid => room.channelMap.has(cid));
  });

  // Keep the Pages component mounted once opened so HTML iframes survive channel switches and toggles.
  const activePages = $derived(source ? [source] : room.pages);
  const activeCurrent = $derived(source ?? room.page);
  let pagesMounted = $state(untrack(() => panel && !planner));
  // The itinerary too, so it stays where someone left it.
  let plannerMounted = $state(untrack(() => planner));
  let lastPages = $state.raw<Artifact[]>(untrack(() => (panel ? activePages : [])));
  let lastCurrent = $state.raw<Artifact | undefined>(untrack(() => (panel ? activeCurrent : undefined)));
  let animatePanel = $state(false);
  let prevPanel = untrack(() => panel);
  let prevPanelChannel = untrack(() => room.channelId);
  let prevPanelActive = untrack(() => active);

  $effect.pre(() => {
    if (planner) plannerMounted = true;
    else if (panel && activeCurrent) {
      pagesMounted = true;
      lastPages = activePages;
      lastCurrent = activeCurrent;
    }
    // Slide in only when opening the panel in-place, not when switching workspaces or channels.
    if (panel && !prevPanel && active && prevPanelActive && prevPanelChannel === room.channelId) {
      animatePanel = true;
    } else if (!panel || !active || prevPanelChannel !== room.channelId) {
      animatePanel = false;
    }
    prevPanel = panel;
    prevPanelChannel = room.channelId;
    prevPanelActive = active;
  });

  function open(name: Dialog, id = "") {
    dialog = name;
    target = id;
    drawer = false;
  }
  // A rename replaces the URL without leaving the conversation.
  let previousChannel = untrack(() => room.channelId);
  $effect(() => {
    if (previousChannel === room.channelId) return;
    previousChannel = room.channelId;
    drawer = false;
    expanded = false;
    dialog = "";
  });
  function changeWidth(value: number, persist = true) {
    width = boundWidth(value);
    if (persist) remember("pane-width", width);
  }
  function stopResize() {
    if (!resize) return;
    resize = false;
    remember("pane-width", width);
  }
  function resizePanel() {
    compact = window.innerWidth <= 760;
    if (compact) expanded = false;
    else drawer = false;
    width = boundWidth(cached<number>("pane-width") ?? Math.round(window.innerWidth * 0.345));
  }
  $effect(() => {
    if (!drawer || !active) return;
    sidebar.focus({ preventScroll: true });
    return () => {
      if (!dialog && active && window.innerWidth <= 760) menuButton?.focus({ preventScroll: true });
    };
  });
  // A link to an item opens its page beside the list where both fit. A tap on the item always opens it.
  let shown = "";
  $effect(() => {
    const id = room.listItem?.id ?? "";
    if (id === shown) return;
    shown = id;
    sourceOpen = !!id && window.innerWidth >= 1050;
  });
  function showItem(item: ListItem) {
    shown = item.id;
    sourceOpen = true;
    expanded = false;
    void goto(room.listsPath(item.id), { reset: false });
  }
  function closePages() {
    expanded = false;
    if (lists) sourceOpen = false;
    else room.openPage();
  }
  /** Uncovers the conversation, and leaves the panel beside it where both fit. */
  function showChat() {
    expanded = false;
    if (compact) closePages();
  }
  // Before the conversation takes the message and scrolls to it.
  $effect.pre(() => {
    if (room.pendingMessage !== null) untrack(showChat);
  });
  async function draft(text: string) {
    const channel = source && room.channelById(source.channel);
    if (channel) {
      // A page open beside the lists drafts into the channel that published it.
      await goto(room.path(channel));
      await tick();
    } else showChat();
    conversations[room.channelId]?.draft(text);
  }
  /** Starts a message about an item in the conversation someone was in. */
  async function discuss(text: string) {
    if (lists) {
      if (!room.lastChannel) return;
      await goto(room.path(room.lastChannel));
      await tick();
    } else showChat();
    conversations[room.channelId]?.insert(text);
  }
  function togglePages() {
    if (panel) closePages();
    else room.openPage(room.page);
  }
  function handleKey(e: KeyboardEvent) {
    if (dialog || room.planning || room.shown || room.locked || e.defaultPrevented) return;
    if (e.key === "Escape" && !(e.target instanceof Element && e.target.closest("dialog"))) {
      if (drawer) drawer = false;
      else if (expanded) expanded = false;
      else if (compact && panel) closePages();
    }
  }
  function pageHide() {
    room.voice.saveForReload();
    suspendAllRooms();
  }

  whenActive(document, "visibilitychange", () => room.resume());
  whenActive(window, "pagehide", pageHide);
  whenActive(window, "keydown", handleKey);
  whenActive(window, "online", () => room.resume());
  whenActive(window, "focus", () => room.resume());
  whenActive(window, "pageshow", () => room.resume());
  whenActive(window, "resize", resizePanel);
  whenActive(window, "pointerdown", () => {
    if (room.state.preferences.notify.sound) enableAudio();
  });
  whenActive(window, "pointermove", e => changeWidth(window.innerWidth - e.clientX, false), { when: () => resize });
  whenActive(window, "pointerup", stopResize, { when: () => resize });
  whenActive(window, "pointercancel", stopResize, { when: () => resize });

  $effect(() => {
    if (room.voice.channel || room.outgoing.length) return holdReload();
  });

  $effect.pre(() => {
    room.setActive(active, space, () => session.role);
  });

  let wasActive = untrack(() => active);
  $effect(() => {
    const currentSpace = space;
    if (active) {
      room.activate(currentSpace, () => session.role);
      if (!wasActive) resizePanel();
    } else if (wasActive) {
      drawer = false;
      dialog = "";
      room.deactivate();
    }
    wasActive = active;
  });

  $effect(() => {
    if (!active) return;
    const prefix = room.unread ? `(${room.unread}) ` : "";
    const view = lists ? `${title} · ` : room.channel ? `${room.channel.dm ? "" : "#"}${title} · ` : "";
    document.title = `${prefix}${view}${space.name} · SpeakEasy`;
  });

  onMount(() => {
    resizePanel();
    if (active) {
      room.voice.restore();
      room.activate(space, () => session.role);
    }
    return () => {
      if (active) room.deactivate();
    };
  });
</script>

{#snippet connection()}
  {#if room.disconnected}
    <div class="notice" class:flat={lists} role="status" {@attach feedback("ConnectionNotice", () => ({ disconnected: room.disconnected }))}>
      You’re offline, reading a saved copy. <button class="link" onclick={room.connect}>Reconnect</button>
    </div>
  {:else if active && room.connected}
    <NotifyAsk flat={lists} spaces={session.spaces} report={error=>room.toast(error instanceof Error ? error.message : "")}/>
  {/if}
{/snippet}

{#snippet undo()}{#if room.undo}<UndoToast {room} undo={room.undo}/>{/if}{/snippet}

{#snippet tabs(options?: Snippet, editDates?: () => void)}
  <PanelTabs {editDates} dates={room.trip?.dates} pages={planner ? room.pages : lastPages} current={planner ? undefined : lastCurrent?.id} drawer={compact} bind:expanded {options}
    openItinerary={room.trip && !source ? () => room.openItinerary() : undefined} openPage={page=>{ if (!source) room.openPage(page); }} close={closePages}/>
{/snippet}

<main class:resizing={resize} class:drawer class:panel class:expanded={panel && expanded} style:--pane={width+"px"}
  class:keyboard={viewport.keyboard} style:--visible-height={viewport.keyboard ? viewport.height : undefined}
  style:--visible-top={viewport.keyboard ? viewport.top+"px" : undefined}
  {@attach feedback(undefined, () => ({ compact, drawer, panel, expanded, connected: room.connected, keyboard: viewport.keyboard }))}>
  {#if drawer}<button class="scrim" aria-label="Close sidebar" onclick={()=>drawer=false}></button>{/if}
  <div class="sidebar" bind:this={sidebar} role={drawer ? "dialog" : undefined} aria-modal={drawer || undefined}
    aria-label={drawer ? "Workspace navigation" : undefined} tabindex="-1">
    {#if room.channels.length}
      <Sidebar {room} {space} {session} {open} {logout} close={()=>drawer=false}/>
    {/if}
  </div>
  <section class="chat" aria-label={lists ? title : "Conversation"} inert={drawer || (compact && panel)}>
    {#if updated.current}<UpdateNotice/>{/if}
    {#if lists}
      {@render connection()}
      <Lists {room} {drawer} bind:menuButton menu={()=>drawer=true}/>
    {:else if room.channel}
      <header {@attach feedback("ChannelHeader", () => ({ direct: !!room.channel?.dm, pages: room.pages.length }))}>
        <button bind:this={menuButton} class="icon mobile bubble start" aria-label="Open sidebar" aria-expanded={drawer} onclick={()=>drawer=true}>
          <Menu size={21}/>{#if room.unread || room.newItems.length}<i></i>{/if}
        </button>
        <button class="topic bubble start" onclick={()=>open("details")} aria-label="Channel details">
          {#if room.channel.dm}<ArrowLeftRight size={20}/>{:else}<Hash size={20} strokeWidth={2.3}/>{/if}
          <h1 class="truncate"><span class:agent-name={room.channel.dm}>{title}</span></h1>
        </button>
        <div class="grow"></div>
        <button class="page-toggle bubble" class:selected={panel} aria-expanded={panel} aria-label={panel ? "Hide pages" : "Show pages"}
          onclick={()=>panel || room.page ? togglePages() : open("pages")}>
          {#if panel}<PanelRightClose size={17} active="selected"/>{:else}<PanelRightOpen size={17}/>{/if}
          <span>Pages</span>
          {#if room.pages.length}<b>{room.pages.length}</b>{/if}
        </button>
        {#if room.trip}<button class="icon mobile bubble" aria-label="Itinerary" onclick={()=>room.openItinerary()}><ItemIcon type="itinerary" size={18}/></button>{/if}
        <button class="icon gear bubble end" aria-label="Channel settings" onclick={()=>open("details")}><Gear size={18}/></button>
      </header>
      {@render connection()}
    {:else}
      <div class="waiting" {@attach feedback("ChannelPlaceholder", () => ({ connected: room.connected, disconnected: room.disconnected }))}>
        <Mark size={38}/>
        {#if room.disconnected}
          <p>Couldn’t connect to {space.name}.</p><button class="btn" onclick={room.connect}>Try again</button>
        {:else if room.connected && room.channels.length}
          <p>{room.listsRoute ? `Trip planning is off in ${space.name}.` : `This channel isn’t available in ${space.name}.`}</p>
          <a class="btn" href={room.path(room.channels[0])}>Open #{room.channels[0].name}</a>
        {/if}
      </div>
    {/if}
    {#each channelSlots as cid (cid)}
      {@const isCurrent = !lists && room.channelId === cid}
      <div class="conversation-slot" hidden={!isCurrent} inert={!isCurrent || drawer}>
        <Conversation
          bind:this={conversations[cid]}
          {room}
          channelId={cid}
          active={isCurrent}
          {open}
          hidden={!active || !isCurrent || covered || drawer}
        />
      </div>
    {/each}
    {#if !covered}{@render undo()}{/if}
  </section>
  {#if panel && compact}<button class="scrim" aria-label="Close" onclick={closePages}></button>{/if}
  {#if plannerMounted || (pagesMounted && lastCurrent)}
    <aside class="pages" class:animate={animatePanel} hidden={!panel} aria-label="Beside the conversation" inert={!panel || drawer}>
      {#if !compact && !expanded}
        <!-- WAI-ARIA window splitter: focusable separator is interactive. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
        <div role="separator" class="handle" aria-label="Resize" aria-orientation="vertical" tabindex="0" aria-valuemin={335} aria-valuenow={width}
          {@attach feedback("PanelResizeHandle", () => ({ width, resizing: resize }))}
          ondblclick={()=>changeWidth(window.innerWidth*.345)}
          onpointerdown={e=>{ if (e.button !== 0 || !e.isPrimary) return; e.currentTarget.setPointerCapture(e.pointerId); resize=true; }}
          onkeydown={e=>{if(e.key==="ArrowLeft")changeWidth(width+20); if(e.key==="ArrowRight")changeWidth(width-20);}}></div>
      {/if}
      {#if plannerMounted && room.trip}
        <div class="tab-panel" hidden={!planner}>
          <Itinerary {room} {tabs} visible={planner}/>
        </div>
      {/if}
      {#if pagesMounted && lastCurrent}
        <div class="tab-panel" hidden={planner}><Pages {room} {tabs} {focus} visible={panel && !planner} onDraft={draft} current={lastCurrent}/></div>
      {/if}
      {#if covered}{@render undo()}{/if}
    </aside>
  {/if}
  {#if shownItem}
    {#key shownItem.id}<ItemSheet {room} item={shownItem} close={()=>room.shown=""} {discuss} source={showItem}/>{/key}
  {/if}
  {#if room.planning}
    {#key room.planning}<PlanDialog {room} planning={room.planning} close={()=>room.planning=undefined}/>{/key}
  {/if}
  {#if room.locked}<LockedDialog locked={room.locked}/>{/if}
  {#if dialog === "workspaces"}
    {#if session.role === "stefan"}
      <ManageWorkspaces {session} current={space.id} close={()=>dialog=""}/>
    {/if}
  {:else if dialog}
    {#key dialog+target}
      <Settings {room} {session} {space} {dialog} {target} {open} {switchSpace} close={()=>dialog=""}
        mention={member=>{dialog="";conversations[room.channelId]?.insert("@"+member.handle+" ");}}/>
    {/key}
  {/if}
  {#if room.notice}
    <div class="toast" role="status"><span>{room.notice}</span><button aria-label="Dismiss" onclick={()=>room.notice=""}><X size={14}/></button></div>
  {/if}
  {#if active && preview.current}
    {@const { room: from, message }=preview.current}
    {@const channel=from.channelById(message.channel)}
    {#if channel}
      <MessageNotification room={from} {message} {channel} dismiss={()=>preview.current=null}/>
    {/if}
  {/if}
</main>

<style>
  main { display:flex; width:100%; height:100dvh; background:var(--surface); padding-top:env(safe-area-inset-top); }
  /* Pin to the visual viewport without clipping under body's overflow:hidden, and
     extend to 100lvh so messages paint behind Safari's translucent floating bars. */
  main.keyboard:focus-within:not(:has(dialog[open])) {
    position:fixed; inset:var(--visible-top,0px) 0 auto 0;
    height:max(100lvh,var(--visible-height));
    --keyboard-inset:max(0px,100lvh - var(--visible-height));
    --safe-bottom:0px;
  }
  .sidebar { flex:0 0 244px; min-width:0; background:var(--side); border-right:1px solid var(--line); }
  .chat { flex:1; display:flex; flex-direction:column; min-width:0; position:relative; }
  .conversation-slot { display:flex; flex:1; min-height:0; flex-direction:column; }
  header { display:flex; height:var(--header); align-items:center; padding:0 20px 0 25px; flex:none; border-bottom:1px solid var(--line); gap:4px; }
  .topic { display:flex; align-items:center; gap:7px; min-width:0; color:var(--muted); }
  h1 { font-size:17px; color:var(--ink); }
  .topic:hover h1 { color:var(--accent); }
  .page-toggle { display:flex; align-items:center; gap:7px; padding:6px 9px; color:var(--dim); font-weight:540; font-size:13px; border-radius:8px; }
  .page-toggle:hover { background:var(--soft); }
  .page-toggle.selected { background:var(--accent-soft); color:var(--accent); }
  .page-toggle b { font-size:11px; font-weight:620; opacity:.8; }
  .pages { flex:0 0 var(--pane); position:relative; min-width:0; border-left:1px solid var(--line); background:var(--surface); }
  .tab-panel { display:flex; flex-direction:column; height:100%; min-width:0; }
  .handle { position:absolute; inset:0 auto 0 -4px; width:7px; cursor:col-resize; touch-action:none; z-index:2; }
  .handle:hover, .resizing .handle { background:var(--accent-soft); }
  .resizing { user-select:none; cursor:col-resize; }
  .resizing :global(iframe) { pointer-events:none; }
  .expanded .pages { position:absolute; inset:0; z-index:4; }
  .mobile, .scrim { display:none; }
  .toast { z-index:8; position:fixed; bottom:24px; left:50%; transform:translateX(-50%); background:var(--ink); color:var(--surface); border-radius:11px; box-shadow:var(--shadow); display:flex; width:max-content; max-width:min(420px, 94vw); padding:12px 16px; align-items:center; gap:15px; font-size:13px; }
  .notice { display:flex; justify-content:center; gap:8px; background:var(--warning-bg); color:var(--warn); padding:6px; font-size:12px; }
  .waiting { display:grid; place-items:center; margin:auto; gap:18px; color:var(--muted); }
  .toast { animation:appear 160ms var(--ease-out-fast); }
  .panel { --page-entry:170ms; }
  .pages.animate { animation:slide-in var(--page-entry) var(--ease-out-fast); }
  /* Keep covered panes visible through the slide, then exclude them from focus and Feedback hits. */
  .expanded .sidebar, .expanded .chat { visibility:hidden; transition:visibility 0s var(--page-entry); }
  @keyframes slide-in { from { opacity:0; translate:var(--enter-x,10px) 0; } }
  @media(max-width:1199px) { .sidebar { flex-basis:218px; } }
  @media(max-width:1049px) {
    /* Half each. The sidebar makes room and is back once this closes. */
    .panel .sidebar, .handle { display:none; }
    .pages { flex-basis:50%; }
  }
  header .bubble { --tip-top:calc(100% + 7px); --tip-bottom:auto; --tip-origin:top; }
  header .gear { color:var(--ink); }
  @media(min-width:761px) {
    header { position:absolute; top:9px; right:14px; z-index:3; height:auto; padding:4px; border:1px solid var(--line); border-radius:13px; background:color-mix(in srgb,var(--surface) 93%,transparent); backdrop-filter:blur(12px); }
    .topic, header .grow { display:none; }
    .notice:not(.flat) { margin-top:var(--header); }
  }
  @media(max-width:760px) {
    .pages { position:absolute; inset:auto 0 0; z-index:6; height:92dvh; border:0; transition:translate 200ms var(--ease-out-fast), display 200ms allow-discrete; }
    .pages.animate { animation:none; }
    .pages[hidden] { translate:0 100%; }
    @starting-style { .pages { translate:0 100%; } }
    .sidebar { position:fixed; inset:0 auto 0 0; width:min(315px,86%); display:none; z-index:6; padding-top:env(safe-area-inset-top); }
    .drawer .sidebar { display:block; --enter-x:-20px; animation:slide-in 165ms var(--ease-out-fast); }
    .scrim { display:block; background:#10241f4d; position:fixed; inset:0; z-index:5; }
    .mobile { display:flex; position:relative; }
    .mobile i { position:absolute; top:5px; right:3px; width:9px; height:9px; border-radius:50%; background:var(--accent); border:1px solid var(--surface); }
    header { gap:3px; padding:0 10px; }
    .topic { gap:3px; }
    .topic h1 { font-size:16px; }
    .page-toggle { padding-inline:6px; }
  }
  @media(max-width:375px) { .page-toggle span { display:none; } }
</style>
