<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { slide } from "svelte/transition";
  import { sineInOut } from "svelte/easing";
  import { Reply } from "@whimsical-icons/lucide-svelte";
  import { formatTypingNames, groupTyping, messageSnippet, type Typing } from "@repo/shared";
  import Avatar from "./Avatar.svelte";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    entries,
    variant = "channel",
    verb = "typing",
    jump,
  }: {
    room: Room;
    entries: Typing[];
    variant?: "channel" | "thread" | "inline" | "bare";
    verb?: string;
    jump?: (seq: number) => void;
  } = $props();

  const groups = $derived(groupTyping(entries, room.user));
  const compact = $derived(variant === "inline" || variant === "bare");

  $effect(() => {
    if (!room.connected) return;
    for (const group of groups) {
      if (group.reply && room.resolveMessage(group.reply) === undefined) {
        void room.fetchMessage(group.reply);
      }
    }
  });

  function reveal(node: HTMLElement) {
    if (compact || matchMedia("(prefers-reduced-motion: reduce)").matches) return { duration: 0 };
    return slide(node, { duration: 140, easing: sineInOut });
  }

  function replyMeta(replySeq: number, members: string[]) {
    const resolved = room.resolveMessage(replySeq);
    if (resolved?.deleted) return null;
    if (!resolved) {
      return {
        targetLabel: "a message",
        isAgent: false,
        snippet: "",
        ariaLabel: "Jump to replied message",
      };
    }
    const author = room.member(resolved.author);
    const snippet = messageSnippet(resolved, 72);
    const targetLabel =
      resolved.author === room.user
        ? "you"
        : members.length === 1 && resolved.author === members[0]
          ? "their message"
          : author.name;
    const isAgent = targetLabel === author.name && author.kind === "agent";
    const ariaLabel = `Jump to message from ${resolved.author === room.user ? "you" : author.name}${snippet ? `: ${snippet}` : ""}`;
    return { targetLabel, isAgent, snippet, ariaLabel };
  }
</script>

{#snippet rowContent(group: { reply?: number; members: string[] })}
  {@const names = formatTypingNames(group.members.map(id => room.member(id).name))}
  {@const isPlural = group.members.length > 1}
  {@const reply = group.reply ? replyMeta(group.reply, group.members) : null}
  <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
  {#if variant !== "inline"}
    <span class="avatars" aria-hidden="true">
      {#each group.members.slice(0, 3) as id (id)}
        <Avatar {room} member={room.member(id)} size={16}/>
      {/each}
    </span>
  {/if}
  {#if reply && group.reply}
    <span class="phrase truncate">
      <b class="names">{names}</b>
      <span>{isPlural ? "are" : "is"} replying to</span>
    </span>
    {#if jump}
      <button
        type="button"
        class="reply-hint"
        aria-label={reply.ariaLabel}
        onclick={() => jump(group.reply!)}
      >
        <Reply size={12} aria-hidden="true"/>
        <span class="target-name" class:agent-name={reply.isAgent}>{reply.targetLabel}</span>
        {#if reply.snippet}<span class="snippet truncate">{reply.snippet}</span>{/if}
      </button>
    {:else}
      <span class="reply-hint">
        <Reply size={12} aria-hidden="true"/>
        <span class="target-name" class:agent-name={reply.isAgent}>{reply.targetLabel}</span>
        {#if reply.snippet}<span class="snippet truncate">{reply.snippet}</span>{/if}
      </span>
    {/if}
  {:else}
    <span class="phrase truncate">
      <b class="names">{names}</b>
      <span>{isPlural ? "are" : "is"} {verb}</span>
    </span>
  {/if}
{/snippet}

{#if groups.length}
  {#if variant === "bare"}
    <span class="typing bare">
      {#each groups as group (group.reply ?? 0)}
        <span class="typing-row">{@render rowContent(group)}</span>
      {/each}
    </span>
  {:else}
    <div
      class="typing"
      class:channel={variant === "channel"}
      class:thread={variant === "thread"}
      class:inline={variant === "inline"}
      role="status"
      aria-live="polite"
      transition:reveal
      {@attach feedback("TypingIndicator", () => ({
        count: entries.length,
        replying: groups.some(g => !!g.reply),
        variant,
      }))}
    >
      {#each groups as group (group.reply ?? 0)}
        <div class="typing-row">{@render rowContent(group)}</div>
      {/each}
    </div>
  {/if}
{/if}

<style>
  .typing {
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.4;
    min-width: 0;
  }
  .typing.channel {
    padding: 5px 9px;
    margin-bottom: 6px;
    border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
    background: color-mix(in srgb, var(--surface) 94%, transparent);
    backdrop-filter: blur(12px);
  }
  .typing.thread {
    padding: 5px 4px 2px;
  }
  .typing.inline,
  .typing.bare {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    min-width: 0;
  }
  .typing.inline {
    flex: 0 1 auto;
  }
  .typing-row {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    max-width: 100%;
  }
  .dots {
    display: inline-flex;
    align-items: center;
    gap: 2.5px;
    height: 14px;
    padding-inline: 1px;
    flex: none;
  }
  .dots i {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--accent);
    opacity: 0.42;
    animation: typing-bounce 1.2s ease-in-out infinite;
  }
  .dots i:nth-child(2) { animation-delay: 140ms; }
  .dots i:nth-child(3) { animation-delay: 280ms; }
  @keyframes typing-bounce {
    0%, 60%, 100% { transform: translateY(0); opacity: 0.38; }
    30% { transform: translateY(-2.5px); opacity: 1; }
  }
  @media (prefers-reduced-motion: reduce) {
    .dots i { opacity: 0.72; }
  }
  .avatars {
    display: inline-flex;
    align-items: center;
    flex: none;
  }
  .avatars :global(.avatar) {
    border-radius: 50%;
  }
  .avatars :global(.avatar + .avatar) {
    margin-left: -4px;
  }
  .phrase {
    display: inline-flex;
    align-items: baseline;
    gap: 4px;
    min-width: 0;
    white-space: nowrap;
  }
  .names {
    color: var(--dim);
    font-weight: 580;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .reply-hint {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    max-width: min(320px, 54vw);
    padding: 1px 7px 1px 5px;
    border-radius: 7px;
    border: 1px solid var(--line);
    background: color-mix(in srgb, var(--soft) 86%, var(--surface));
    color: var(--dim);
    font-size: 11.5px;
    line-height: 1.4;
    transition: background-color 115ms, border-color 115ms, color 115ms, scale 140ms var(--ease-settle);
  }
  button.reply-hint:hover,
  button.reply-hint:focus-visible {
    border-color: color-mix(in srgb, var(--accent) 48%, var(--edge));
    background: color-mix(in srgb, var(--accent-soft) 50%, var(--soft));
    color: var(--ink);
  }
  @media (prefers-reduced-motion: no-preference) {
    button.reply-hint:active {
      scale: 0.98;
      transition-duration: 65ms;
    }
  }
  .reply-hint :global(svg) {
    color: var(--accent);
    flex: none;
  }
  .target-name {
    flex: none;
    font-weight: 580;
    color: var(--ink);
    white-space: nowrap;
  }
  .snippet {
    color: var(--muted);
  }
  .snippet::before {
    content: "·";
    margin-right: 4px;
    color: var(--muted);
  }
</style>
