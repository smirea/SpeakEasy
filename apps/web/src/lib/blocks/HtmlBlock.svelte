<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { PartOf } from "@repo/shared";
  import Embedded from "../Embedded.svelte";
  import type { Room } from "../room.svelte.ts";
  import type { Place } from "./host.ts";

  let { part, room, place }: { part: PartOf<"html">; room: Room; place: Place } = $props();
</script>

<!-- While a message is on its way, its HTML has no key yet. -->
{#if part.key}
  <div {@attach feedback("HtmlBlock", () => ({ title: part.title }))}>
    {#if part.title}<div class="label">{part.title}</div>{/if}
    <Embedded {room} fileKey={part.key} title={part.title ?? "Visual"} height={part.height} page={place.page} onDraft={place.onDraft}/>
  </div>
{/if}

<style>
  .label { margin-bottom:6px; padding-inline:var(--gutter-start,0px) var(--gutter-end,0px); color:var(--muted); font-size:12.5px; font-weight:560; }
</style>
