<script lang="ts">
  import { goto } from "$app/navigation";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Channel, Space } from "@repo/shared";
  import { errorText } from "./api.ts";
  import { emojiImage } from "./image.ts";
  import type { Room } from "./room.svelte.ts";
  import ChannelFields from "./ChannelFields.svelte";

  let {
    room,
    space,
    kind,
    close,
  }: {
    room: Room;
    space: Space;
    kind: "channel" | "emoji";
    close: () => void;
  } = $props();
  let name = $state("");
  let description = $state("");
  let image = $state<FileList>();
  let error = $state("");
  let busy = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    error = "";
    try {
      if (kind === "channel") {
        const channel = await room.call<Channel>("channels", { name, description });
        // The HTTP response can beat the channel list on the socket.
        if (!room.channels.some(c => c.id === channel.id))
          room.state = { ...room.state, channels: [...room.channels, channel] };
        await goto(room.path(channel));
      } else {
        const file = image?.[0] && await emojiImage(image[0]).catch(() => null);
        if (file === null) {
          error = "Couldn’t read that image. Try a JPEG or PNG.";
          return;
        }
        if (!file) {
          error = "Choose an image for the emoji.";
          return;
        }
        const trimmed = name.trim();
        const data = new FormData();
        data.set("name", trimmed);
        data.set("file", file);
        await room.call("emoji", data);
        room.toast(`Added :${trimmed.toLowerCase()}: to ${space.name}`);
      }
      close();
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<form class="stack" onsubmit={submit} {@attach feedback("Create", () => ({ dialog: kind, busy }))}>
  {#if kind === "channel"}
    <ChannelFields bind:name bind:description/>
    <p class="hint">Everyone in {space.name} can read and post here.</p>
  {:else}
    <label class="label">Emoji name<input class="field" required bind:value={name} maxlength="32" placeholder="party_parrot"/></label>
    <label class="label">Image<input class="field" type="file" required accept="image/*" bind:files={image}/></label>
    <p class="hint">Everyone can use it in messages and reactions.</p>
  {/if}
  <button class="btn primary" disabled={busy || !name.trim() || (kind === "emoji" && !image?.length)}>
    {kind === "emoji" ? "Add emoji" : "Create channel"}
  </button>
  {#if error}<div class="error" role="alert">{error}</div>{/if}
</form>

<style>
  .hint { font-size: 12px; }
</style>
