<script lang="ts">
  import { Camera } from "@lucide/svelte";
  import type { Member } from "@repo/shared";
  import { errorText } from "./api.ts";
  import type { Room } from "./room.svelte.ts";

  let { room, member }: { room: Room; member: Member } = $props();
  let picker: HTMLInputElement;
  let busy = $state(false);
  let error = $state("");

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

  async function change(file: File | null) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      const avatar = file ? await thumbnail(file).catch(() => null) : null;
      if (file && !avatar) {
        error = "Couldn’t read that image. Try a JPEG or PNG.";
        return;
      }
      await room.call("profile", {
        member: member.id,
        ...(avatar ? { avatarBase64: avatar, avatarMimeType: "image/png" } : { clearAvatar: true }),
      }, "PATCH");
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<div class="row">
  <input hidden type="file" accept="image/*" bind:this={picker} onchange={()=>{
    const file = picker.files?.[0];
    picker.value = "";
    if (file) void change(file);
  }}/>
  <button class="btn" type="button" onclick={()=>picker.click()} disabled={busy}>
    <Camera size={15}/>{busy ? "Saving…" : member.avatar ? "Change avatar" : "Upload avatar"}
  </button>
  {#if member.avatar}
    <button class="link" type="button" onclick={()=>change(null)} disabled={busy}>Remove avatar</button>
  {/if}
</div>
{#if error}<p class="error" role="alert">{error}</p>{/if}

<style>
  .row { flex-wrap:wrap; gap:4px 16px; }
  .link { min-height:36px; font-size:13px; color:var(--danger); }
  .error { margin-top:8px; }
</style>
