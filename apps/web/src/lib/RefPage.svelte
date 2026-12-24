<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import Document from "./blocks/Document.svelte";
  import { pageText } from "./offline.ts";
  import type { Room } from "./room.svelte.ts";

  // A page inside something else, without its own header. It is there without a connection, like in the pages panel.
  let { room, id }: { room: Room; id: string } = $props();
  const page = $derived(room.state.artifacts.find(one => one.id === id));
  const content = createQuery(() => ({
    queryKey: ["page", room.space.id, id, page?.key],
    queryFn: () => pageText(room.space.id, room.contentUrl(page!.key)),
    enabled: !!page,
    networkMode: "always",
    staleTime: Infinity,
    gcTime: Infinity,
  }));
</script>

{#if content.data !== undefined}<Document text={content.data} {room} place={{ page }}/>
{:else if content.isError}<p>Couldn’t load this page. <button class="link" onclick={() => content.refetch()}>Retry</button></p>{/if}
