<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { touchTip } from "./touchTip.ts";
  import { Headphones, Mic, MicOff, PhoneOff, Square, WifiOff } from "@whimsical-icons/lucide-svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import type { Room } from "./room.svelte.ts";
  import Avatar from "./Avatar.svelte";

  let { room, channel, currentChannel }: { room: Room; channel: string; currentChannel?: string } = $props();
  const voice = $derived(room.voice);
  const call = $derived(room.presence.huddles[channel]);
  const here = $derived(voice.channel === channel);
  const elsewhere = $derived(channel !== (currentChannel ?? room.channelId));
  const stop = "Turn off saving for everyone and discard this huddle’s audio";
  const stoppedNote = $derived(call?.stoppedBy ? `${room.member(call.stoppedBy).name} disabled huddle recording` : "Saving off");
  let confirmStop = $state(false);
  let confirmTimer: ReturnType<typeof setTimeout> | undefined;

  function clearConfirm() {
    clearTimeout(confirmTimer);
    confirmTimer = undefined;
    confirmStop = false;
  }

  function requestStop() {
    if (!confirmStop) {
      confirmStop = true;
      clearTimeout(confirmTimer);
      confirmTimer = setTimeout(clearConfirm, 3500);
      return;
    }
    clearConfirm();
    voice.stopSaving();
  }

  const canStop = $derived(here && !!call?.saving);
  $effect(() => {
    void channel;
    if (!canStop) clearConfirm();
    return clearConfirm;
  });
</script>

<section aria-label="Huddle" {@attach feedback(undefined, () => ({
  participants: call?.participants.length, joined: here, muted: voice.muted, saving: call?.saving,
}))}>
  <div class="identity">
    <Headphones size={17} active={here && voice.speaking.size > 0}/>
    {#if elsewhere}
      {@const target=room.channelById(channel)}
      {#if target}<a class="truncate" href={room.path(target)}>#{target.name}</a>{/if}
    {:else}
      <strong>Huddle</strong>
    {/if}
  </div>
  <div class="faces">
    {#each call?.participants ?? [] as participant (participant.peer)}
      {@const {peer,member,muted}=participant}
      {@const failed=here && voice.failed.has(peer)}
      {@const waiting=here && peer!==voice.peer && !voice.connected.has(peer)}
      {@const quiet=peer===voice.peer ? voice.muted : muted}
      {@const speaking=here && !quiet && voice.speaking.has(peer)}
      {@const person=room.member(member)}
      {@const label=person.name+(failed?" · Audio unavailable":waiting?" · Connecting":quiet?" · Muted":speaking?" · Speaking":"")}
      <span role="img" aria-label={label} title={label} {@attach touchTip} class="person" class:speaking class:waiting={waiting && !failed}>
        <Avatar {room} member={person} size={29}/>
        {#if failed}<i class="failed"><WifiOff size={11}/></i>
        {:else if quiet}<i><MicOff size={11}/></i>{/if}
      </span>
    {/each}
  </div>
  {#if here && voice.needsAudioResume}
    <button class="record" onclick={() => void voice.resumeAudio()}>Resume audio</button>
  {/if}
  {#if call && (!here || voice.peer)}
    {#if here && call.saving}
      <button class="record" class:confirm={confirmStop} title={stop}
        aria-label={confirmStop ? "Confirm: discard huddle audio and turn off saving" : stop}
        onclick={requestStop} onblur={clearConfirm}
        onkeydown={e => { if (e.key === "Escape" && confirmStop) { e.stopPropagation(); clearConfirm(); } }}>
        {#if confirmStop}
          Discard audio?
        {:else if call.recorder}
          <b aria-hidden="true"></b>Saving <Square size={10} fill="currentColor"/>
        {:else}
          Paused <Square size={10} fill="currentColor"/>
        {/if}
      </button>
    {:else}
      <span class="record" class:off={!call.saving} title={!call.saving ? stoppedNote : undefined}>
        {#if call.recorder}<b aria-hidden="true"></b>Saving{:else if call.saving}Paused{:else}<span class="truncate">{stoppedNote}</span>{/if}
      </span>
    {/if}
  {/if}
  {#if here}
    {#if voice.peer}
      <button class="icon bubble end" class:muted={voice.muted} aria-label={voice.muted?"Unmute":"Mute"} onclick={()=>voice.toggleMute()}>
        {#if voice.muted}<MicOff size={17}/>{:else}<Mic size={17} active={voice.speaking.has(voice.peer)}/>{/if}
      </button>
    {:else}<span class="hint">{room.connected?"Joining…":"Reconnecting…"}</span>{/if}
    <button class="icon leave bubble end" aria-label="Leave huddle" disabled={voice.leaving} onclick={()=>voice.leave()} out:finishGesture|global><PhoneOff size={17}/></button>
  {:else}
    <button class="btn primary" disabled={!room.connected || !!voice.channel} title={voice.channel?"Leave your current huddle first":"Join huddle"}
      aria-label="Join huddle" onclick={()=>voice.join(channel)}>Join</button>
  {/if}
</section>

<style>
  section { display:flex; align-items:center; gap:6px; margin:4px 23px 0; padding:7px 10px; border-radius:13px; color:var(--accent); background:var(--accent-soft); font-size:13px; }
  .identity { display:flex; align-items:center; gap:7px; min-width:0; max-width:24%; padding:0 5px; font-weight:620; }
  .identity a:hover { text-decoration:underline; }
  .faces { flex:1; display:flex; flex-wrap:wrap; align-items:center; gap:9px; padding:4px; }
  .person { position:relative; display:flex; border-radius:var(--avatar-radius); transition:box-shadow 120ms var(--ease-out-fast),opacity 150ms var(--ease-out-fast); }
  .person.speaking { box-shadow:0 0 0 2px var(--accent-soft),0 0 0 4px var(--accent); }
  .waiting { opacity:.55; }
  i { position:absolute; bottom:-3px; right:-4px; display:grid; place-items:center; border-radius:50%; width:16px; height:16px; background:var(--ink); color:var(--surface); }
  .failed,.leave { color:var(--surface); background:var(--danger); }
  .record { display:flex; align-items:center; gap:6px; white-space:nowrap; color:var(--dim); padding:6px; font-size:12px; font-weight:550; border-radius:8px; }
  .record.off { min-width:0; max-width:min(280px,46vw); }
  button.record,.icon:not(.leave) { background:var(--surface); }
  button.record.confirm { background:var(--danger); color:var(--surface); }
  button.record:hover,.icon:hover { filter:brightness(.92); }
  .leave:hover { color:var(--surface); background:var(--danger); }
  b { width:7px; height:7px; border-radius:50%; background:var(--danger); }
  .muted { color:var(--danger); }
  @media(max-width:760px) { section {margin-inline:11px; padding:6px 8px; gap:5px;} }
  @media(max-width:540px) { .identity strong {display:none;} .identity {max-width:18%;padding:0;} .identity:has(a) :global(svg) {display:none;} }
</style>
