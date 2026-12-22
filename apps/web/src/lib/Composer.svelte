<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { flushSync } from "svelte";
  import { MessageSquarePlus } from "@whimsical-icons/lucide-svelte";
  import { channelName, type Message } from "@repo/shared";
  import DraftComposer from "./DraftComposer.svelte";
  import RichText from "./RichText.svelte";
  import TypingIndicator from "./TypingIndicator.svelte";
  import type { Dialog } from "./dialogs.ts";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    channelId,
    open,
    jump,
    sent,
  }: {
    room: Room;
    channelId: string;
    open: (dialog: Dialog, target?: string) => void;
    jump?: (seq: number) => void;
    sent: () => void;
  } = $props();
  const mobile = new MediaQuery("(max-width: 760px)");
  let expanded = $state(false);
  const collapsed = $derived(mobile.current && !expanded);
  let editor = $state<DraftComposer>();
  let hasDraft = $state(false);
  let editing = $state(false);
  let replying = $state(false);
  let pickerOpen = $state(false);

  const channel = $derived(room.channelById(channelId));
  const statuses = $derived(Object.entries(room.presence.activity[channelId] ?? {}));
  const typing = $derived(room.typingForChannel(channelId));
  const waiting = $derived(
    room.state.integrations.filter(
      i => i.waiting?.includes(channelId) && !room.presence.activity[channelId]?.[i.agent]
        && !room.state.progress?.some(p => p.agent === i.agent && p.channel === channelId),
    ),
  );

  function expand() {
    // Keep focus in the tap gesture for iOS. Only flush when clearing inert from the collapsed state.
    if (collapsed) flushSync(() => (expanded = true));
    else expanded = true;
  }
  export function collapse() {
    if (mobile.current && !pickerOpen && !editor?.containsFocus()) {
      editor?.collapseTools();
      expanded = false;
    }
  }
  export function draft(value: string, message?: Message) {
    editor?.draft(value, message);
  }
  export function edit(message: Message) {
    editor?.edit(message);
  }
  export function insert(value: string) {
    editor?.insert(value);
  }
  export function attach(items: File[]) {
    editor?.attach(items);
  }
</script>

<div class="bottom">
  {#each statuses as [id, activity]}
    <div class="activity" {@attach feedback("AgentActivity", () => ({ waiting: false }))}>
      <i aria-hidden="true"></i><b class="agent-name">{room.member(id).name}</b><span class="truncate"><RichText {room} text={activity} inline/></span>
    </div>
  {/each}
  {#if room.connected && !channel?.stopped}
    {#each waiting as info}
      {@const reason = room.agentStatus(info.agent).reason}
      {#if reason}
        <div class="activity" {@attach feedback("AgentActivity", () => ({ waiting: true, paused: !!info.paused }))}>
          <button class="link truncate" onclick={() => open("member", info.agent)}><span class="agent-name">{room.member(info.agent).name}</span></button>
          <span>{reason}.</span>
          {#if info.paused}
            <button class="link" onclick={() => room.call("pause", { agent: info.agent, paused: false }).catch(room.report)}>Resume</button>
          {/if}
        </div>
      {/if}
    {/each}
  {/if}
  {#if channel?.stopped}
    <div class="stopped" {@attach feedback("AgentsPaused", () => ({ canResume: !!channel?.dm }))}>
      Agents paused after consecutive replies.
      {#if !channel?.dm && typing.length}
    <TypingIndicator {room} entries={typing} {jump}/>
  {/if}
  {#if channel?.dm}
        <button class="link" onclick={() => room.call("continue", { channel: channelId }).catch(room.report)}>Let them continue</button>
      {:else}Send a message to continue.{/if}
    </div>
  {/if}
  {#if !channel?.dm && typing.length}
    <TypingIndicator {room} entries={typing} {jump}/>
  {/if}
  {#if channel?.dm}
    <div class="public" {@attach feedback("Composer", () => ({ readOnly: true }))}>Only <span class="agent-name">{channelName(channel, room.members)}</span> can post here. Everyone can read along.</div>
  {:else}
    <div class="dock" class:collapsed>
      {#if collapsed}
        <button class="compose" {@attach feedback("ComposeButton")} aria-label={hasDraft ? "Resume draft" : "Compose message"}
          onclick={() => editor?.focus()}>
          <MessageSquarePlus size={24}/>
        </button>
      {/if}
      <div class="editor" {@attach feedback("Composer", () => ({ editing, replying, readOnly: false }))}>
        <DraftComposer
          bind:this={editor}
          {room}
          {channelId}
          {open}
          {collapsed}
          onExpand={expand}
          onSent={sent}
          bind:hasDraft
          bind:isEditing={editing}
          bind:isReplying={replying}
          bind:pickerOpen
        />
      </div>
    </div>
  {/if}
</div>

<style>
  .bottom { margin:7px 23px max(21px,var(--safe-bottom,env(safe-area-inset-bottom))); }
  .activity { display:flex; gap:6px; color:var(--muted); font-size:12px; padding:4px 8px; align-items:center; background:var(--surface); border-radius:9px; margin-bottom:6px; }
  .activity i { background:var(--accent); width:6px; height:6px; border-radius:50%; animation:pulse 1.5s infinite; }
  @keyframes pulse { 50% { opacity:.2; } }
  .stopped, .public { padding:12px; border-radius:9px; text-align:center; font-size:12px; margin-bottom:6px; }
  .stopped { color:var(--warn); background:var(--warning-bg); }
  .public { background:var(--soft); color:var(--muted); }
  @media (max-width:760px) {
    .bottom { margin:5px 11px max(11px,var(--safe-bottom,env(safe-area-inset-bottom))); }
    .bottom:has(.dock:not(.collapsed)) { margin-inline:env(safe-area-inset-left) env(safe-area-inset-right); }
    .bottom:has(.collapsed) { pointer-events:none; }
    .bottom > :not(.dock), .compose { pointer-events:auto; }
    .dock { position:relative; min-height:50px; }
    .dock::before {
      content:""; position:absolute; inset:0; border:1px solid transparent; border-radius:15px;
      background:var(--surface); box-shadow:var(--shadow); backdrop-filter:blur(18px) saturate(160%);
      transition:left 180ms var(--ease-out-fast),border-radius 180ms,background 180ms;
    }
    .collapsed::before {
      left:calc(100% - 50px); border-radius:50px; border-color:color-mix(in srgb,var(--accent) 38%,var(--line));
      background:linear-gradient(145deg,#ffffff21,transparent),color-mix(in srgb,var(--surface) 70%,transparent);
      box-shadow:inset 0 1px 0 #ffffff38,0 3px 14px #0002;
    }
    .compose {
      position:absolute; inset:0 0 auto auto; display:grid; place-items:center; width:50px; height:50px;
      color:var(--accent); border-radius:50%; transition:scale 120ms var(--ease-settle);
    }
    @media (prefers-reduced-motion:no-preference) { .compose:active { scale:.92; } }
    .editor { transition:opacity 85ms 95ms; }
    .collapsed .editor { position:absolute; inset:auto 0 0; opacity:0; pointer-events:none; transition-delay:0ms; }
  }
</style>
