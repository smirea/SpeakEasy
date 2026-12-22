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
  // Without the sound, which has its own switch and is saved separately.
  const workspace = $derived.by<NotifyRule>(() => {
    const { level, agents } = room.state.preferences.notify;
    return { level, agents };
  });
  const saved = $derived<Partial<NotifyRule>>(channel ? (room.state.preferences.channelNotify[channel.id] ?? {}) : workspace);
  // Answers a tap at once. Taps are saved in order, and the last one hands back to what the server says.
  let chosen = $state.raw<Partial<NotifyRule>>();
  let writes = Promise.resolve();
  let error = $state("");
  const rule = $derived(chosen ?? saved);
  const silent = $derived((rule.level ?? workspace.level) === "never");

  function options<Key extends keyof NotifyRule>(key: Key) {
    const own = Object.entries<string>(labels[key]).map(([value, label]) => ({ value, label }));
    return channel ? [{ value: "", label: "Default" }, ...own] : own;
  }
  function fallback<Key extends keyof NotifyRule>(key: Key) {
    const names: Record<string, string> = labels[key];
    return channel ? `The workspace default is ${names[workspace[key]]}. ` : "";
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
  <div>
    Messages<small>{fallback("level")}Mentions include replies to you.</small>
    <SegmentedPicker label="Messages" feedbackName="NotifyLevel" value={rule.level ?? ""} options={options("level")}
      onChoose={value=>choose("level",value)}/>
  </div>
  <div class:silent inert={silent}>
    Agents<small>{fallback("agents")}For me means mentions and answers to you.</small>
    <SegmentedPicker label="Agents" feedbackName="NotifyAgents" value={rule.agents ?? ""} options={options("agents")}
      onChoose={value=>choose("agents",value)}/>
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  .rule { display:flex; flex-direction:column; gap:14px; }
  .rule > div { font-size:13px; font-weight:550; transition:opacity 140ms; }
  .silent { opacity:.45; }
  small { display:block; margin:3px 0 8px; color:var(--muted); font-size:12px; font-weight:420; }
</style>
