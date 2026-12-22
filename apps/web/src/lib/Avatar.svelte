<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Robot } from "./icons/identity.ts";
  import { illustration } from "@whimsical-icons/lucide-svelte/runtime";
  import { avatarFallback, type Member } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  let {
    room,
    member,
    size = 36,
    online,
    ring = "var(--surface)",
    border,
  }: {
    room: Room;
    member: Member;
    size?: number;
    /** Only being offline shows. */
    online?: boolean;
    /** The color behind the offline dot. */
    ring?: string;
    /** A color to outline it with. A see-through picture gets a background too, so nothing shows through. */
    border?: string;
  } = $props();
  let failed = $state<string>();
  const picture = $derived(member.avatar !== failed ? member.avatar : undefined);
  const fallback = $derived(avatarFallback(member));
  // Two letters are too small to read on the smallest avatars.
  const initials = $derived(size > 20 ? fallback.initials : (Array.from(fallback.initials)[0] ?? ""));
</script>

<span class="avatar" style:width={size+"px"} style:height={size+"px"}
  {@attach feedback(undefined, () => ({ size, kind: member.kind, hasPicture: !!picture, online }))}
  class:bordered={!!border} style:--border={border}
  style:background={picture ? undefined : fallback.background} style:color={fallback.color} style:font-size={Math.round(size*(Array.from(initials).length > 1 ? .46 : .62))+"px"} aria-hidden="true">
  {#if picture}
    {@const key = picture}
    <img src={room.fileUrl(key)} alt="" onerror={()=>failed=key}/>
  {:else if member.kind==="agent"}
    <svg data-icon width={size*.78} height={size*.78} viewBox="0 0 32 32" fill="currentColor"
      style:--visor={fallback.background} {@attach illustration(Robot, 16)}></svg>
  {:else}{initials}{/if}
  {#if online === false}<i style:border-color={ring}></i>{/if}
</span>

<style>
  .avatar { position:relative; display:inline-flex; align-items:center; justify-content:center; flex:none; font-weight:700; line-height:1; letter-spacing:-.035em; border-radius:var(--avatar-radius); user-select:none; }
  .bordered { background:var(--behind,var(--surface)); box-shadow:0 0 0 2px var(--border); }
  img { width:100%; height:100%; border-radius:inherit; object-fit:cover; }
  i { width:35%; aspect-ratio:1; min-width:10px; border-radius:50%; border:2px solid; position:absolute; bottom:-1px; right:-2px; background:#afb8b4; }
</style>
