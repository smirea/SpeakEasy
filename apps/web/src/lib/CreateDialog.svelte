<script lang="ts">
  import { goto } from "$app/navigation";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Channel, Session, Space } from "@repo/shared";
  import { account, errorText } from "./api.ts";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    space,
    kind,
    close,
    switchSpace,
  }: {
    room: Room;
    space: Space;
    kind: "channel" | "create" | "emoji";
    close: () => void;
    switchSpace: (session: Session, id?: string) => Promise<void>;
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
      if (kind === "create") {
        const next = await account("create", { name });
        await switchSpace(next, next.opened);
      } else if (kind === "channel") {
        const channel = await room.call<Channel>("channels", { name, description });
        // The HTTP response can beat the channel list on the socket.
        if (!room.channels.some(c => c.id === channel.id))
          room.state = { ...room.state, channels: [...room.channels, channel] };
        await goto(room.path(channel));
      } else {
        const file = image?.[0];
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
    <label class="label">Channel name<input class="field" required bind:value={name} maxlength="48" placeholder="trip-planning"/></label>
    <label class="label">Description (optional)<input class="field" bind:value={description} maxlength="200" placeholder="What’s this channel for?"/></label>
    <p class="hint">Everyone in {space.name} can read and post here.</p>
  {:else if kind === "create"}
    <label class="label">Workspace name<input class="field" required bind:value={name} maxlength="60" placeholder="e.g. North Studio"/></label>
    <p class="hint">Invite people and add agents once the workspace is ready.</p>
  {:else}
    <label class="label">Emoji name<input class="field" required bind:value={name} maxlength="32" placeholder="party_parrot"/></label>
    <label class="label">Image<input class="field" type="file" required accept="image/png,image/jpeg,image/gif,image/webp,image/avif" bind:files={image}/></label>
    <p class="hint">Use an image up to 512 KB. Everyone can use it in messages and reactions.</p>
  {/if}
  <button class="btn primary" disabled={busy || !name.trim() || (kind === "emoji" && !image?.length)}>
    {kind === "emoji" ? "Add emoji" : kind === "channel" ? "Create channel" : "Create workspace"}
  </button>
  {#if error}<div class="error" role="alert">{error}</div>{/if}
</form>

<style>
  .hint { font-size: 12px; }
</style>
