<script lang="ts">
  import { untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Bell, Bot, ChevronRight, ExternalLink, FileText, LogOut, Mail, Trash2, UserRoundPlus } from "@whimsical-icons/lucide-svelte";
  import { channelName, emailAddress, type Channel, type Member, type Session, type Space } from "@repo/shared";
  import type { Dialog, SettingsDialog } from "./dialogs.ts";
  import { errorText, request, saveAvatar, saveIcon } from "./api.ts";
  import type { Room } from "./room.svelte.ts";
  import AgentSettings from "./AgentSettings.svelte";
  import Avatar from "./Avatar.svelte";
  import AvatarEditor from "./AvatarEditor.svelte";
  import ChannelFields from "./ChannelFields.svelte";
  import Confirm from "./Confirm.svelte";
  import CopyField from "./CopyField.svelte";
  import CreateDialog from "./CreateDialog.svelte";
  import CreateWorkspace, { tripDetail } from "./CreateWorkspace.svelte";
  import InviteDialog from "./InviteDialog.svelte";
  import Modal from "./Modal.svelte";
  import NotifyRule from "./NotifyRule.svelte";
  import Notifications from "./Notifications.svelte";
  import SpaceIcon from "./SpaceIcon.svelte";
  import Switch from "./Switch.svelte";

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
    dialog: SettingsDialog;
    target: string;
    open: (dialog: Dialog, target?: string) => void;
    close: () => void;
    switchSpace: (session: Session, id?: string) => Promise<void>;
    mention: (member: Member) => void;
  } = $props();
  const member = $derived(room.member(target));
  const channel = $derived(room.channel);
  const hasPageAgent = $derived(room.state.integrations.some(i => i.direct && !i.needsToken));
  const titles: Record<SettingsDialog, string> = $derived({
    people: "Workspace members",
    member: member.kind === "agent" ? "Agent settings" : target === room.user ? "Your profile" : "Member",
    agent: "Add an agent",
    create: "New workspace",
    notifications: "Notifications",
    channel: "New channel",
    details: channel ? (channel.dm ? "" : "#") + channelName(channel, room.everyone) : space.name,
    pages: "Channel pages",
    emoji: "Add custom emoji",
    invite: "Invite someone",
    workspace: "Workspace settings",
  });
  let confirming = $state<"remove" | "leave" | "delete">();
  let channelDraft = $state(untrack(() => ({ name: room.channel?.name ?? "", description: room.channel?.description ?? "" })));
  let spaceName = $state(untrack(() => space.name));
  let busy = $state(false);
  let saveError = $state("");
  const channelChanged = $derived(!!channelDraft.name.trim() &&
    (channelDraft.name !== channel?.name || channelDraft.description.trim() !== channel?.description));

  async function save(event: SubmitEvent, write: () => Promise<unknown>) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    saveError = "";
    try {
      await write();
    } catch (error) {
      saveError = errorText(error);
    } finally {
      busy = false;
    }
  }
  const saveChannel = (event: SubmitEvent) => save(event, async () => {
    const { name, description } = await room.call<Channel>("channels", { channel: room.channelId, ...channelDraft }, "PATCH");
    channelDraft = { name, description };
  });
  const rename = (event: SubmitEvent) => save(event, async () => {
    const spaces = await request<Space[]>("/api/account/workspace-name", { id: space.id, name: spaceName });
    await switchSpace({ ...session, spaces });
  });
  async function deleteChannel() {
    const { channelId, channels } = room;
    await room.call("channels", { channel: channelId }, "DELETE");
    const next = channels.find(item => item.id !== channelId && !item.dm);
    if (next) await goto(room.path(next), { replace: true });
    close();
  }
  async function remove() {
    await room.call("remove-member", { member: member.id });
    open("people");
  }
  let avatarError = $state("");
  let iconError = $state("");
  // The switch answers the tap. Taps are saved in order, and only the last one reports back.
  let trip = $state<boolean>();
  let tripError = $state("");
  let tripTaps = 0;
  let tripWrites = Promise.resolve();
  function setTrip(next: boolean) {
    const tap = ++tripTaps;
    trip = next;
    tripError = "";
    tripWrites = tripWrites.then(() => room.call("features", { trip: next })).then(
      () => {
        // The workspace leads again once it shows the save, or shortly after if someone changed it back.
        const follow = () => {
          if (tap === tripTaps) trip = undefined;
        };
        if (!!room.trip === next) follow();
        else setTimeout(follow, 1500);
      },
      error => {
        if (tap !== tripTaps) return;
        trip = undefined;
        tripError = errorText(error);
      },
    );
  }
