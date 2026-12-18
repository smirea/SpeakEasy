<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Member } from "@repo/shared";
  import Avatar from "./Avatar.svelte";
  import type { Room } from "./room.svelte.ts";

  let { room, member }: { room: Room; member: Member } = $props();
</script>

<span class="mention" class:agent-name={member.kind==="agent"}
  {@attach feedback(undefined, () => ({ agent: member.kind === "agent" }))}>
  <Avatar {room} {member} size={16}/><span class="truncate">{member.name}</span>
</span>

<style>
  .mention {
    display: inline-flex;
    align-items: center;
    vertical-align: middle;
    gap: 4px;
    max-width: 100%;
    line-height: 1.25;
    font-weight: 600;
    letter-spacing: normal;
  }
  .mention:not(.agent-name) { color: var(--accent); }
</style>
