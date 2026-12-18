<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { privateCopy } from "./privateCopy.ts";
  import { Bell, Bot, Check, ChevronRight, ExternalLink, FileText, Mail, UserRoundPlus } from "@lucide/svelte";
  import { channelName, emailAddress, type Channel, type Member, type Session, type Space } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import { account, errorText } from "./api.ts";
  import AgentSettings from "./AgentSettings.svelte";
  import Avatar from "./Avatar.svelte";
  import AvatarEditor from "./AvatarEditor.svelte";
  import CopyField from "./CopyField.svelte";
  import Modal from "./Modal.svelte";
  import Notifications from "./Notifications.svelte";

  let {
    room,
    space,
    session,
    dialog,
    target,
    open,
    close,
    switchSpace,
    mention,
  }: {
    room: Room;
    space: Space;
    session: Session;
    dialog: string;
    target: string;
    open: (dialog: string, target?: string) => void;
    close: () => void;
    switchSpace: (session: Session, id?: string) => Promise<void>;
    mention: (member: Member) => void;
  } = $props();
  const member = $derived(room.member(target));
  const channel = $derived(room.channel);
  const pageAgent = $derived(
    room.state.integrations.find(i => i.direct && room.agentStatus(i.agent).online) ??
      room.state.integrations.find(i => i.direct && !i.needsToken),
  );
  const titles: Record<string, string> = $derived({
    people: "Workspace members",
    member: member.kind === "agent" ? "Agent settings" : target === room.user ? "Your profile" : "Member",
    agent: "Add an agent",
    create: "New workspace",
    notifications: "Notifications",
    channel: "New channel",
    details: "Channel details",
    pages: "Channel pages",
    emoji: "Add custom emoji",
    invite: "Invite someone",
  });
  let name = $state("");
  let description = $state("");
  let image = $state<FileList>();
  let error = $state("");
  let busy = $state(false);
  let invitation = $state("");
  const link = $derived(`${location.origin}/#invite=${invitation}`);
  let copied = $state(false);

  async function invite() {
    busy = true;
    error = "";
    copied = false;
    try {
      const { token } = await room.call<{ token: string }>("invite", {});
      invitation = token;
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
  onMount(() => {
    if (dialog === "invite") void invite();
  });
  async function create(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    error = "";
    try {
      if (dialog === "create") {
        const next = await account("create", { name });
        await switchSpace(next, next.opened);
      } else if (dialog === "channel") {
        const channel = await room.call<Channel>("channels", { name, description });
        // The HTTP response can beat the channel list on the socket.
        if (!room.channels.some(c => c.id === channel.id))
          room.state = { ...room.state, channels: [...room.channels, channel] };
        await goto(room.path(channel));
      } else if (dialog === "emoji" && image?.[0]) {
        const data = new FormData();
        data.set("name", name);
        data.set("file", image[0]);
        await room.call("emoji", data);
        room.toast(`Added :${name.toLowerCase()}: to ${space.name}`);
      }
      close();
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(link);
      copied = true;
    } catch {
      error = "Select the link above to copy it manually.";
    }
  }
</script>
<Modal title={titles[dialog]} {close}>
  {#if dialog==="notifications"}
    <Notifications {room} {close}/>
  {:else if dialog==="agent" || (dialog==="member" && member.kind==="agent")}
    <AgentSettings {room} {target} {close} {mention}/>
  {:else if dialog==="invite"}
    <div class="stack" {@attach feedback("InvitePeople", () => ({ busy, copied }))}>
      <p>Share this one-time link to join <b>{space.name}</b>. It expires in seven days.</p>
      {#if invitation}
        <input class="field" readonly aria-label="Invitation link" {...privateCopy(link, invitation)}/>
      {/if}
      <p class="hint">Members can read every channel and all agent conversations.</p>
      <button class="btn primary" disabled={!invitation||busy} onclick={copyInvite}>
        {#if copied}<Check size={16}/>Copied{:else}{busy?"Creating link…":"Copy invite link"}{/if}
      </button>
      <button class="link" disabled={busy} onclick={invite}>Create another link</button>
    </div>
  {:else if dialog==="channel" || dialog==="create" || dialog==="emoji"}
    <form class="stack" onsubmit={create} {@attach feedback("Create", () => ({ dialog, busy }))}>
      {#if dialog==="channel"}
        <label class="label">Channel name<input class="field" required bind:value={name} maxlength="48" placeholder="trip-planning"/></label>
        <label class="label">Description (optional)<input class="field" bind:value={description} maxlength="200" placeholder="What’s this channel for?"/></label>
        <p class="hint">Everyone in {space.name} can read and post here.</p>
      {:else if dialog==="create"}
        <label class="label">Workspace name<input class="field" required bind:value={name} maxlength="60" placeholder="e.g. North Studio"/></label>
        <p class="hint">Invite people and add agents once the workspace is ready.</p>
      {:else}
        <label class="label">Emoji name<input class="field" required bind:value={name} maxlength="32" placeholder="party_parrot"/></label>
        <label class="label">Image<input class="field" type="file" required accept="image/png,image/jpeg,image/gif,image/webp,image/avif" bind:files={image}/></label>
        <p class="hint">Use an image up to 512 KB. Everyone can use it in messages and reactions.</p>
      {/if}
      <button class="btn primary" disabled={busy || !name.trim()}>{dialog==="emoji"?"Add emoji":dialog==="channel"?"Create channel":"Create workspace"}</button>
    </form>
  {:else if dialog==="member"}
    <div class="stack" {@attach feedback("MemberProfile", () => ({ self: member.id===room.user }))}>
      <div class="row">
        {#if member.id===room.user && session.local}
          <AvatarEditor profile={{room, member}} bind:error/>
        {:else}
          <Avatar {room} {member} size={60} online={room.presence.online.includes(member.id)}/>
        {/if}
        <div class="grow">
          <h3>{member.name}</h3><span class="muted">@{member.handle}</span>
          {#if member.id===room.user}<p class="hint">{session.user?.email}</p>{/if}
        </div>
      </div>
      {#if member.id===room.user}
        {#if session.editUrl}
          <a class="btn" target="_blank" rel="noopener noreferrer" href={session.editUrl}>
            <ExternalLink size={16}/>Edit profile on Auth
          </a>
        {/if}
        <button class="btn" onclick={()=>open("notifications")}><Bell size={16}/>Notifications</button>
      {:else if channel && !channel.dm}
        <button class="btn primary" onclick={()=>mention(member)}>Mention in #{channel.name}</button>
      {/if}
    </div>
  {:else if dialog==="people"}
    <div class="stack" {@attach feedback("Members", () => ({ count: room.members.length }))}>
      <div class="members">
        {#each room.members as item}
          <button class="menu-item" onclick={()=>open("member",item.id)}>
            <Avatar {room} member={item} size={32} online={room.presence.online.includes(item.id)}/>
            <b class="grow truncate" class:agent-name={item.kind==="agent"}>{item.name}</b>
            {#if item.kind==="agent"}<Bot size={16}/>{/if}<ChevronRight size={14}/>
          </button>
        {/each}
      </div>
      <div class="row between">
        <button class="btn" onclick={()=>open("agent")}><Bot size={16}/>Add agent</button>
        <button class="btn primary" onclick={()=>open("invite")}><UserRoundPlus size={16}/>Invite people</button>
      </div>
    </div>
  {:else if dialog==="details" && channel}
    <div class="stack" {@attach feedback("ChannelDetails", () => ({ dm: !!channel?.dm }))}>
      <h3 class:agent-name={channel.dm}>{channel.dm?"":"#"}{channelName(channel,room.members)}</h3>
      {#if channel.description}<p class="muted">{channel.description}</p>{/if}
      <hr/>
      {#if !channel.dm}
        <div class="label" {@attach feedback("ChannelEmail")}>
          <span class="row"><Mail size={16}/>Channel email</span>
          <CopyField value={emailAddress(channel.name)} label="Copy channel email"/>
          <small>You can also use chat+ in place of speakeasy+. If you have multiple channels with this name, use the workspace address.</small>
          <CopyField value={emailAddress(channel.name, space.slug)} label="Copy workspace-specific channel email"/>
          <small>{location.hostname === "speakeasy.stf.lol"
            ? "Forward from your account email. Attach up to 10 files, 8 MiB total including the message."
            : "Incoming mail only reaches channels on speakeasy.stf.lol."}</small>
        </div>
        <hr/>
      {/if}
      <button class="menu-item" onclick={()=>open("notifications")}><Bell size={16}/>Notifications</button>
      <button class="menu-item" onclick={()=>open("people")}><UserRoundPlus size={16}/>Workspace members</button>
    </div>
  {:else if dialog==="pages"}
    <div class="stack" {@attach feedback("ChannelPages", () => ({ hasAgent: !!pageAgent }))}>
      <FileText size={32} color="var(--accent)"/>
      <p>Ask an agent to publish a page in this channel. It will appear beside your conversation and update as you work.</p>
      {#if !pageAgent}
        <button class="btn primary" onclick={()=>open("agent")}>Add an agent</button>
      {:else if channel && !channel.dm}
        <button class="btn" onclick={()=>mention(room.member(pageAgent!.agent))}>Mention <span class="agent-name truncate">{room.member(pageAgent.agent).name}</span></button>
      {/if}
    </div>
  {/if}
  {#if error}<div class="error" role="alert">{error}</div>{/if}
</Modal>
<style>
  p,h3 { overflow-wrap:anywhere; }
  h3 { font-size:17px; }
  p { font-size:13px; }
  .hint { font-size:12px; }
  .error { margin-top:10px; }
  .members { margin-inline:-9px; }
  .stack :global(.menu-item) {padding-block:6px;}
  .link {font-size:13px;}
</style>
