<script lang="ts" module>
  import { wakePreset, wakePresets, type WakePreset, type WakeSource } from "@repo/shared";

  export function wakeLabel(sources: readonly WakeSource[], owner = "me") {
    const preset = wakePreset(sources);
    // An agent can combine sources in ways the picker doesn't offer.
    if (!preset) return sources.map(source => (source === "owner" ? owner : source)).join(", ");
    return { any: "Any message", owner: `Only from ${owner}`, email: "Only emails" }[preset];
  }
  const presets = (Object.keys(wakePresets) as WakePreset[]).map(value => ({ value, label: wakeLabel(wakePresets[value]) }));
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

  function set(id: string, preset?: string) {
    const { [id]: _, ...rest } = channels;
    change(preset ? { ...rest, [id]: [...wakePresets[preset as WakePreset]] } : rest);
  }
</script>

<div class="channels" {@attach feedback(undefined, () => ({ listed: listed.length }))}>
  <div>
    <b>Channels it listens to</b>
    <p class="hint">New messages there wake it without a mention.</p>
  </div>
  {#each listed as channel (channel.id)}
    {@const sources = channels[channel.id]}
    {@const preset = wakePreset(sources)}
    <div class="channel" {@attach feedback("WakeRule", () => ({ channel: channel.name, sources }))}>
      <div class="row between">
        <span class="truncate">#{channel.name}</span>
        <button class="icon tiny" type="button" aria-label={`Stop listening to #${channel.name}`} onclick={() => set(channel.id)}>
          <X size={15}/>
        </button>
      </div>
      <SegmentedPicker label={`What wakes it in #${channel.name}`} feedbackName="WakeSource" value={preset ?? "custom"}
        options={preset ? presets : [...presets, { value: "custom", label: "Custom", title: wakeLabel(sources) }]}
        onChoose={value => value !== "custom" && set(channel.id, value)}/>
    </div>
  {/each}
  {#if free.length}
    <select class="field" aria-label="Add a channel" value="" onchange={e => {
      set(e.currentTarget.value, "any");
      e.currentTarget.value = "";
    }}>
      <option value="" disabled>Add a channel…</option>
      {#each free as channel (channel.id)}<option value={channel.id}>#{channel.name}</option>{/each}
    </select>
  {/if}
</div>

<style>
  .channels { display:grid; gap:12px; font-size:13px; }
  .channel { display:grid; gap:6px; font-weight:550; transition:opacity 160ms,translate 180ms var(--ease-settle); }
  @media(prefers-reduced-motion:no-preference) {
    @starting-style { .channel { opacity:0; translate:0 -6px; } }
  }
</style>
