<script lang="ts">
  import { onMount } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { channelName, type Preferences } from "@repo/shared";
  import { alertMessage, canPush, enableAudio, notificationMode, setNotificationMode, type NotificationMode } from "./notifications.ts";
  import { errorText } from "./api.ts";
  import type { Room } from "./room.svelte.ts";
  import Switch from "./Switch.svelte";
  let { room, close }: { room: Room; close: () => void } = $props();
  const p = $derived(room.state.preferences);
  const channel = $derived(room.channel);
  const current = $derived(channel && p.channels[channel.id]);
  let saving = $state(false);
  let error = $state("");
  let mode = $state<NotificationMode>();
  onMount(() => {
    notificationMode(room)
      .then(value => mode = value)
      .catch(() => mode = "off");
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
  async function changeMode(select: HTMLSelectElement) {
    if (!mode || saving) return;
    const next = select.value as NotificationMode;
    saving = true;
    error = "";
    try {
      await setNotificationMode(room, mode, next);
      mode = next;
    } catch (err) {
      select.value = mode;
      error = err instanceof Error ? err.message : "This browser can’t receive notifications.";
    } finally {
      saving = false;
    }
  }
</script>
<div class="stack" {@attach feedback(undefined, () => ({ mode, saving, enabled: p.enabled }))}>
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
    <label class="label">Browser notifications
      <select class="field" value={mode ?? "off"} disabled={!p.enabled||saving||!mode||!("Notification" in window)}
        onchange={e=>changeMode(e.currentTarget)}>
        <option value="off">Off</option>
        <option value="open">While this tab is open</option>
        <option value="push" disabled={!canPush()}>Even when this tab is closed (push)</option>
      </select>
      {#if !canPush()}<small>Push is unavailable in this browser. On iPhone, add this site to your Home Screen first.</small>{/if}
    </label>
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <button class="btn primary" onclick={close}>Done</button>
</div>
<style>
  .options {display:flex; flex-direction:column; gap:6px;}
  hr {margin:4px 0;}
</style>
