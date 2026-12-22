<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ArrowLeftRight, FileText, Hash, Paperclip, X } from "@whimsical-icons/lucide-svelte";
  import { channelName, type Channel, type Message } from "@repo/shared";
  import { time } from "./api.ts";
  import Avatar from "./Avatar.svelte";
  import RichText from "./RichText.svelte";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    message,
    channel,
    dismiss,
  }: {
    room: Room;
    message: Message;
    channel: Channel;
    dismiss: () => void;
  } = $props();

  const sender = $derived(room.member(message.author));
  const href = $derived(room.messagePath(message) || room.path(channel));

  // Long enough to read, and it waits while someone points at it.
  let held = $state(false);
  $effect(() => {
    if (held || !message) return;
    const timer = setTimeout(dismiss, 6000);
    return () => clearTimeout(timer);
  });

  function open(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      dismiss();
      return;
    }
    if (room.active && channel.id === room.channelId) {
      event.preventDefault();
      room.openMessage({ seq: message.seq, thread: message.thread, channelId: channel.id });
    }
    dismiss();
  }
</script>

<div
  class="notification-card"
  role="status"
  aria-live="polite"
  onpointerenter={() => (held = true)}
  onpointerleave={() => (held = false)}
  onfocusin={() => (held = true)}
  onfocusout={() => (held = false)}
  {@attach feedback("MessageNotification", () => ({
    direct: !!channel.dm,
    thread: !!message.thread,
    hasAttachments: message.files.length > 0 || !!message.card,
  }))}
>
  <a class="card-link" {href} onclick={open}>
    <span class="avatar-col" aria-hidden="true">
      <Avatar {room} member={sender} size={34}/>
    </span>
    <span class="details">
      <span class="header">
        <strong class="sender truncate" class:agent-name={sender.kind === "agent"}>{sender.name}</strong>
        <span class="channel-tag truncate" class:agent-name={channel.dm}>
          {#if channel.dm}<ArrowLeftRight size={11}/>{:else}<Hash size={11} strokeWidth={2.4}/>{/if}
          <span class="truncate">{channelName(channel, room.members)}{room.active ? "" : ` · ${room.space.name}`}</span>
        </span>
        {#if message.thread}<span class="thread-tag">thread</span>{/if}
        <time datetime={new Date(message.at).toISOString()}>{time(message.at)}</time>
      </span>
      {#if message.text}
        <span class="content">
          <RichText {room} text={message.text} preview/>
        </span>
      {/if}
      {#if message.card}
        <span class="extra truncate"><FileText size={13}/>{message.card.title}</span>
      {:else if message.files.length}
        <span class="extra truncate">
          <Paperclip size={13}/>
          {message.files.length === 1 ? message.files[0].name : `${message.files.length} attachments`}
        </span>
      {:else if !message.text}
        <span class="extra">New message</span>
      {/if}
    </span>
  </a>
  <button class="dismiss icon tiny" aria-label="Dismiss notification" onclick={dismiss}>
    <X size={15}/>
  </button>
</div>

<style>
  .notification-card {
    position: fixed;
    top: 62px;
    right: 16px;
    z-index: 8;
    display: flex;
    align-items: flex-start;
    width: min(392px, calc(100vw - 32px));
    border-radius: 14px;
    border: 1px solid var(--edge);
    background: color-mix(in srgb, var(--surface) 95%, transparent);
    backdrop-filter: blur(16px) saturate(140%);
    color: var(--ink);
    box-shadow: var(--shadow);
    overflow: hidden;
    transition: border-color 120ms, background-color 120ms, transform 155ms var(--ease-settle);
  }
  .notification-card::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 3px;
    background: var(--accent);
    opacity: 0.85;
  }
  .notification-card:hover {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--edge));
    background: color-mix(in srgb, var(--soft) 35%, var(--surface));
  }
  @media (prefers-reduced-motion: no-preference) {
    .notification-card {
      animation: notify-in 175ms var(--ease-out-fast);
    }
    .notification-card:hover {
      transform: translateY(-1px);
    }
  }
  @keyframes notify-in {
    from { opacity: 0; transform: translateY(-8px) scale(0.98); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  .card-link {
    display: flex;
    align-items: flex-start;
    gap: 11px;
    flex: 1;
    min-width: 0;
    padding: 12px 6px 12px 15px;
    color: inherit;
    text-decoration: none;
  }
  .avatar-col {
    flex: none;
    padding-top: 2px;
  }
  .details {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1;
    min-width: 0;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    line-height: 1.3;
  }
  .sender {
    font-size: 13.5px;
    font-weight: 640;
    color: var(--ink);
    flex-shrink: 1;
  }
  .channel-tag {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    max-width: 45%;
    padding: 1px 6px 1px 4px;
    border-radius: 5px;
    background: var(--soft);
    color: var(--dim);
    font-size: 11.5px;
    font-weight: 560;
    flex-shrink: 2;
  }
  .channel-tag :global(svg) {
    color: var(--muted);
  }
  .thread-tag {
    flex: none;
    font-size: 10.5px;
    font-weight: 560;
    color: var(--accent);
    background: var(--accent-soft);
    border-radius: 4px;
    padding: 1px 5px;
  }
  time {
    flex: none;
    margin-left: auto;
    font-size: 11px;
    color: var(--muted);
    white-space: nowrap;
  }
  .content {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    min-width: 0;
    font-size: 13px;
    line-height: 1.45;
    max-height: calc(1.45em * 3 + 2px);
    overflow: hidden;
  }
  .extra {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    color: var(--muted);
    margin-top: 1px;
  }
  .dismiss {
    flex: none;
    margin: 7px 7px 0 0;
    color: var(--muted);
  }
  .dismiss:hover {
    color: var(--ink);
  }
  @media (max-width: 760px) {
    .notification-card {
      top: calc(env(safe-area-inset-top) + 64px);
      left: 12px;
      right: 12px;
      width: auto;
    }
  }
</style>
