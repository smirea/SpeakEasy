<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import {
    ArrowLeftRight,
    Bell,
    BellOff,
    Hash,
    Menu,
    PanelRightClose,
    PanelRightOpen,
    Settings as Gear,
    X,
  } from "@whimsical-icons/lucide-svelte";
  import { channelName, type Artifact, type ListItem, type Session, type Space } from "@repo/shared";
  import { acquireRoom, suspendAllRooms } from "./room.svelte.ts";
  import { provideActive, whenActive } from "./activity.svelte.ts";
  import { mobileViewport } from "./viewport.svelte.ts";
  import { enableAudio } from "./notifications.ts";
  import { cached, remember } from "./api.ts";
  import { isMobileViewport, retainStableLru } from "./cache.ts";
  import type { Dialog } from "./dialogs.ts";
  import Mark from "./Mark.svelte";
  import Avatar from "./Avatar.svelte";
  import RichText from "./RichText.svelte";
  import Sidebar from "./Sidebar.svelte";
  import Conversation from "./Conversation.svelte";
  import Pages from "./Pages.svelte";
  import Lists from "./Lists.svelte";
  import ManageWorkspaces from "./ManageWorkspaces.svelte";
  import Settings from "./Settings.svelte";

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
  let compact = $state(window.innerWidth < 1050);
  let width = $state(boundWidth(cached<number>("pane-width") ?? Math.round(window.innerWidth * 0.345)));
  let resize = $state(false);
  const lists = $derived(!!room.listsRoute && !!room.trip);
  // In the lists view the pane holds the page the chosen item came from.
  let sourceOpen = $state(false);
  const source = $derived(lists && sourceOpen ? room.listSource : undefined);
  const panel = $derived(lists ? !!source : !!room.page && room.showPages);
  // Plain values, so a vote doesn't ask the page to scroll to the item again.
  const focusList = $derived(source && room.trip?.lists.find(list => list.items.some(item => item.id === room.listTarget))?.id);
  const focusKey = $derived(room.listItem?.key);
  const focus = $derived(focusList && focusKey ? { list: focusList, key: focusKey } : undefined);
  const title = $derived(lists ? "Lists" : room.channel ? channelName(room.channel, room.members) : space.name);
  const quiet = $derived(
    room.channel && !(room.state.preferences.channels[room.channel.id] ?? room.channel.participated),
  );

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
  let pagesMounted = $state(untrack(() => panel));
  let lastPages = $state.raw<Artifact[]>(untrack(() => (panel ? activePages : [])));
  let lastCurrent = $state.raw<Artifact | undefined>(untrack(() => (panel ? activeCurrent : undefined)));
  let animatePanel = $state(false);
  let prevPanel = untrack(() => panel);
  let prevPanelChannel = untrack(() => room.channelId);
  let prevPanelActive = untrack(() => active);

  $effect.pre(() => {
    if (panel && activeCurrent) {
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
    compact = window.innerWidth < 1050;
    if (window.innerWidth > 760) drawer = false;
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
  async function draft(text: string) {
    const channel = source && room.channelById(source.channel);
    if (channel) {
      // A page open beside the lists drafts into the channel that published it.
      await goto(room.path(channel));
      await tick();
    } else if (compact || expanded) closePages();
    conversations[room.channelId]?.draft(text);
  }
  function togglePages() {
    if (panel) closePages();
    else room.openPage(room.page);
  }
  function handleKey(e: KeyboardEvent) {
    if (dialog || e.defaultPrevented) return;
    if (e.key === "Escape") {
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
    if (room.state.preferences.sound) enableAudio();
  });
  whenActive(window, "pointermove", e => changeWidth(window.innerWidth - e.clientX, false), { when: () => resize });
  whenActive(window, "pointerup", stopResize, { when: () => resize });
  whenActive(window, "pointercancel", stopResize, { when: () => resize });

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
    const view = lists ? "Lists · " : room.channel ? `${room.channel.dm ? "" : "#"}${title} · ` : "";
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
      Connection lost. Reconnecting… <button class="link" onclick={room.connect}>Retry</button>
    </div>
  {/if}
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
  <section class="chat" aria-label={lists ? "Lists" : "Conversation"} inert={drawer}>
    {#if lists}
      {@render connection()}
      <Lists {room} {drawer} bind:menuButton menu={()=>drawer=true} show={showItem}/>
    {:else if room.channel}
      <header {@attach feedback("ChannelHeader", () => ({ direct: !!room.channel?.dm, members: room.members.length, pages: room.pages.length }))}>
        <button bind:this={menuButton} class="icon mobile bubble start" aria-label="Open sidebar" aria-expanded={drawer} onclick={()=>drawer=true}>
          <Menu size={21}/>{#if room.unread || room.newItems.length}<i></i>{/if}
        </button>
        <button class="topic bubble start" onclick={()=>open("details")} aria-label="Channel details">
          {#if room.channel.dm}<ArrowLeftRight size={20}/>{:else}<Hash size={20} strokeWidth={2.3}/>{/if}
          <h1 class="truncate"><span class:agent-name={room.channel.dm}>{title}</span></h1>
        </button>
        <div class="grow"></div>
        <button class="members bubble" aria-label="Members" onclick={()=>open("people")}>
          {#each room.members.slice(0,3) as member}
            <Avatar {room} {member} size={24}/>
          {/each}
          {#if room.members.length>3}<span class="more">+{room.members.length-3}</span>{/if}
        </button>
        <button class="icon bell bubble" aria-label="Channel notifications" onclick={()=>open("notifications")}>
          {#if !room.state.preferences.enabled || quiet}<BellOff size={17}/>{:else}<Bell size={17}/>{/if}
        </button>
        <div class="divider"></div>
        <button class="page-toggle bubble" class:selected={panel} aria-expanded={panel} aria-label={panel ? "Hide pages" : "Show pages"}
          onclick={()=>room.page ? togglePages() : open("pages")}>
          {#if panel}<PanelRightClose size={17} active="selected"/>{:else}<PanelRightOpen size={17}/>{/if}
          <span>Pages</span>
          {#if room.pages.length}<b>{room.pages.length}</b>{/if}
        </button>
        <button class="icon gear bubble end" aria-label="Channel settings" onclick={()=>open("details")}><Gear size={18}/></button>
      </header>
      {@render connection()}
    {:else}
      <div class="waiting" {@attach feedback("ChannelPlaceholder", () => ({ connected: room.connected, disconnected: room.disconnected }))}>
        <Mark size={38}/>
        {#if room.disconnected}
          <p>Couldn’t connect to {space.name}.</p><button class="btn" onclick={room.connect}>Try again</button>
        {:else if room.connected && room.channels.length}
          <p>{room.listsRoute ? `Lists are off in ${space.name}.` : `This channel isn’t available in ${space.name}.`}</p>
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
          hidden={!active || !isCurrent || (panel && (compact || expanded)) || drawer}
        />
      </div>
    {/each}
  </section>
  {#if pagesMounted && lastCurrent}
    <aside class="pages" class:animate={animatePanel} hidden={!panel} aria-label="Pages" inert={!panel || drawer}>
      {#if !compact && !expanded}
        <!-- WAI-ARIA window splitter: focusable separator is interactive. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
        <div role="separator" class="handle" aria-label="Resize pages" aria-orientation="vertical" tabindex="0" aria-valuemin={335} aria-valuenow={width}
          {@attach feedback("PageResizeHandle", () => ({ width, resizing: resize }))}
          ondblclick={()=>changeWidth(window.innerWidth*.345)}
          onpointerdown={e=>{ if (e.button !== 0 || !e.isPrimary) return; e.currentTarget.setPointerCapture(e.pointerId); resize=true; }}
          onkeydown={e=>{if(e.key==="ArrowLeft")changeWidth(width+20); if(e.key==="ArrowRight")changeWidth(width-20);}}></div>
      {/if}
      <Pages {room} {compact} {focus} visible={panel} bind:expanded close={closePages} onDraft={draft}
        pages={lastPages} current={lastCurrent}
        choose={page=>{ if (!source) room.openPage(page); }}/>
    </aside>
  {/if}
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
  {:else if room.notification}
    {@const note=room.notification}
    {@const sender=room.member(note.author)}
    {@const channel=room.channelById(note.channel)}
    {#if channel}
    <div class="toast notification" {@attach feedback("MessageNotification", () => ({ direct: !!channel.dm }))}>
      <a class="truncate" href={room.path(channel) + (note.thread ? `?thread=${note.thread}` : "")} onclick={e => { if (note.thread && channel.id === room.channelId) { e.preventDefault(); room.pendingThread = note.thread; } room.notification = null; }}><strong class:agent-name={sender.kind==="agent"}>{sender.name}</strong> <RichText {room} text={note.text||"New message"} inline/></a>
      <button aria-label="Dismiss" onclick={()=>room.notification=null}><X size={16}/></button>
    </div>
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
  .divider { width:1px; height:20px; flex:none; margin:0 8px; background:var(--line); }
  .members { display:flex; align-items:center; margin:0 10px; gap:3px; }
  .members .more { display:grid; place-items:center; background:var(--soft); border-radius:var(--avatar-radius); font-size:10px; color:var(--dim); height:24px; width:24px; font-weight:600; }
  .page-toggle { display:flex; align-items:center; gap:7px; padding:6px 9px; color:var(--dim); font-weight:540; font-size:13px; border-radius:8px; }
  .page-toggle:hover { background:var(--soft); }
  .page-toggle.selected { background:var(--accent-soft); color:var(--accent); }
  .page-toggle b { font-size:11px; font-weight:620; opacity:.8; }
  .pages { flex:0 0 var(--pane); position:relative; min-width:0; border-left:1px solid var(--line); background:var(--surface); }
  .handle { position:absolute; inset:0 auto 0 -4px; width:7px; cursor:col-resize; touch-action:none; z-index:2; }
  .handle:hover, .resizing .handle { background:var(--accent-soft); }
  .resizing { user-select:none; cursor:col-resize; }
  .resizing :global(iframe) { pointer-events:none; }
  .expanded .pages { position:absolute; inset:0; z-index:4; }
  .mobile, .scrim { display:none; }
  .toast { z-index:8; position:fixed; bottom:24px; left:50%; transform:translateX(-50%); background:var(--ink); color:var(--surface); border-radius:11px; box-shadow:var(--shadow); display:flex; width:max-content; max-width:min(420px, 94vw); padding:12px 16px; align-items:center; gap:15px; font-size:13px; }
  .notification { color:var(--ink); background:var(--surface); border:1px solid var(--edge); }
  .notification a { color:inherit; }
  .notice { display:flex; justify-content:center; gap:8px; background:var(--warning-bg); color:var(--warn); padding:6px; font-size:12px; }
  .waiting { display:grid; place-items:center; margin:auto; gap:18px; color:var(--muted); }
  .toast { animation:appear 160ms var(--ease-out-fast); }
  .panel { --page-entry:170ms; }
  .pages.animate { animation:slide-in var(--page-entry) var(--ease-out-fast); }
  /* Keep covered panes visible through the slide, then exclude them from focus and Feedback hits. */
  .expanded .sidebar, .expanded .chat { visibility:hidden; transition:visibility 0s var(--page-entry); }
  @keyframes slide-in { from { opacity:0; translate:var(--enter-x,10px) 0; } }
  @media(hover:hover) and (prefers-reduced-motion:no-preference) {
    .members :global(.avatar) { transition:translate 160ms var(--ease-settle); }
    .members:hover :global(.avatar) { translate:0 -2px; }
    .members:hover :global(.avatar:nth-child(2)) { transition-delay:20ms; }
    .members:hover :global(.avatar:nth-child(3)) { transition-delay:40ms; }
  }
  @media(max-width:1199px) { .sidebar { flex-basis:218px; } }
  @media(max-width:1049px) {
    .pages {position:absolute;inset:0 0 0 218px;z-index:3;}
    .panel .chat { visibility:hidden; transition:visibility 0s var(--page-entry); }
  }
  @media(max-width:1350px) { .panel .members {display:none;} }
  @media(max-width:950px) { .members {display:none;} }
  header .bubble { --tip-top:calc(100% + 7px); --tip-bottom:auto; --tip-origin:top; }
  header .gear { color:var(--ink); }
  @media(min-width:761px) {
    header { position:absolute; top:9px; right:14px; z-index:3; height:auto; padding:4px; border:1px solid var(--line); border-radius:13px; background:color-mix(in srgb,var(--surface) 93%,transparent); backdrop-filter:blur(12px); }
    .topic, header .grow { display:none; }
    .notice:not(.flat) { margin-top:var(--header); }
  }
  @media(max-width:760px) {
    .pages {inset:0; border:0;}
    .sidebar { position:fixed; inset:0 auto 0 0; width:min(315px,86%); display:none; z-index:6; padding-top:env(safe-area-inset-top); }
    .drawer .sidebar { display:block; --enter-x:-20px; animation:slide-in 165ms var(--ease-out-fast); }
    .scrim { display:block; background:#10241f4d; position:fixed; inset:0; z-index:5; }
    .mobile { display:flex; position:relative; }
    .mobile i { position:absolute; top:5px; right:3px; width:9px; height:9px; border-radius:50%; background:var(--accent); border:1px solid var(--surface); }
    header { gap:3px; padding:0 10px; }
    .topic { gap:3px; }
    .topic h1 { font-size:16px; }
    .members, .bell { display:none; }
    .divider { margin:0 4px; }
    .page-toggle { padding-inline:6px; }
  }
  @media(max-width:375px) { .page-toggle span { display:none; } }
</style>
