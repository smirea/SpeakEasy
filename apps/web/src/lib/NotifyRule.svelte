<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Channel, NotifyRule } from "@repo/shared";
  import { errorText } from "./api.ts";
  import type { Room } from "./room.svelte.ts";
  import SegmentedPicker from "./SegmentedPicker.svelte";

  // A channel follows the workspace until it says otherwise.
  let { room, channel }: { room: Room; channel?: Channel } = $props();

  const labels = {
    level: { all: "All", mentions: "Mentions", never: "Never" },
    agents: { mine: "For me", never: "Never" },
  } as const;
  const workspace = $derived(room.state.preferences.notify);
  const saved = $derived<Partial<NotifyRule>>(channel ? (room.state.preferences.channelNotify[channel.id] ?? {}) : workspace);
  // Answers a tap at once. Taps are saved in order, and the last one hands back to what the server says.
  let chosen = $state.raw<Partial<NotifyRule>>();
  let writes = Promise.resolve();
  let error = $state("");
  const rule = $derived(chosen ?? saved);
  const silent = $derived((rule.level ?? workspace.level) === "never");

  function options<Key extends keyof NotifyRule>(key: Key) {
    const names: Record<string, string> = labels[key];
    const own = Object.entries(names).map(([value, label]) => ({ value, label }));
    return channel ? [{ value: "", label: "Default", title: `Workspace setting: ${names[workspace[key]]}` }, ...own] : own;
  }
  function choose(key: keyof NotifyRule, value: string) {
    const next = { ...rule, [key]: value || undefined };
    chosen = next;
    error = "";
    const { id } = channel ?? {};
    writes = writes
      .then(() => room.updatePreferences(id ? { channelNotify: { [id]: next } } : { notify: next }))
      .catch(err => { error = errorText(err); })
      .finally(() => { if (chosen === next) chosen = undefined; });
  }
</script>

<div class="rule" {@attach feedback(undefined, () => ({ channel: !!channel, ...rule }))}>
  <div class="row">
    <span class="grow">Messages<small>Mentions include replies to you.</small></span>
    <SegmentedPicker label="Messages" feedbackName="NotifyLevel" value={rule.level ?? ""} options={options("level")}
      onChoose={value=>choose("level",value)}/>
  </div>
  <div class="row" class:silent inert={silent}>
    <span class="grow">Agents<small>For me: mentions, and answers to you.</small></span>
    <SegmentedPicker label="Agents" feedbackName="NotifyAgents" value={rule.agents ?? ""} options={options("agents")}
      onChoose={value=>choose("agents",value)}/>
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  .rule { display:flex; flex-direction:column; gap:14px; }
  .row { flex-wrap:wrap; gap:8px 20px; font-size:13px; font-weight:550; transition:opacity 140ms; }
  .row > span { flex:1 1 150px; }
  .row > :global(.seg) { flex:0 0 252px; max-width:100%; }
  .silent { opacity:.45; }
  small { display:block; margin-top:3px; color:var(--muted); font-size:12px; font-weight:420; }
</style>
