<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { avatarFallback, type Space } from "@repo/shared";

  let { space, size }: { space: Space; size: number } = $props();
  let failed = $state<string>();
  const icon = $derived(space.icon !== failed ? space.icon : undefined);
  const fallback = $derived(avatarFallback({ name: space.name, handle: space.slug }));
</script>

<span class="space" aria-hidden="true" style:width={size+"px"} style:height={size+"px"} style:font-size={Math.round(size*.46)+"px"}
  style:background={icon ? undefined : fallback.background} style:color={fallback.color}
  {@attach feedback(undefined, () => ({ size, hasIcon: !!icon }))}>
  {#if icon}
    {@const key = icon}
    <img src={`/api/w/${space.id}/file?key=${encodeURIComponent(key)}`} alt="" onerror={()=>failed=key}/>
  {:else}{fallback.initials}{/if}
</span>

<style>
  .space {
    display:inline-flex; align-items:center; justify-content:center; flex:none; overflow:hidden; border-radius:var(--avatar-radius);
    font-family:var(--font, inherit); font-weight:700; line-height:1; letter-spacing:-.035em; user-select:none;
  }
  img { width:100%; height:100%; object-fit:cover; }
</style>
