<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { tick } from "svelte";
  import { Download, Share } from "@whimsical-icons/lucide-svelte";
  import type { FileRef } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";

  let { room, files }: { room: Room; files: FileRef[] } = $props();
  let part = $state(0);
  let player: HTMLAudioElement;
  let preparing = $state(false);
  let prepared: File[] | undefined;
  const file = $derived(files[part] ?? files[0]);
  const canShare = $derived(navigator.canShare?.({ files: [new File([], file.name, { type: file.type })] }));

  $effect(() => {
    void files;
    part = 0;
    prepared = undefined;
  });

  async function next() {
    if (part + 1 === files.length) {
      part = 0;
      return;
    }
    part++;
    await tick();
    await player.play().catch(()=>room.toast("Press play to continue."));
  }

  async function share() {
    preparing = true;
    try {
      prepared ??= await Promise.all(files.map(async f => {
        const response = await fetch(room.fileUrl(f.key));
        if (!response.ok) throw new Error();
        return new File([await response.blob()], f.name, { type: f.type });
      }));
      if (!navigator.canShare({ files: prepared })) {
        prepared = undefined;
        return room.toast("Download the audio to share it on this device.");
      }
      if (navigator.userActivation && !navigator.userActivation.isActive)
        return room.toast("Audio ready. Tap Share again.");
      await navigator.share({ files: prepared });
      prepared = undefined;
    } catch (error) {
      prepared = undefined;
      if (!(error instanceof DOMException && error.name === "AbortError")) room.toast("Couldn’t share this audio. Try downloading it.");
    } finally {
      preparing = false;
    }
  }
</script>

<div class="audio" {@attach feedback(undefined, () => ({ parts: files.length, part: part + 1, preparing }))}>
  <audio bind:this={player} controls preload="metadata" src={room.fileUrl(file.key)} onended={next} aria-label={file.name}></audio>
  <div class="tools">
    {#if files.length>1}
      <select aria-label="Recording part" bind:value={part}>
        {#each files as _,i}<option value={i}>Part {i+1} of {files.length}</option>{/each}
      </select>
    {:else}<span class="truncate">{file.name}</span>{/if}
    <div class="grow"></div>
    <a class="icon" href={room.fileUrl(file.key)} download={file.name} title="Download audio" aria-label="Download audio"><Download size={16}/></a>
    {#if canShare}
      <button class="icon" title="Share audio" aria-label="Share audio" disabled={preparing} onclick={share}><Share size={16}/></button>
    {/if}
  </div>
</div>

<style>
  .audio { width:min(355px,100%); padding:5px 6px 2px; background:var(--soft); border-radius:14px; }
  audio { display:block; width:100%; height:42px; }
  .tools { display:flex; align-items:center; padding-left:9px; font-size:12px; color:var(--dim); gap:3px; }
  select { background:var(--soft); }
</style>
