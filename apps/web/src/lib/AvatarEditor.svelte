<script lang="ts">
  import { Camera, LoaderCircle, Sparkle } from "@lucide/svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Member } from "@repo/shared";
  import { errorText, saveAvatar } from "./api.ts";
  import { theme, themes } from "./theme.svelte.ts";
  import Avatar from "./Avatar.svelte";
  import type { Room } from "./room.svelte.ts";

  let {
    profile,
    avatar = $bindable(""),
    busy = $bindable(false),
    error = $bindable(""),
    disabled = false,
  }: {
    profile?: { room: Room; member: Member };
    avatar?: string;
    busy?: boolean;
    error?: string;
    disabled?: boolean;
  } = $props();
  const label = $derived(
    avatar || profile?.member.avatar ? "Replace avatar" : profile ? "Upload avatar" : "Upload avatar (optional)",
  );

  // Re-encoding the crop keeps large phone photos and their location metadata on the device.
  async function thumbnail(file: File) {
    const image = await createImageBitmap(file);
    try {
      const side = Math.min(image.width, image.height);
      const canvas = document.createElement("canvas");
      const size = Math.min(side, 256);
      canvas.width = canvas.height = size;
      const context = canvas.getContext("2d")!;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
      return canvas.toDataURL("image/png").split(",")[1];
    } finally {
      image.close();
    }
  }

  async function change(picker: HTMLInputElement) {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file || busy || disabled) return;
    busy = true;
    error = "";
    try {
      const png = await thumbnail(file).catch(() => null);
      if (!png) {
        error = "Couldn’t read that image. Try a JPEG or PNG.";
        return;
      }
      if (profile) await saveAvatar(profile.room.space.id, profile.member.id, png);
      else avatar = png;
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<label class="picker" class:portrait={!profile} aria-busy={busy}
  {@attach feedback(undefined, () => ({ hasAvatar: !!(avatar || profile?.member.avatar), busy, disabled, hasError: !!error }))}>
  {#if profile}
    <Avatar room={profile.room} member={profile.member} size={60}/>
  {:else}
    <span class="picture" aria-hidden="true">
      {#if avatar}
        <img src={"data:image/png;base64," + avatar} alt=""/>
      {:else}
        {#each themes as item, index (item.id)}
          <span class="persona" class:active={item.id===theme.current.id}
            style:background-position={`${(index%2)*100}% ${Math.floor(index/2)*100}%`}></span>
        {/each}
      {/if}
    </span>
    <span class="glint" aria-hidden="true"><Sparkle size={20} fill="currentColor"/></span>
  {/if}
  <span class="camera" aria-hidden="true">
    {#if busy}<LoaderCircle size={16} class="animate-spin"/>{:else}<Camera size={profile ? 14 : 18} strokeWidth={2}/>{/if}
  </span>
  <input type="file" accept="image/*" aria-label={label} disabled={disabled || busy} onchange={e=>change(e.currentTarget)}/>
</label>

<style>
  .picker { position:relative; display:grid; flex:none; width:60px; height:60px; border-radius:var(--avatar-radius); }
  input { position:absolute; inset:0; width:calc(100% + 4px); height:calc(100% + 4px); opacity:0; }
  input:enabled,input:enabled::file-selector-button { cursor:pointer; }
  .camera {
    position:absolute; bottom:-4px; right:-4px; display:grid; place-items:center; width:25px; height:25px;
    border-radius:50%; background:var(--accent); color:var(--accent-ink); border:2px solid var(--surface);
    transition:rotate 180ms var(--ease-settle), scale 180ms var(--ease-settle), background-color 200ms, color 200ms;
  }
  .portrait {
    width:clamp(112px,19dvh,176px); height:auto; aspect-ratio:1; border-radius:50%;
    margin:0 auto 16px;
  }
  .portrait input { width:100%; height:calc(100% + 16px); }
  .portrait .camera { bottom:-14px; right:50%; translate:50% 0; width:38px; height:38px; border:none; }
  .picture { position:absolute; inset:0; overflow:hidden; border-radius:inherit; transition:scale 180ms var(--ease-settle); }
  .picture img, .persona { position:absolute; inset:0; width:100%; height:100%; }
  .picture img { object-fit:cover; animation:appear 180ms var(--ease-out-fast); }
  .persona {
    background:url(/themes/portraits.webp) no-repeat 0 0 / 200% 200%; opacity:0; transform:scale(1.09);
    transition:opacity 320ms, transform 440ms var(--ease-out-fast);
  }
  .persona.active { opacity:1; transform:none; }
  .glint {
    position:absolute; top:7%; right:1%; color:var(--accent); scale:0; rotate:-45deg;
    transition:scale 180ms var(--ease-settle), rotate 220ms var(--ease-out-fast);
  }
  .picker:has(input:focus-visible) { outline:2px solid var(--accent); outline-offset:4px; }
  .picker:has(input:enabled:active) .picture { scale:.96; }
  @media(hover:hover) and (prefers-reduced-motion:no-preference) {
    .picker:has(input:enabled:hover) .camera { background:var(--accent-strong); rotate:-9deg; scale:1.1; }
    .picker:has(input:enabled:hover) .picture { scale:1.035; }
    .picker:has(input:enabled:hover) .glint { scale:1; rotate:12deg; }
  }
  @media(orientation:portrait), (max-width:650px), (max-height:520px) {
    .portrait { width:clamp(78px,12dvh,120px); }
    .portrait .camera { width:32px; height:32px; }
  }
</style>
