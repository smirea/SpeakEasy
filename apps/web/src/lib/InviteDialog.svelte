<script lang="ts">
  import { onMount } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Check } from "@whimsical-icons/lucide-svelte";
  import type { Space } from "@repo/shared";
  import { errorText } from "./api.ts";
  import { privateCopy } from "./privateCopy.ts";
  import type { Room } from "./room.svelte.ts";

  let { room, space }: { room: Room; space: Space } = $props();
  let busy = $state(false);
  let error = $state("");
  let invitation = $state("");
  let copied = $state(false);
  const link = $derived(`${location.origin}/#invite=${invitation}`);

  async function invite() {
    busy = true;
    error = "";
    copied = false;
    try {
      const { token } = await room.call<{ token: string }>("invite", {});
      invitation = token;
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(link);
      copied = true;
    } catch {
      error = "Select the link above to copy it manually.";
    }
  }

  onMount(() => {
    void invite();
  });
</script>

<div class="stack" {@attach feedback("InvitePeople", () => ({ busy, copied }))}>
  <p>Share this one-time link to join <b>{space.name}</b>. It expires in seven days.</p>
  {#if invitation}
    <input class="field" readonly aria-label="Invitation link" {...privateCopy(link, invitation)}/>
  {/if}
  <p class="hint">Members can read every channel and all agent conversations.</p>
  <button class="btn primary" disabled={!invitation || busy} onclick={copyInvite}>
    {#if copied}<Check size={16}/>Copied{:else}{busy ? "Creating link…" : "Copy invite link"}{/if}
  </button>
  <button class="link" disabled={busy} onclick={invite}>{invitation ? "Create another link" : "Try again"}</button>
  {#if error}<div class="error" role="alert">{error}</div>{/if}
</div>

<style>
  p { overflow-wrap: anywhere; font-size: 13px; }
  .hint { font-size: 12px; }
  .link { font-size: 13px; }
</style>
