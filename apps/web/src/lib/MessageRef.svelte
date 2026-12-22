<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Hash, Reply } from "@whimsical-icons/lucide-svelte";
  import { channelForPath, channelName, messageSnippet, type MessageLink } from "@repo/shared";
  import { time } from "./api.ts";
  import Avatar from "./Avatar.svelte";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    link,
    interactive = true,
    compact = false,
  }: {
    room: Room;
    link: MessageLink;
    interactive?: boolean;
    compact?: boolean;
  } = $props();

  const resolved = $derived(room.resolveMessage(link.seq));
  const channel = $derived(
    resolved
      ? room.channelById(resolved.channel)
      : channelForPath(link.channelPath, room.channels, room.members),
  );
  const author = $derived(resolved ? room.member(resolved.author) : undefined);
  const snippet = $derived(resolved ? messageSnippet(resolved, compact ? 70 : 120) : "");
  const fallbackChannel = $derived(channel ? channelName(channel, room.members) : link.channelPath.replace(/^dm\//, ""));
  const showChannel = $derived(!!channel && channel.id !== room.channelId);
  const href = $derived(resolved ? room.messagePath(resolved) || link.path : link.path);
  const tooltip = $derived.by(() => {
    if (!resolved) return fallbackChannel ? `Message in #${fallbackChannel}` : "Referenced message";
    if (resolved.deleted) return "Deleted message";
    const where = channel ? (channel.dm ? channelName(channel, room.members) : `#${channel.name}`) : "";
    const full = messageSnippet(resolved, 260);
    return `${author?.name ?? "Member"}${where ? ` in ${where}` : ""} · ${time(resolved.at)}${full ? `\n${full}` : ""}`;
  });

  $effect(() => {
    if (resolved === undefined && room.connected) void room.fetchMessage(link.seq);
  });

  function navigate(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (resolved && resolved.channel === room.channelId) {
      event.preventDefault();
      room.openMessage({ seq: resolved.seq, thread: resolved.thread, channelId: resolved.channel });
    } else if (!resolved && channel && channel.id === room.channelId) {
      event.preventDefault();
      room.openMessage({ seq: link.seq, thread: link.thread, channelId: channel.id });
    }
  }
</script>

{#snippet inner()}
  {#if resolved && !resolved.deleted && author}
    <span class="avatar-wrap" aria-hidden="true"><Avatar {room} member={author} size={compact ? 14 : 15}/></span>
    {#if showChannel && channel}
      <span class="where" class:agent-name={channel.dm}>
        {#if !channel.dm}<Hash size={11} strokeWidth={2.4}/>{/if}{channelName(channel, room.members)}
      </span>
    {/if}
    <span class="author" class:agent-name={author.kind === "agent"}>{author.name}</span>
    {#if snippet}
      <span class="snippet">{snippet}</span>
    {/if}
  {:else if resolved?.deleted}
    <span class="icon-wrap" aria-hidden="true"><Reply size={12}/></span>
    <span class="muted-text">Deleted message</span>
  {:else if resolved === null}
    <span class="icon-wrap" aria-hidden="true"><Reply size={12}/></span>
    <span class="muted-text">Message unavailable</span>
  {:else}
    <span class="icon-wrap" aria-hidden="true"><Reply size={12}/></span>
    <span class="muted-text">{fallbackChannel ? `#${fallbackChannel}` : "Message"}</span>
  {/if}
{/snippet}

{#if interactive}
  <a
    class="message-ref interactive"
    class:compact
    class:missing={resolved === null || resolved?.deleted}
    {href}
    title={tooltip}
    onclick={navigate}
    {@attach feedback("MessageRef", () => ({ seq: link.seq, loaded: resolved !== undefined, deleted: !!resolved?.deleted }))}
  >
    {@render inner()}
  </a>
{:else}
  <span
    class="message-ref"
    class:compact
    class:missing={resolved === null || resolved?.deleted}
    title={tooltip}
    {@attach feedback("MessageRef", () => ({ seq: link.seq, loaded: resolved !== undefined, deleted: !!resolved?.deleted }))}
  >
    {@render inner()}
  </span>
{/if}

<style>
  .message-ref {
    display: inline-flex;
    align-items: center;
    vertical-align: -0.18em;
    gap: 5px;
    max-width: min(100%, 420px);
    padding: 1px 7px 1px 4px;
    border-radius: 7px;
    border: 1px solid var(--line);
    background: color-mix(in srgb, var(--soft) 86%, var(--surface));
    color: var(--ink);
    font-size: 0.9em;
    line-height: 1.4;
    text-decoration: none;
    transition: background-color 120ms, border-color 120ms, transform 140ms var(--ease-settle);
  }
  .message-ref.compact {
    max-width: min(100%, 280px);
    padding: 0 6px 0 3px;
    gap: 4px;
    vertical-align: -0.15em;
  }
  a.message-ref:is(:hover, :focus-visible) {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--edge));
    background: color-mix(in srgb, var(--accent-soft) 45%, var(--soft));
    text-decoration: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    a.message-ref:active {
      transform: scale(0.985);
      transition-duration: 65ms;
    }
  }
  .avatar-wrap, .icon-wrap {
    display: inline-flex;
    align-items: center;
    flex: none;
    color: var(--muted);
  }
  .where {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    flex: none;
    color: var(--accent);
    font-weight: 600;
    font-size: 0.92em;
  }
  .author {
    flex: none;
    font-weight: 610;
    color: var(--ink);
    white-space: nowrap;
  }
  .snippet {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--dim);
  }
  .snippet::before {
    content: "·";
    margin-right: 5px;
    color: var(--muted);
  }
  .muted-text {
    color: var(--muted);
    font-style: italic;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
