<script lang="ts">
  import { ChevronDown, ChevronsUpDown } from "@lucide/svelte";
  import {
    ArrowLeftRight,
    Bell,
    BellOff,
    Bot,
    Check,
    Hash,
    Headphones,
    Icon,
    LogOut,
    MessageSquarePlus,
    Plus,
    Settings,
    UserRound,
    UserRoundPlus,
    X,
  } from "./icons/index.ts";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { finishGesture } from "./icons/player.ts";
  import { popover } from "./popover.ts";
  import { channelName, type Channel, type Session, type Space } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import ThemePicker from "./ThemePicker.svelte";
  import Mark from "./Mark.svelte";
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
    open: (dialog: string, target?: string) => void;
    logout: () => Promise<void>;
    close: () => void;
  } = $props();
  let menu = $state(false);
  let profile = $state(false);
  const direct = $derived(room.channels.filter(c => c.dm));
  const people = $derived(room.members.filter(m => m.kind === "human"));
  const agents = $derived(room.members.filter(m => m.kind === "agent"));
  function hide() {
    menu = false;
    profile = false;
  }
  function show(dialog: string, target?: string) {
    hide();
    open(dialog, target);
  }
</script>
<svelte:document onkeydown={e=>{if (!e.defaultPrevented && e.key==="Escape" && (menu||profile)) {e.preventDefault();hide();}}}/>

