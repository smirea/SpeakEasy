<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Hash } from "@whimsical-icons/lucide-svelte";
  import type { Channel } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    channel,
    interactive = true,
  }: {
    room: Room;
    channel: Channel;
    interactive?: boolean;
  } = $props();
</script>

{#if interactive}
  <a
    class="channel-ref interactive"
    href={room.path(channel)}
    title={channel.description || `#${channel.name}`}
    {@attach feedback(undefined, () => ({ channel: channel.name }))}
  >
    <Hash size={13} strokeWidth={2.3}/><span class="truncate">{channel.name}</span>
  </a>
{:else}
  <span
    class="channel-ref"
    {@attach feedback(undefined, () => ({ channel: channel.name }))}
  >
    <Hash size={13} strokeWidth={2.3}/><span class="truncate">{channel.name}</span>
  </span>
{/if}

<style>
  .channel-ref {
    display: inline-flex;
    align-items: center;
    vertical-align: -2px;
    gap: 2px;
    max-width: 100%;
    padding: 0 5px 0 4px;
    border-radius: 5px;
    background: color-mix(in srgb, var(--accent-soft) 78%, transparent);
    color: var(--accent);
    font-weight: 600;
    font-size: 0.94em;
    line-height: 1.38;
    letter-spacing: -0.005em;
    text-decoration: none;
    transition: background-color 115ms, color 115ms, transform 140ms var(--ease-settle);
  }
  .channel-ref :global(svg) {
    opacity: 0.85;
  }
  a.channel-ref:is(:hover, :focus-visible) {
    background: var(--accent-soft);
    color: var(--accent-strong, var(--accent));
    text-decoration: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    a.channel-ref:active {
      transform: scale(0.97);
      transition-duration: 65ms;
    }
  }
</style>