</script>

<Modal title={titles[dialog]} {close}>
  {#if dialog === "notifications"}
    <Notifications {room} {session} {close}/>
  {:else if dialog === "agent" || (dialog === "member" && member.kind === "agent")}
    <AgentSettings {room} {target} remove={() => (confirming = "remove")} {close}/>
  {:else if dialog === "invite"}
    <InviteDialog {room} {space}/>
  {:else if dialog === "create"}
    <CreateWorkspace done={async (next, opened) => { await switchSpace(next, opened); close(); }}/>
  {:else if dialog === "channel" || dialog === "emoji"}
    <CreateDialog {room} {space} kind={dialog} {close}/>
  {:else if dialog === "member"}
    <div class="stack" {@attach feedback("MemberProfile", () => ({ self: member.id === room.user }))}>
      <div class="row">
        {#if member.id === room.user && session.local}
          <AvatarEditor label={member.avatar ? "Replace avatar" : "Upload avatar"} save={png => saveAvatar(room.space.id, member.id, png)} bind:error={avatarError}>
            <Avatar {room} {member} size={60}/>
          </AvatarEditor>
        {:else}
          <Avatar {room} {member} size={60} online={room.presence.online.includes(member.id)}/>
        {/if}
        <div class="grow">
          <h3>{member.name}</h3><span class="muted">@{member.handle}</span>
          {#if member.id === room.user}<p class="hint">{session.user?.email}</p>{/if}
        </div>
      </div>
      {#if member.id === room.user}
        {#if session.editUrl}
          <a class="btn" target="_blank" rel="noopener noreferrer" href={session.editUrl}>
            <ExternalLink size={16}/>Edit profile on Auth
          </a>
        {/if}
        <button class="btn" onclick={() => open("notifications")}><Bell size={16}/>Notifications</button>
        <button class="btn" onclick={() => (confirming = "leave")}><LogOut size={16}/>Leave {space.name}</button>
      {:else if member.removed}
        <p class="hint">No longer in this workspace.</p>
      {:else}
        {#if channel && !channel.dm}
          <button class="btn primary" onclick={() => mention(member)}>Mention in #{channel.name}</button>
        {/if}
        {#if room.admin}
          <button class="btn" onclick={() => (confirming = "remove")}><Trash2 size={16}/>Remove from workspace</button>
        {/if}
      {/if}
      {#if avatarError}<div class="error" role="alert">{avatarError}</div>{/if}
    </div>
  {:else if dialog === "people"}
    <div class="stack" {@attach feedback("Members", () => ({ count: room.members.length }))}>
      <div class="members">
        {#each room.members as item (item.id)}
          <button class="menu-item" onclick={() => open("member", item.id)}>
            <Avatar {room} member={item} size={32} online={room.presence.online.includes(item.id)}/>
            <b class="grow truncate" class:agent-name={item.kind === "agent"}>{item.name}</b>
            {#if item.kind === "agent"}<Bot size={16}/>{/if}<ChevronRight size={14}/>
          </button>
        {/each}
      </div>
      <div class="row between">
        <button class="btn" onclick={() => open("agent")}><Bot size={16}/>Add agent</button>
        <button class="btn primary" onclick={() => open("invite")}><UserRoundPlus size={16}/>Invite people</button>
      </div>
    </div>
  {:else if dialog === "details" && channel}
    <div class="stack" {@attach feedback("ChannelDetails", () => ({ dm: !!channel?.dm }))}>
      {#if !channel.dm}
        <form class="stack" onsubmit={saveChannel}>
          <ChannelFields bind:name={channelDraft.name} bind:description={channelDraft.description}/>
          {#if saveError}<div class="error" role="alert">{saveError}</div>{/if}
          {#if channelChanged}<button class="btn primary" disabled={busy}>Save</button>{/if}
        </form>
        <hr/>
      {/if}
      <div class="label"><span class="row"><Bell size={16}/>Notifications</span></div>
      <NotifyRule {room} {channel}/>
      <hr/>
      {#if !channel.dm}
        <div class="label" {@attach feedback("ChannelEmail")}>
          <span class="row"><Mail size={16}/>Channel email</span>
          <CopyField value={emailAddress(channel.name, space.slug)} label="Copy channel email"/>
          <small>Mail sent here shows up as a message.</small>
        </div>
        <hr/>
      {/if}
      <button class="menu-item" onclick={() => open("notifications")}><Bell size={16}/>Workspace notifications</button>
      <button class="menu-item" onclick={() => open("people")}><UserRoundPlus size={16}/>Workspace members</button>
      {#if !channel.dm && room.admin}
        <button class="menu-item danger" onclick={() => (confirming = "delete")}><Trash2 size={16}/>Delete channel</button>
      {/if}
    </div>
  {:else if dialog === "workspace"}
    <div class="stack" {@attach feedback("WorkspaceSettings", () => ({ trip: !!room.trip }))}>
      {#if room.admin}
        <form class="row" onsubmit={rename}>
          <AvatarEditor label={space.icon ? "Replace workspace icon" : "Upload workspace icon"} bind:error={iconError}
            save={async png => switchSpace({ ...session, spaces: await saveIcon(space.id, png) })}>
            <SpaceIcon {space} size={60}/>
          </AvatarEditor>
          <input class="field grow" aria-label="Workspace name" required maxlength="60" bind:value={spaceName}/>
          {#if spaceName.trim() && spaceName.trim() !== space.name}<button class="btn primary" disabled={busy}>Save</button>{/if}
        </form>
        {#if saveError}<div class="error" role="alert">{saveError}</div>{/if}
        {#if iconError}<div class="error" role="alert">{iconError}</div>{/if}
      {/if}
      <Switch title="Trip planning" detail={tripDetail}
        checked={trip ?? !!room.trip} change={setTrip}/>
      {#if tripError}<div class="error" role="alert">{tripError}</div>{/if}
      <button class="menu-item" onclick={() => (confirming = "leave")}><LogOut size={16}/>Leave {space.name}</button>
    </div>
  {:else if dialog === "pages"}
    <div class="stack" {@attach feedback("ChannelPages", () => ({ hasAgent: hasPageAgent }))}>
      <FileText size={32} color="var(--accent)"/>
      <p>Pages published in this channel appear beside the conversation and update as you work.</p>
      {#if !hasPageAgent}
        <button class="btn primary" onclick={() => open("agent")}>Add an agent</button>
      {/if}
    </div>
  {/if}
</Modal>

{#if confirming === "leave"}
  <Confirm title={`Leave ${space.name}?`} action="Leave" run={() => room.leave()} close={() => (confirming = undefined)}>
    <p>Your agents leave with you. What you wrote stays, and you need a new invite to come back.</p>
  </Confirm>
{:else if confirming === "remove"}
  <Confirm title={`Remove ${member.name}?`} action="Remove" run={remove} close={() => (confirming = undefined)}>
    <p>
      {member.kind === "agent" ? "It" : "They and their agents"} can no longer read or post in {space.name}. What {member.kind === "agent" ? "it" : "they"} wrote stays.
      {#if member.kind === "human"}Open invite links stop working too.{/if}
    </p>
  </Confirm>
{:else if confirming === "delete" && channel}
  <Confirm title={`Delete #${channel.name}?`} action="Delete" run={deleteChannel} close={() => (confirming = undefined)}>
    <p>Every message, file and page in it goes for everyone. This can’t be undone.</p>
  </Confirm>
{/if}

<style>
  p, h3 { overflow-wrap: anywhere; }
  h3 { font-size: 17px; }
  p { font-size: 13px; }
  .hint { font-size: 12px; }
  .members { margin-inline: -9px; }
  .stack :global(.menu-item) { padding-block: 6px; }
</style>
