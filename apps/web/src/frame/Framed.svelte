<script lang="ts">
  import { parseDoc } from "@repo/shared";
  import Items from "../lib/blocks/Items.svelte";
  import type { FrameRoom } from "./room.svelte.ts";

  // An items block inside an agent's own HTML. It has the same rows and options as one in a message.
  let { room, source }: { room: FrameRoom; source: string } = $props();
  const part = $derived(parseDoc(source).parts.find(part => part.kind === "items"));
</script>

<div class="block">
  {#if part && room.ready}<Items {part} {room} article/>{/if}
</div>

<style>
  /* The page around it has its own margins, so a block fills the box it was given. */
  .block { --gutter-start:0px; --gutter-end:0px; container:block / inline-size; }
</style>
