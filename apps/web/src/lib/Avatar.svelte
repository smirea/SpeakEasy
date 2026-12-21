<script lang="ts" module>
  const colors = [
    ["#c8eae6", "#17695e"],
    ["#ffd9be", "#9a4629"],
    ["#dcdbf7", "#534f9a"],
    ["#cde2fc", "#245590"],
    ["#f6d2df", "#953e63"],
    ["#d8e8b9", "#526b2c"],
    ["#ffe3a6", "#8e571b"],
  ];
</script>
<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Robot } from "./icons/identity.ts";
  import { illustration } from "@whimsical-icons/lucide-svelte/runtime";
  import type { Member } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  let {
    room,
    member,
    size = 36,
    online,
    ring = "var(--surface)",
  }: {
    room: Room;
    member: Member;
    size?: number;
    online?: boolean;
    ring?: string;
  } = $props();
  let failed = $state<string>();
  const picture = $derived(member.avatar !== failed ? member.avatar : undefined);
  const initials = $derived(
    member.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(w => Array.from(w)[0])
      .join("")
      .toUpperCase(),
  );
  const tint = $derived([...member.handle].reduce((n, c) => (n * 17 + c.charCodeAt(0)) >>> 0, 0) % colors.length);
</script>

<span class="avatar" style:width={size+"px"} style:height={size+"px"}
  {@attach feedback(undefined, () => ({ size, kind: member.kind, hasPicture: !!picture, online }))}
  style:background={picture ? undefined : colors[tint][0]} style:color={colors[tint][1]} style:font-size={Math.round(size*.36)+"px"} aria-hidden="true">
  {#if picture}
    {@const key = picture}
    <img src={room.fileUrl(key)} alt="" onerror={()=>failed=key}/>
  {:else if member.kind==="agent"}
    <svg data-icon width={size*.78} height={size*.78} viewBox="0 0 32 32" fill="currentColor"
      style:--visor={colors[tint][0]} {@attach illustration(Robot, 16)}></svg>
  {:else}{initials}{/if}
  {#if online !== undefined}<i class:online style:border-color={ring}></i>{/if}
</span>

<style>
  .avatar { position:relative; display:inline-flex; align-items:center; justify-content:center; flex:none; font-weight:640; line-height:1; letter-spacing:-.035em; border-radius:var(--avatar-radius); user-select:none; }
  img { width:100%; height:100%; border-radius:inherit; object-fit:cover; }
  i { width:35%; aspect-ratio:1; min-width:10px; border-radius:50%; border:2px solid; position:absolute; bottom:-1px; right:-2px; background:#afb8b4; }
  i.online { background:#32b479; }
</style>
