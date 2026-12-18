<script lang="ts">
  import { Camera, LoaderCircle, UserRound } from "@lucide/svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Member } from "@repo/shared";
  import { errorText, saveAvatar } from "./api.ts";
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

<label class="picker" aria-busy={busy}
  {@attach feedback(undefined, () => ({ hasAvatar: !!(avatar || profile?.member.avatar), busy, disabled, hasError: !!error }))}>
  {#if profile}
    <Avatar room={profile.room} member={profile.member} size={60}/>
  {:else if avatar}
    <img src={"data:image/png;base64," + avatar} alt=""/>
  {:else}
    <span class="placeholder" aria-hidden="true"><UserRound size={29} strokeWidth={1.65}/></span>
  {/if}
  <span class="camera" aria-hidden="true">
    {#if busy}<LoaderCircle size={14} class="animate-spin"/>{:else}<Camera size={14} strokeWidth={2.2}/>{/if}
  </span>
  <input type="file" accept="image/*" aria-label={label} title={label}
    disabled={disabled || busy} onchange={e=>change(e.currentTarget)}/>
</label>

<style>
  .picker { position:relative; display:grid; flex:none; width:60px; height:60px; border-radius:var(--avatar-radius); }
  input { position:absolute; inset:0; width:calc(100% + 4px); height:calc(100% + 4px); opacity:0; }
  input:enabled,input:enabled::file-selector-button { cursor:pointer; }
  img,.placeholder { width:100%; height:100%; border-radius:inherit; }
  .placeholder { display:grid; place-items:center; background:var(--accent-soft); color:var(--accent); }
  .camera { position:absolute; bottom:-4px; right:-4px; display:grid; place-items:center; width:25px; height:25px; border-radius:50%; background:var(--accent); color:var(--accent-ink); border:2px solid var(--surface); }
  .picker:hover .camera { background:var(--accent-strong); }
  .picker:has(input:enabled:hover, input:focus-visible) { outline:2px solid var(--accent); outline-offset:3px; }
</style>
