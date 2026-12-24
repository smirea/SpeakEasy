<script module lang="ts">
  import { onForget } from "./api.ts";

  const photoSizes = new Map<string, { w: number; h: number }>();
  const photoSizeLimit = 500;

  function recordPhotoSize(key: string, img: HTMLImageElement) {
    if (!img.naturalWidth || !img.naturalHeight) return;
    if (photoSizes.has(key)) return;
    photoSizes.set(key, { w: img.naturalWidth, h: img.naturalHeight });
    while (photoSizes.size > photoSizeLimit) {
      const oldest = photoSizes.keys().next().value;
      if (oldest === undefined) break;
      photoSizes.delete(oldest);
    }
  }

  onForget(() => photoSizes.clear());
</script>

<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { touchTip } from "./touchTip.ts";
  import { celebrate, finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import { Clock3, Download, File, Mail, SmilePlus, X } from "@whimsical-icons/lucide-svelte";
  import type { Message } from "@repo/shared";
  import { size } from "./api.ts";
  import type { Outgoing, Room } from "./room.svelte.ts";
  import AudioAttachment from "./AudioAttachment.svelte";
  import Embedded from "./Embedded.svelte";
  import Modal from "./Modal.svelte";
  import Document from "./blocks/Document.svelte";
  import Emote from "./icons/Emote.svelte";

  let {
    room,
    message: m,
    item,
    compact = false,
    picked = $bindable(),
    pickerOpen = false,
    onDraft,
    onReact,
    onOpenPicker,
  }: {
    room: Room;
    message: Message;
    item?: Outgoing;
    compact?: boolean;
    picked?: string;
    pickerOpen?: boolean;
    onDraft: (text: string) => void;
    onReact: (emoji: string) => void;
    onOpenPicker: (anchor: DOMRect) => void;
  } = $props();

  let picture = $state.raw<Message["files"][number]>();
  const visibleFiles = $derived(m.html ? m.files.filter(f => !f.inline) : m.files);

  function fileMime(type: string) {
    return type.split(";")[0].trim().toLowerCase();
  }

  function confirmReaction(button: HTMLButtonElement, emoji: string, mine: boolean) {
    // Carry the gesture from the picker to the chip once the vote arrives.
    if (mine && picked === emoji) {
      picked = undefined;
      celebrate(button);
    }
  }
</script>

<div class="message-body" class:compact>
  {#if m.origin === "email"}
    {@const short = m.text.length < 600}
    {@const emailOpen = room.folds.isOpen("email:" + m.seq, short)}
    {@const subject = m.text.split("\n")[0]}
    {@const body = m.text.split("\n").slice(1).join("\n").trim()}
    <details class="email" open={emailOpen}
      ontoggle={e => room.folds.set("email:" + m.seq, e.currentTarget.open, short)}
      {@attach feedback("EmailMessage", () => ({ attachments: visibleFiles.length, html: !!m.html }))}>
      <summary><Mail size={16}/><b>{subject}</b><small>{m.sender}</small></summary>
      {#if m.html}
        {#if emailOpen}
          <div class="email-html">
            {#if body}
              <Embedded {room} fileKey={m.html} title={subject || "Email"} email>
                {#snippet fallback()}<div class="email-text">{body}</div>{/snippet}
              </Embedded>
            {:else}
              <Embedded {room} fileKey={m.html} title={subject || "Email"} email/>
            {/if}
          </div>
        {/if}
      {:else}
        <div class="email-text">{body}</div>
      {/if}
    </details>
  {:else if m.text}
    <div class="words"><Document text={m.text} {room} place={{ onDraft }}/></div>
  {/if}
  {#if visibleFiles.length}
    <div class="attachments" role="group" aria-label="Message attachments"
      {@attach feedback("MessageAttachments", () => ({ count: visibleFiles.length }))}>
      {#if visibleFiles.length > 1 && visibleFiles.every(f => f.key && (fileMime(f.type) === "audio/mp4" || fileMime(f.type) === "audio/webm") && f.name.startsWith("Huddle-"))}
        {#key visibleFiles[0].key}<AudioAttachment {room} files={visibleFiles}/>{/key}
      {:else}
        {#each visibleFiles as file, i (file.key || i)}
          {@const mime = fileMime(file.type)}
          {#if !file.key}
            <div class="file"><File size={compact ? 15 : 16}/><span class="truncate">{file.name}</span></div>
          {:else if /^image\/(jpeg|png|webp|gif|avif)$/.test(mime)}
            {@const dims = photoSizes.get(file.key)}
            <button class="photo" onclick={() => (picture = file)}>
              <img src={room.fileUrl(file.key)} alt={file.name} loading="lazy" decoding="async"
                width={dims?.w} height={dims?.h}
                onload={e => recordPhotoSize(file.key, e.currentTarget as HTMLImageElement)}/>
            </button>
          {:else if /^audio\/(mp4|webm|mpeg|ogg|wav)$/.test(mime)}
            {#key file.key}<AudioAttachment {room} files={[file]}/>{/key}
          {:else}
            <a class="file" download={file.name} href={room.fileUrl(file.key)}>
              <File size={compact ? 18 : 20}/><span class="truncate grow">{file.name} <small>{size(file.size)}</small></span><Download size={compact ? 15 : 16}/>
            </a>
          {/if}
        {/each}
      {/if}
    </div>
  {/if}
  {#if Object.keys(m.reactions).length}
    <div class="reactions" role="group" aria-label="Reactions"
      {@attach feedback("Reactions", () => ({ count: Object.keys(m.reactions).length }))}>
      {#each Object.entries(m.reactions) as [emoji, ids] (emoji)}
        {@const mine = ids.includes(room.user)}
        {@const custom = emoji.startsWith(":") && emoji.endsWith(":") ? room.emojiMap.get(emoji.slice(1, -1)) : undefined}
        <button
          class:mine
          title={ids.map(id => room.member(id).name).join(", ")}
          aria-pressed={mine}
          onclick={() => onReact(emoji)}
          {@attach node => confirmReaction(node, emoji, mine)}
          {@attach touchTip}
          out:finishGesture
        >
          <Emote {emoji} src={custom ? room.fileUrl(custom.key) : undefined} size={custom ? (compact ? 15 : 16) : (compact ? 13 : 14)}/>
          {ids.length}
        </button>
      {/each}
      <button
        class="bubble"
        aria-label="Add reaction"
        aria-haspopup="dialog"
        aria-expanded={pickerOpen}
        onclick={e => onOpenPicker(e.currentTarget.getBoundingClientRect())}
      ><SmilePlus size={compact ? 14 : 15}/></button>
    </div>
  {/if}
  {#if item?.error}
    <div class="failed" {@attach feedback("SendFailure", () => ({ attachments: m.files.length }))}>
      <span>{item.error}</span>
      <button class="link" onclick={() => room.retrySend(item)}>Retry</button>
      <button class="icon tiny bubble end" aria-label="Discard" onclick={() => room.discard(m.clientId)}><X size={14}/></button>
    </div>
  {:else if item}
    <span class="sending"><Clock3 size={11}/> Sending</span>
  {/if}
</div>

{#if picture}
  <Modal title={picture.name} close={() => (picture = undefined)} wide>
    <img style="max-height:68dvh;margin:auto" src={room.fileUrl(picture.key)} alt={picture.name}/>
    <a class="link" style="margin-top:14px" href={room.fileUrl(picture.key)} download={picture.name}><Download size={16}/> Download</a>
  </Modal>
{/if}

<style>
  .message-body { min-width:0; }
  .email { margin-block:7px; border-radius:9px; border:1px solid var(--line); padding:11px; font-size:13px; overflow-wrap:anywhere; }
  summary { display:flex; align-items:center; gap:8px; cursor:pointer; flex-wrap:wrap; }
  summary small { color:var(--muted); font-size:11px; }
  .email .email-text { margin-top:10px; white-space:pre-wrap; }
  .email .email-html { margin-top:10px; border-radius:7px; overflow:hidden; background:#fff; border:1px solid var(--line); }
  .email .email-html:has(> .email-text) { background:transparent; border:0; border-radius:0; margin-top:0; }
  /* Blocks span the pane. What they hold lines up with the text, and strips scroll edge to edge. */
  .words { --gutter-start:calc(var(--row-start) + var(--reply-start, 0px)); --gutter-end:calc(var(--row-end) + var(--reply-end, 0px)); }
  .attachments { display:flex; flex-wrap:wrap; gap:7px; margin-top:7px; }
  .compact .attachments { gap:6px; margin-top:6px; }
  .photo img { display:block; width:auto; max-width:100%; height:auto; max-height:300px; object-fit:contain; border-radius:11px; }
  .compact .photo img { max-height:240px; border-radius:9px; }
  .photo { cursor:zoom-in; max-width:min(100%,400px); }
  .compact .photo { max-width:min(100%,340px); }
  .file { display:flex; align-items:center; gap:10px; border:1px solid var(--line); padding:10px 12px; border-radius:9px; color:var(--dim); font-size:13px; width:min(290px,100%); }
  .compact .file { gap:8px; padding:8px 10px; border-radius:8px; font-size:12.5px; width:min(260px,100%); }
  .file:hover { background:var(--soft); }
  .file small { display:block; color:var(--muted); }
  .reactions { display:flex; align-items:center; gap:5px; flex-wrap:wrap; margin-top:6px; }
  .compact .reactions { gap:4px; margin-top:5px; }
  .reactions button { display:flex; gap:5px; align-items:center; justify-content:center; height:25px; padding:0 8px; border-radius:15px; background:var(--soft); color:var(--dim); font-size:12px; font-weight:540; border:1px solid transparent; }
  .compact .reactions button { gap:4px; height:23px; padding:0 7px; border-radius:13px; font-size:11.5px; }
  .reactions button.mine { color:var(--accent); border-color:color-mix(in srgb,var(--accent) 30%,transparent); background:var(--accent-soft); }
  .reactions button:hover { border-color:var(--edge); }
  .reactions button:active { scale:.98; transition-duration:65ms; }
  .failed { display:flex; align-items:center; gap:8px; font-size:12px; color:var(--danger); margin-top:4px; }
  .sending { font-size:11px; display:inline-flex; color:var(--muted); align-items:center; gap:4px; }
</style>
