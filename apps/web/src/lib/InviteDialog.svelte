<script lang="ts">
  import { onMount } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Check, Share } from "@whimsical-icons/lucide-svelte";
  import type { Space } from "@repo/shared";
  import { day, errorText, time } from "./api.ts";
  import { privateCopy } from "./privateCopy.ts";
  import type { Room } from "./room.svelte.ts";
  import { canShare, shareLink } from "./share.ts";

  let { room, space }: { room: Room; space: Space } = $props();
  let busy = $state(false);
  let error = $state("");
  let invitation = $state.raw<{ token: string; expiresAt: number }>();
  let copied = $state(false);
  let reset = $state(false);
  const link = $derived(`${location.origin}/#invite=${invitation?.token}`);

  async function invite(fresh: boolean) {
    busy = true;
    error = "";
    copied = false;
    try {
      invitation = await room.call("invite", { reset: fresh });
      reset = fresh;
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }

  async function send() {
    const said = await shareLink(`Join ${space.name} on SpeakEasy`, link);
    copied = said === "Link copied";
    error = !said || copied ? "" : "Select the link above to copy it manually.";
  }

  onMount(() => {
    void invite(false);
  });
</script>

<div class="stack" {@attach feedback("InvitePeople", () => ({ busy, copied, reset }))}>
  <p>Anyone with this link can join <b>{space.name}</b>{#if invitation}{" "}until {day(invitation.expiresAt)}, {time(invitation.expiresAt, room.timeFormat)}{/if}. They can read every channel and all agent conversations.</p>
  {#if invitation}
    <input class="field" readonly aria-label="Invitation link" {...privateCopy(link, invitation.token)}/>
  {/if}
  <button class="btn primary" disabled={!invitation || busy} onclick={send}>
    {#if copied}<Check size={16}/>Copied{:else if busy}Creating link…{:else if canShare()}<Share size={16}/>Share invite link{:else}Copy invite link{/if}
  </button>
  {#if invitation}
    <p class="hint">
      {#if reset}Earlier links no longer work.
      {:else}Sent it to the wrong place? <button class="link" disabled={busy} onclick={()=>invite(true)}>Reset the link</button> and every earlier one stops working.{/if}
    </p>
  {:else if error}
    <button class="link" disabled={busy} onclick={()=>invite(false)}>Try again</button>
  {/if}
  {#if error}<div class="error" role="alert">{error}</div>{/if}
</div>

<style>
  p { overflow-wrap: anywhere; font-size: 13px; }
  .hint, .hint .link { font-size: 12px; }
</style>
