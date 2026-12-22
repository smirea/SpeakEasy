<script lang="ts">
  import { onMount } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Session } from "@repo/shared";
  import {
    alertMessage, browserNotifications, canNotify, enableAudio, setBrowserNotifications, type BrowserNotifications,
  } from "./notifications.ts";
  import { errorText } from "./api.ts";
  import type { Room } from "./room.svelte.ts";
  import NotifyRule from "./NotifyRule.svelte";
  import Switch from "./Switch.svelte";
  let { room, session, close }: { room: Room; session: Session; close: () => void } = $props();
  const { sound } = $derived(room.state.preferences.notify);
  let saving = $state(false);
  let error = $state("");
  let browser = $state<BrowserNotifications>("off");
  const details: Record<BrowserNotifications, string> = {
    off: "Messages still show inside SpeakEasy while it’s open.",
    open: "Only while SpeakEasy is open in a tab. This browser has push messaging turned off.",
    push: "Also when SpeakEasy is closed. Applies to all your workspaces.",
  };
  async function refresh() {
    browser = await browserNotifications().catch(() => "off" as const);
  }
  onMount(refresh);
  async function work(action: () => Promise<unknown>) {
    if (saving) return;
    saving = true;
    error = "";
    try {
      await action();
    } catch (err) {
      error = err instanceof Error && !(err instanceof TypeError) ? err.message : errorText(err);
    } finally {
      saving = false;
    }
  }
  function setSound(next: boolean) {
    if (next) void enableAudio().then(alertMessage);
    void work(() => room.updatePreferences({ notify: { sound: next } }));
  }
</script>
<div class="stack" {@attach feedback(undefined, () => ({ browser, saving, sound }))}>
  <NotifyRule {room}/>
  <hr/>
  <div>
    <Switch checked={sound} title="Play a sound" disabled={saving} change={setSound}/>
    <Switch checked={browser !== "off"} title="Notify in this browser" disabled={saving || !canNotify()}
      detail={canNotify() ? details[browser] : "This browser can’t. On iPhone, use the app or add this site to your Home Screen."}
      change={on=>work(async () => { await setBrowserNotifications(on, session.spaces); await refresh(); })}/>
  </div>
  <p class="muted">A channel can have its own setting, under its gear.</p>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <button class="btn primary" onclick={close}>Done</button>
</div>
<style>
  hr { margin:0; }
  p { font-size:12px; }
</style>