{#snippet link(channel:Channel)}
  <a href={room.path(channel)} class="channel" class:current={room.channelId===channel.id} class:unread={!!channel.unread}
    aria-current={room.channel?.id===channel.id ? "page" : undefined} title={channel.dm ? "Public agent conversation" : channel.description}
    onclick={close}>
    {#if channel.dm}<Icon draw={ArrowLeftRight} size={16}/>{:else}<Icon draw={Hash} size={16} strokeWidth={2.1}/>{/if}
    <span class="grow truncate" class:agent-name={channel.dm}>{channelName(channel,room.members)}</span>
    {#if room.presence.huddles[channel.id]}
      {@const people=room.presence.huddles[channel.id].participants}
      <span class="live" {@attach feedback("HuddleBadge", () => ({ count: people.length }))} title={people.map(p=>room.member(p.member).name).join(", ")} aria-label={people.length+" in huddle"}>
        <Icon draw={Headphones} size={15}/>{people.length}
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
    <button class="workspace" aria-expanded={menu} aria-label="Switch workspace" onclick={()=>menu=!menu}>
      <Mark size={30}/>
      <span class="grow truncate">{space.name}</span><ChevronsUpDown size={16}/>
    </button>
    <button class="icon hide" aria-label="Close navigation" onclick={close}><Icon draw={X} size={18}/></button>
    {#if menu}
      <div {@attach popover} out:finishGesture class="popover spaces" {@attach feedback("WorkspaceMenu", () => ({ count: session.spaces.length }))}>
        <div class="heading">Workspaces</div>
        {#each session.spaces as item}
          <a class="menu-item" href={`/${encodeURIComponent(item.slug)}`} aria-current={item.id===space.id ? "true" : undefined} onclick={hide}>
            <span class="grow truncate">{item.name}</span>
            {#if item.id===space.id}<Icon draw={Check} size={16}/>{/if}
          </a>
        {/each}
        <hr/>
        <button class="menu-item" onclick={()=>show("create")}><Icon draw={Plus} size={16}/>New workspace</button>
        <button class="menu-item" onclick={()=>show("invite")}><Icon draw={UserRoundPlus} size={16}/>Invite someone</button>
        <button class="menu-item" onclick={()=>show("people")}><Icon draw={Bot} size={16}/>Manage members</button>
        {#if session.role === "stefan"}
          <button class="menu-item" onclick={()=>show("workspaces")}><Icon draw={Settings} size={16}/>Manage workspaces</button>
        {/if}
      </div>
    {/if}
  </div>
  <div class="groups">
    <section aria-label="Channels" {@attach feedback("Channels", () => ({ count: room.channels.length - direct.length }))}>
      <div class="heading">Channels<button class="icon tiny" aria-label="Create channel" title="Create channel" onclick={()=>show("channel")}><Icon draw={Plus} size={16}/></button></div>
      {#each room.channels.filter(c=>!c.dm) as channel (channel.id)}{@render link(channel)}{/each}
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
        <button class="icon tiny" aria-label="Add agent" title="Add agent" onclick={()=>show("agent")}><Icon draw={Plus} size={16}/></button>
      </div>
      {#each agents as member (member.id)}
        {@const status = room.agentStatus(member.id)}
        <button class="person" onclick={()=>show("member",member.id)} title={`${member.name} · ${status.label}`}>
          <Avatar {room} {member} size={25} online={!!status.online} ring="var(--side)"/>
          <span class="agent-name grow truncate">{member.name}</span>
          <small class="truncate" {@attach feedback("AgentStatus", () => ({ online: !!status.online }))}>{status.label}</small>
        </button>
      {:else}
        <button class="add" onclick={()=>show("agent")}><Icon draw={Bot} size={17}/>Add an agent</button>
      {/each}
    </section>
    <section aria-label="People" {@attach feedback("People", () => ({ count: people.length }))}>
      <div class="heading">
        <button onclick={()=>show("people")}>People</button>
        <button class="icon tiny" title="Invite someone" aria-label="Invite someone" onclick={()=>show("invite")}><Icon draw={UserRoundPlus} size={15}/></button>
      </div>
      {#each people as member (member.id)}
        <button class="person" onclick={()=>show("member",member.id)} title={member.name}>
          <Avatar {room} {member} size={25} online={room.presence.online.includes(member.id)} ring="var(--side)"/>
          <span class="truncate">{member.name}</span>{#if member.id === room.user}<small>you</small>{/if}
        </button>
      {/each}
      <button class="add" onclick={()=>show("invite")}><Icon draw={Plus} size={16}/>Invite people</button>
    </section>
  </div>
  <footer {@attach feedback("AccountBar", () => ({ connected: room.connected }))}>
    <button class="profile" aria-label="Account menu" aria-expanded={profile} onclick={()=>profile=!profile}>
      <Avatar {room} member={room.me} size={31} online={room.connected} ring="var(--side)"/>
      <span class="truncate">{session.user?.name}</span><ChevronDown size={14}/>
    </button>
    <button class="icon" aria-label="Notification settings" title="Notification settings" onclick={()=>show("notifications")}>
      {#if room.state.preferences.enabled}<Icon draw={Bell} size={17}/>{:else}<Icon draw={BellOff} size={17}/>{/if}
    </button>
    {#if profile}
      <div {@attach popover} out:finishGesture class="popover account" {@attach feedback("AccountMenu", () => ({ feedbackEnabled: !!globalThis.__feedbackEngine }))}>
        <div class="address truncate">{session.local ? "Local development" : session.user?.email}</div>
        <ThemePicker/>
        <hr/>
        <button class="menu-item" onclick={()=>show("member",room.user)}><Icon draw={UserRound} size={16}/>Your profile</button>
        <button class="menu-item" onclick={()=>show("notifications")}><Icon draw={Bell} size={16}/>Notifications</button>
        {#if globalThis.__feedbackEngine}
          <button class="menu-item" onclick={()=>{hide();close();globalThis.__feedbackEngine?.countdown();}}>
            <Icon draw={MessageSquarePlus} size={16}/>Send feedback
          </button>
        {/if}
        <button class="menu-item" onclick={()=>{hide();logout().catch(room.report);}}><Icon draw={LogOut} size={16}/>{session.local ? "Switch person" : "Sign out"}</button>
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
  @media(prefers-reduced-motion:no-preference) {
    .person :global(.avatar:not(:has(svg))) { transition:transform 180ms var(--ease-settle); }
    .person:hover :global(.avatar:not(:has(svg))) { transform:rotate(-4deg) scale(1.06); }
    .person:active :global(.avatar:not(:has(svg))) { transform:scale(.9); transition-duration:65ms; }
  }
  @media(max-width:760px) {
    .hide { display:flex; }
    .groups { padding:15px 15px 28px; }
    .person,.channel,.add { min-height:40px; font-size:15px; }
    .heading { font-size:13px; }
  }
</style>
