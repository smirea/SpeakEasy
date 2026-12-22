<script lang="ts" module>
  import { wakeFilter, wakeSourcesFor, type WakeFilter, type WakeSource } from "@repo/shared";

  export function wakeLabel(sources: readonly WakeSource[], owner: string) {
    const filter = wakeFilter(sources);
    // An agent can combine sources in ways the pickers don't offer.
    if (!filter) return sources.join(", ");
    const from = filter.people === "me" ? ` from ${owner}` : "";
    if (filter.content === "emails") return `Only emails${from}`;
    return from ? `Only${from}` : "Any message";
  }
  const people = [{ value: "all", label: "All" }, { value: "me", label: "Me" }];
  const content = [{ value: "all", label: "All" }, { value: "emails", label: "Emails" }];
</script>

<script lang="ts">
  import { X } from "@whimsical-icons/lucide-svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { WakeChannels } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import SegmentedPicker from "./SegmentedPicker.svelte";

  let { room, channels, change }: { room: Room; channels: WakeChannels; change: (next: WakeChannels) => void } = $props();

  const all = $derived(room.channels.filter(c => !c.dm));
  const listed = $derived(all.filter(c => channels[c.id]?.length));
  const free = $derived(all.filter(c => !channels[c.id]?.length));

  function choose(id: string, next: Partial<WakeFilter> = {}) {
    const current = wakeFilter(channels[id] ?? []) ?? { people: "all", content: "all" };
    change({ ...channels, [id]: wakeSourcesFor({ ...current, ...next }) });
  }
  function remove(id: string) {
    const { [id]: _, ...rest } = channels;
    change(rest);
  }
</script>

<div class="channels" {@attach feedback(undefined, () => ({ listed: listed.length }))}>
  <div>
    <b>Channels it listens to</b>
    <p class="hint">New messages there wake it without a mention.</p>
  </div>
  {#if listed.length}
    <div class="rules">
      <div class="rule hint" aria-hidden="true"><span>Channel</span><span>People</span><span>Content</span></div>
      {#each listed as channel (channel.id)}
        {@const sources = channels[channel.id]}
        {@const filter = wakeFilter(sources)}
        <div class="rule" {@attach feedback("WakeRule", () => ({ channel: channel.name, sources }))}>
          <div class="name">
            <div class="truncate" title={`#${channel.name}`}>#{channel.name}</div>
            {#if !filter}<small>{sources.join(", ")}</small>{/if}
          </div>
          <SegmentedPicker label={`People in #${channel.name}`} feedbackName="WakePeople" options={people}
            value={filter?.people ?? ""} onChoose={value => choose(channel.id, { people: value as WakeFilter["people"] })}/>
          <SegmentedPicker label={`Content in #${channel.name}`} feedbackName="WakeContent" options={content}
            value={filter?.content ?? ""} onChoose={value => choose(channel.id, { content: value as WakeFilter["content"] })}/>
          <button class="icon tiny" type="button" aria-label={`Stop listening to #${channel.name}`} onclick={() => remove(channel.id)}>
            <X size={15}/>
          </button>
        </div>
      {/each}
    </div>
  {/if}
  {#if free.length}
    <select class="field" aria-label="Add a channel" value="" onchange={e => {
      choose(e.currentTarget.value);
      e.currentTarget.value = "";
    }}>
      <option value="" disabled>Add a channel…</option>
      {#each free as channel (channel.id)}<option value={channel.id}>#{channel.name}</option>{/each}
    </select>
  {/if}
</div>

<style>
  .channels { display:grid; gap:12px; font-size:13px; }
  .rules { display:grid; gap:6px; }
  .rule { display:grid; grid-template-columns:minmax(0,1fr) 68px 94px 26px; align-items:center; gap:6px;
    transition:opacity 160ms,translate 180ms var(--ease-settle); }
  .name { min-width:0; font-weight:550; }
  small { display:block; color:var(--muted); font-size:11px; font-weight:420; }
  @media(prefers-reduced-motion:no-preference) {
    @starting-style { .rule { opacity:0; translate:0 -6px; } }
  }
</style>
