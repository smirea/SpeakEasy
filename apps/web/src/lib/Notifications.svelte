<script lang="ts">
  import { onMount } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { channelName, type Preferences } from "@repo/shared";
  import { activeSubscription, alertMessage, canPush, enableAudio, pushSetting } from "./notifications.ts";
  import { errorText } from "./api.ts";
  import type { Room } from "./room.svelte.ts";
  import Switch from "./Switch.svelte";
  let { room, close }: { room: Room; close: () => void } = $props();
  const p = $derived(room.state.preferences);
  const channel = $derived(room.channel);
  const current = $derived(channel && p.channels[channel.id]);
  let saving = $state(false);
  let error = $state("");
  let subscribed = $state(false);
  onMount(() => {
    activeSubscription()
      .then(async subscription => {
        if (subscription) {
          const state = await room.call<{ enabled: boolean }>("push-status", { endpoint: subscription.endpoint });
          subscribed = state.enabled;
        }
      })
      .catch(() => {});
  });
  async function update(values: Partial<Preferences>) {
    saving = true;
    error = "";
    try {
      const prefs = await room.call<Preferences>("preferences", { ...p, ...values });
      room.state = { ...room.state, preferences: prefs };
    } catch (err) {
      error = errorText(err);
    } finally {
      saving = false;
    }
  }
  function setChannel(value: string) {
    if (!channel) return;
    const channels = { ...p.channels };
    if (!value) delete channels[channel.id];
    else channels[channel.id] = value === "on";
    void update({ channels });
  }
  async function changePush(next: boolean) {
    saving = true;
    error = "";
    try {
      await pushSetting(room, next);
      subscribed = next;
    } catch (err) {
      error = err instanceof Error ? err.message : "This browser can’t receive push notifications.";
    } finally {
      saving = false;
    }
  }
</script>
<div class="stack" {@attach feedback(undefined, () => ({ subscribed, saving, enabled: p.enabled }))}>
  <Switch checked={p.enabled} title="Workspace notifications" detail="Unread counts always appear in the sidebar." disabled={saving} change={enabled=>update({enabled})}/>
  <hr/>
  {#if channel}
    <label class="label"><span class:agent-name={channel.dm}>{channel.dm?"":"#"}{channelName(channel,room.members)}</span>
      <select class="field" disabled={saving} value={current==null ? "" : current?"on":"off"} onchange={e=>setChannel(e.currentTarget.value)}>
        <option value="">Automatic · once I’ve posted</option>
        <option value="on">Always notify me</option>
        <option value="off">Mute this channel</option>
      </select>
    </label>
  {/if}
  <div class="options">
    <Switch checked={p.humans} title="People" detail="Includes forwarded email and webhooks." disabled={!p.enabled||saving} change={humans=>update({humans})}/>
    <Switch checked={p.agents} title="Agents" detail="Agent mentions and replies to you still get through in enabled channels." disabled={!p.enabled||saving} change={agents=>update({agents})}/>
    <hr/>
    <Switch checked={p.sound} title="Play a sound" disabled={!p.enabled||saving} change={sound=>{if(sound){enableAudio();alertMessage();}update({sound});}}/>
    <Switch checked={subscribed} title="Browser push" disabled={!p.enabled||saving||!canPush()} change={changePush}
      detail={canPush()?"Receive notifications when this tab is closed.":"Push is unavailable in this browser. On iPhone, add this site to your Home Screen first."}/>
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <button class="btn primary" onclick={close}>Done</button>
</div>
<style>
  .options {display:flex; flex-direction:column; gap:6px;}
  hr {margin:4px 0;}
</style>
