<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { onMount, tick, untrack } from "svelte";
  import { slide } from "svelte/transition";
  import { sineInOut } from "svelte/easing";
  import { celebrate, finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import {
    ArrowUp,
    Check,
    Clock3,
    Copy,
    Download,
    Ellipsis,
    File as FileIcon,
    Paperclip,
    Pencil,
    Smile,
    SmilePlus,
    Trash2,
    X,
  } from "@whimsical-icons/lucide-svelte";
  import { canDeleteMessage, excerpt, historyLimit, maxFile, maxText, type Member, type Message } from "@repo/shared";
  import { cached, day, remember, size, time } from "./api.ts";
  import { popover } from "./popover.ts";
  import type { Outgoing, Room } from "./room.svelte.ts";
  import AgentProgress from "./AgentProgress.svelte";
  import AudioAttachment from "./AudioAttachment.svelte";
  import Avatar from "./Avatar.svelte";
  import Embedded from "./Embedded.svelte";
  import EmojiPicker from "./EmojiPicker.svelte";
  import MessageInput from "./MessageInput.svelte";
  import Modal from "./Modal.svelte";
  import ProgressTimeline from "./ProgressTimeline.svelte";
  import RichText from "./RichText.svelte";
  import Emote from "./icons/Emote.svelte";

  let {
    room,
    root,
    open,
    autoFocus = false,
    close,
  }: {
    room: Room;
    root: Message;
    open: (dialog: string, target?: string) => void;
    autoFocus?: boolean;
    close: () => void;
  } = $props();

  const draftKey = untrack(() => `draft:${room.user}:${room.space.id}:${root.channel}:t:${root.seq}`);
  let text = $state(untrack(() => cached<string>(draftKey) ?? ""));
  let original = $state("");
  let editing = $state.raw<Message>();
  let files = $state.raw<File[]>([]);
  let saving = $state(false);
  let loading = $state(false);
  let loadingEarlier = $state(false);
  let dragDepth = $state(0);
  let visible = $state(!document.hidden);
  let input = $state<MessageInput>();
  let composerEl = $state<HTMLDivElement>();
  let fileInput = $state<HTMLInputElement>();
  let sendButton = $state<HTMLButtonElement>();
  let attachButton = $state<HTMLButtonElement>();
  let cursor = $state(0);
  let mentionIndex = $state(0);
  let dismissed = $state(false);
  const listId = $props.id();

  let menuSeq = $state<number>();
  let deleting = $state.raw<Message>();
  let busy = $state(false);
  let picture = $state.raw<Message["files"][number]>();
  let picker = $state.raw<{ anchor: DOMRect; seq?: number; from: "composer" | "reactions" | "actions" }>();
  let picked = $state<{ seq: number; emoji: string }>();

  const rawReplies = $derived(room.threads.get(root.seq) ?? []);
  const replies = $derived(rawReplies.filter(m => !m.deleted));
  const outgoing = $derived(room.outgoing.filter(o => o.message.channel === root.channel && o.message.thread === root.seq));
  const oldest = $derived(rawReplies[0]?.seq);
  const hasEarlier = $derived(rawReplies.length >= historyLimit && !room.threadEnd.includes(root.seq));
  const latestSeq = $derived(Math.max(root.threadSummary?.lastSeq ?? 0, rawReplies.at(-1)?.seq ?? 0));

  const query = $derived(
    text
      .slice(0, cursor)
      .match(/(?:^|\s)@([\w-]*)$/)?.[1]
      .toLowerCase(),
  );
  const choices = $derived(
    query === undefined || dismissed
      ? []
      : room.members
          .filter(m => m.handle.includes(query!) || m.name.toLowerCase().includes(query!) || m.aliases?.includes(query!))
          .sort((a, b) => Number(b.handle.startsWith(query!)) - Number(a.handle.startsWith(query!)))
          .slice(0, 7),
  );
  const canSend = $derived(
    !!(text.trim() || files.length || editing?.files.length || editing?.card) && !saving && text.length <= maxText,
  );

  onMount(() => {
    if (autoFocus) void tick().then(() => composerEl?.scrollIntoView({ block: "nearest" }));
  });

  $effect(() => {
    if (!root.threadSummary?.count || room.threadLoaded.includes(root.seq) || untrack(() => loading)) return;
    loading = true;
    void room
      .loadThread(root.channel, root.seq)
      .catch(room.report)
      .finally(() => {
        loading = false;
      });
  });

  $effect(() => {
    if (visible && latestSeq > 0) room.markThreadSeen(root.seq, latestSeq);
  });
  $effect(() => {
    if (!editing) remember(draftKey, text || null);
  });
  $effect(() => {
    if (editing && rawReplies.some(m => m.seq === editing?.seq && m.deleted)) {
      text = original;
      editing = undefined;
    }
  });

  function grouped(message: Message, previous?: Message) {
    return (
      !!previous &&
      previous.author === message.author &&
      previous.origin === message.origin &&
      message.at - previous.at < 180000 &&
      !message.edited &&
      day(message.at) === day(previous.at)
    );
  }
  function changed(position: number, dismiss: boolean) {
    cursor = position;
    dismissed = dismiss;
    mentionIndex = 0;
  }
  function focus(position?: number) {
    cursor = position ?? text.length;
    input?.focus(cursor);
  }
  function resetEdit() {
    if (editing) text = original;
    editing = undefined;
    dismissed = true;
    focus();
  }
  function startEdit(message: Message) {
    if (!editing) original = text;
    editing = message;
    text = message.text;
    dismissed = true;
    focus();
  }
  function draftText(value: string) {
    if (editing) resetEdit();
    if (value) text = text ? text + "\n" + value : value;
    dismissed = true;
    focus();
  }
  function insertEmoji(value: string) {
    input?.insert(value);
    picker = undefined;
  }
  function choose(member: Member) {
    input?.finishComposition();
    if (query === undefined) return;
    const start = cursor - query.length - 1;
    input?.insert("@" + member.handle + " ", { start, end: cursor });
    dismissed = true;
  }
  function attach(items: File[]) {
    if (editing) {
      room.toast("Finish editing before adding files.");
      return;
    }
    if (files.length + items.length > 10 || items.some(f => f.size > maxFile || !f.size)) {
      room.toast("Choose up to 10 nonempty files of 20 MB or less.");
      return;
    }
    files = [...files, ...items];
    if (items.length && attachButton) celebrate(attachButton);
    focus();
  }
  async function submit() {
    input?.finishComposition();
    if (!canSend) return;
    if (editing) {
      saving = true;
      try {
        await room.call("messages", { seq: editing.seq, text: text.trim() }, "PATCH");
        resetEdit();
      } catch (err) {
        room.report(err);
      } finally {
        saving = false;
      }
      return;
    }
    room.send(text.trim(), files, undefined, root.seq);
    text = "";
    cursor = 0;
    files = [];
    picker = undefined;
    focus();
    void tick().then(() => composerEl?.scrollIntoView({ block: "nearest" }));
  }
  function keydown(e: KeyboardEvent) {
    if (choices.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        mentionIndex = (mentionIndex + (e.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
        e.preventDefault();
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        choose(choices[mentionIndex] ?? choices[0]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        dismissed = true;
        return;
      }
    }
    if (e.key === "Escape") {
      if (editing) {
        e.preventDefault();
        resetEdit();
        return;
      }
      if (!text && !files.length && !replies.length && !outgoing.length) {
        e.preventDefault();
        close();
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && (!matchMedia("(pointer:coarse)").matches || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (canSend && sendButton) celebrate(sendButton);
      void submit();
    }
    if (e.key === "ArrowUp" && !text && !files.length) {
      const last = replies.findLast(m => m.author === room.user && m.origin === "human");
      if (last) {
        e.preventDefault();
        startEdit(last);
      }
    }
  }
  async function earlier() {
    if (loadingEarlier || !oldest) return;
    loadingEarlier = true;
    try {
      await room.loadThread(root.channel, root.seq, oldest);
    } catch (err) {
      room.report(err);
    } finally {
      loadingEarlier = false;
    }
  }
  function react(seq: number, emoji: string) {
    const target = replies.find(m => m.seq === seq);
    picked = picker && !target?.reactions[emoji]?.includes(room.user) ? { seq, emoji } : undefined;
    picker = undefined;
    room.call("reaction", { seq, emoji }).catch(err => {
      if (picked?.seq === seq && picked.emoji === emoji) picked = undefined;
      room.report(err);
    });
  }
  function confirmReaction(button: HTMLButtonElement, seq: number, emoji: string, mine: boolean) {
    if (mine && picked?.seq === seq && picked.emoji === emoji) {
      picked = undefined;
      celebrate(button);
    }
  }
  async function remove() {
    if (!deleting) return;
    const seq = deleting.seq;
    deleting = undefined;
    busy = true;
    try {
      await room.call("messages", { seq }, "DELETE");
    } catch (err) {
      room.report(err);
    } finally {
      busy = false;
    }
  }
  function copy(message: Message) {
    menuSeq = undefined;
    navigator.clipboard
      .writeText(message.text)
      .then(() => room.toast("Message copied"))
      .catch(() => room.toast("Couldn’t access your clipboard."));
  }
  function reveal(node: HTMLElement) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return { duration: 0 };
    return slide(node, { duration: 150, easing: sineInOut });
  }
</script>

<svelte:document
  onvisibilitychange={() => (visible = !document.hidden)}
  onkeydown={e => {
    if (menuSeq !== undefined && !e.defaultPrevented && e.key === "Escape") {
      e.preventDefault();
      menuSeq = undefined;
    }
  }}
/>

<div
  class="thread-panel"
  class:dropping={dragDepth > 0}
  transition:reveal
  onintroend={() => { if (autoFocus) composerEl?.scrollIntoView({ block: "nearest" }); }}
  role="region"
  aria-label="Thread replies"
  {@attach feedback("ThreadPanel", () => ({ root: root.seq, replies: replies.length, loading }))}
  ondragenter={e => {
    if (e.dataTransfer?.types.includes("Files") && !room.channel?.dm) {
      e.preventDefault();
      e.stopPropagation();
      dragDepth++;
    }
  }}
  ondragover={e => {
    if (e.dataTransfer?.types.includes("Files") && !room.channel?.dm) {
      e.preventDefault();
      e.stopPropagation();
    }
  }}
  ondragleave={e => {
    e.stopPropagation();
    dragDepth = Math.max(0, dragDepth - 1);
  }}
  ondrop={e => {
    e.preventDefault();
    e.stopPropagation();
    dragDepth = 0;
    if (!room.channel?.dm && e.dataTransfer?.files.length) attach([...e.dataTransfer.files]);
  }}
>
  {#if loading && !replies.length}
    <div class="thread-loading">Loading replies…</div>
  {:else if hasEarlier}
    <button class="earlier link" disabled={loadingEarlier} onclick={earlier}>
      {loadingEarlier ? "Loading…" : "Show earlier replies"}
    </button>
  {/if}

  {#snippet renderReply(m: Message, item?: Outgoing, isGrouped = false)}
    {@const author = room.member(m.author)}
    {@const own = m.author === room.user}
    {@const external = m.origin === "email" || m.origin === "webhook"}
    {@const canEdit = own && !external}
    {@const canDelete = canDeleteMessage(m, room.me, room.role())}
    {@const menuOpen = menuSeq === m.seq}
    {@const emojiOpen = picker?.seq === m.seq}
    <div
      class="reply-row"
      class:grouped={isGrouped}
      class:pending={item && !item.error}
      role="listitem"
      id={"m" + m.seq}
      {@attach feedback("ThreadReply", () => ({ grouped: isGrouped, edited: !!m.edited, pending: !!item && !item.error }))}
    >
      {#if !isGrouped}
        <div class="reply-meta">
          <button class="reply-avatar" onclick={() => open("member", m.author)} aria-label={author.name}>
            <Avatar {room} member={author} size={20}/>
          </button>
          <button class="name truncate" class:agent-name={author.kind === "agent"} onclick={() => open("member", m.author)}>
            {author.name}
          </button>
          {#if m.origin !== "human"}<span class="origin" class:external>{m.origin}</span>{/if}
          {#if m.progress}
            <ProgressTimeline progress={m.progress} at={m.at} completed/>
          {:else}
            <time title={new Date(m.at).toLocaleString()}>{time(m.at)}</time>
          {/if}
          {#if m.edited}<span class="edited" title={new Date(m.edited).toLocaleString()}>edited</span>{/if}
        </div>
      {/if}
      <div class="reply-content">
        {#if m.text}
          <RichText text={m.text} {room}/>
        {/if}
        {#if m.card}
          <div class="card" {@attach feedback("ThreadCard", () => ({ hasTitle: !!m.card?.title }))}>
            <div class="label">{m.card.title}</div>
            <Embedded fileKey={m.card.key} title={m.card.title} height={m.card.height} onDraft={draftText}/>
          </div>
        {/if}
        {#if m.files.length}
          <div class="attachments" role="group" aria-label="Message attachments">
            {#if m.files.every(f => f.key && (f.type === "audio/mp4" || f.type === "audio/webm"))}
              {#key m.files[0].key}<AudioAttachment {room} files={m.files}/>{/key}
            {:else}
              {#each m.files as file}
                {#if !file.key}
                  <div class="file"><FileIcon size={15}/><span class="truncate">{file.name}</span></div>
                {:else if /^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)}
                  <button class="photo" onclick={() => (picture = file)}>
                    <img src={room.fileUrl(file.key)} alt={file.name} loading="lazy"/>
                  </button>
                {:else}
                  <a class="file" download={file.name} href={room.fileUrl(file.key)}>
                    <FileIcon size={18}/><span class="truncate grow">{file.name} <small>{size(file.size)}</small></span><Download size={15}/>
                  </a>
                {/if}
              {/each}
            {/if}
          </div>
        {/if}
        {#if Object.keys(m.reactions).length}
          <div class="reactions" role="group" aria-label="Reactions">
            {#each Object.entries(m.reactions) as [emoji, ids] (emoji)}
              {@const mine = ids.includes(room.user)}
              {@const custom = room.emoji.find(e => ":" + e.name + ":" === emoji)}
              <button
                class:mine
                title={ids.map(id => room.member(id).name).join(", ")}
                aria-pressed={mine}
                onclick={() => react(m.seq, emoji)}
                {@attach node => confirmReaction(node, m.seq, emoji, mine)}
                out:finishGesture
              >
                <Emote {emoji} src={custom ? room.fileUrl(custom.key) : undefined} size={custom ? 15 : 13}/>
                {ids.length}
              </button>
            {/each}
            <button
              class="bubble"
              aria-label="Add reaction"
              aria-haspopup="dialog"
              aria-expanded={emojiOpen && picker?.from === "reactions"}
              onclick={e => (picker = { anchor: e.currentTarget.getBoundingClientRect(), seq: m.seq, from: "reactions" })}
            ><SmilePlus size={14}/></button>
          </div>
        {/if}
        {#each room.progress.get(m.seq) ?? [] as progress (progress.agent)}
          <AgentProgress {room} {progress} {open}/>
        {/each}
        {#if item?.error}
          <div class="failed">
            <span>{item.error}</span>
            <button class="link" onclick={() => room.retrySend(item)}>Retry</button>
            <button class="icon tiny bubble end" aria-label="Discard" onclick={() => room.discard(m.clientId)}><X size={14}/></button>
          </div>
        {:else if item}
          <span class="edited"><Clock3 size={11}/> Sending</span>
        {/if}
      </div>
      {#if !item}
        {#if menuOpen}<button class="away" aria-label="Close reply menu" onclick={() => (menuSeq = undefined)}></button>{/if}
        <div class="reply-actions" class:opened={menuOpen || emojiOpen} role="group" aria-label="Reply actions">
          <button
            class="icon bubble left react-action"
            aria-label="React"
            aria-haspopup="dialog"
            aria-expanded={emojiOpen && picker?.from === "actions"}
            onclick={e => {
              menuSeq = undefined;
              picker = { anchor: e.currentTarget.getBoundingClientRect(), seq: m.seq, from: "actions" };
            }}
          ><SmilePlus size={15}/></button>
          <button
            class="icon bubble left"
            aria-label="Reply actions"
            aria-expanded={menuOpen}
            onclick={() => (menuSeq = menuOpen ? undefined : m.seq)}
          ><Ellipsis size={16}/></button>
          {#if menuOpen}
            <div {@attach popover} out:finishGesture class="popover options" {@attach feedback("ThreadReplyMenu", () => ({ canEdit, canDelete }))}>
              <button class="menu-item touch-react" onclick={e => { menuSeq = undefined; picker = { anchor: e.currentTarget.getBoundingClientRect(), seq: m.seq, from: "actions" }; }}><SmilePlus size={15}/>Add reaction</button>
              {#if m.text}<button class="menu-item" onclick={() => copy(m)}><Copy size={15}/>Copy text</button>{/if}
              {#if canEdit}<button class="menu-item" onclick={() => { menuSeq = undefined; startEdit(m); }}><Pencil size={15}/>Edit</button>{/if}
              {#if canDelete}
                <button class="menu-item danger" disabled={busy} onclick={() => { menuSeq = undefined; deleting = m; }}><Trash2 size={15}/>Delete</button>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </div>
  {/snippet}

  {#if replies.length || outgoing.length}
    <div class="reply-list" role="list">
      {#each replies as reply, i (reply.seq)}
        {@render renderReply(reply, undefined, grouped(reply, replies[i - 1]))}
      {/each}
      {#each outgoing as item (item.message.clientId)}
        {@render renderReply(item.message, item, false)}
      {/each}
    </div>
  {/if}

  {#if !room.channel?.dm}
    <div class="thread-composer" bind:this={composerEl} {@attach feedback("ThreadComposer", () => ({ editing: !!editing, files: files.length, canSend }))}>
      {#if choices.length}
        <div {@attach popover} class="popover choices" id={listId} role="listbox" aria-label="Mention suggestions">
          {#each choices as member, i}
            <button
              class="menu-item"
              class:active={i === mentionIndex}
              role="option"
              id={`${listId}-${i}`}
              aria-selected={i === mentionIndex}
              tabindex="-1"
              onmousedown={e => e.preventDefault()}
              onclick={() => choose(member)}
            >
              <Avatar {room} {member} size={22}/><b class="truncate" class:agent-name={member.kind === "agent"}>{member.name}</b>
              {#if member.kind === "agent"}<small class="muted truncate">{room.agentStatus(member.id).label}</small>{/if}
            </button>
          {/each}
        </div>
      {/if}
      {#if editing}
        <div class="edit-bar row">
          <Pencil size={13}/>
          <span class="grow truncate"><b>Editing reply</b> <span class="muted"><RichText {room} text={excerpt(editing).text} inline/></span></span>
          <button class="icon tiny bubble end" aria-label="Cancel edit" onclick={resetEdit}><X size={14}/></button>
        </div>
      {/if}
      {#if files.length && !editing}
        <div class="draft-files">
          {#each files as file, i}
            <span class="draft-file row">
              <FileIcon size={14}/><span class="truncate">{file.name}</span>
              <small>{size(file.size)}</small>
              <button class="icon tiny" aria-label={`Remove file ${i + 1} of ${files.length}`} onclick={() => (files = files.filter((_, j) => j !== i))}><X size={13}/></button>
            </span>
          {/each}
        </div>
      {/if}
      <div class="entry">
        <MessageInput
          bind:this={input}
          bind:text
          {room}
          {keydown}
          {changed}
          {attach}
          listId={choices.length ? listId : undefined}
          activeIndex={mentionIndex}
          placeholder="Reply in thread…"
          autofocus={autoFocus}
          handleFirstTab={false}
          compact
        />
        <div class="tools" role="group" aria-label="Thread composer tools">
          <input
            type="file"
            multiple
            hidden
            aria-label="Attach files to thread"
            bind:this={fileInput}
            onchange={e => {
              attach([...(e.currentTarget.files ?? [])]);
              e.currentTarget.value = "";
            }}
          />
          {#if !editing}
            <button bind:this={attachButton} class="icon tiny bubble" aria-label="Attach files" onclick={() => fileInput?.click()}>
              <Paperclip size={15}/>
            </button>
          {/if}
          <button
            class="icon tiny bubble emoji-btn"
            aria-label="Insert emoji"
            aria-haspopup="dialog"
            aria-expanded={picker?.from === "composer"}
            onclick={e => (picker = { anchor: e.currentTarget.getBoundingClientRect(), from: "composer" })}
          ><Smile size={15}/></button>
          {#if text.length > maxText - 300}<span class="hint">{maxText - text.length}</span>{/if}
          {#if !replies.length && !outgoing.length && !editing}
            <button class="icon tiny bubble" aria-label="Cancel thread" onclick={close}><X size={15}/></button>
          {/if}
          <button
            bind:this={sendButton}
            class="send bubble end"
            aria-label={editing ? "Save edit" : "Send reply"}
            disabled={!canSend}
            onclick={submit}
          >
            {#if editing}<Check size={15}/>{:else}<ArrowUp size={16} strokeWidth={2.4}/>{/if}
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>

{#if picker}
  <EmojiPicker
    {room}
    anchor={picker.anchor}
    pick={emoji => (picker?.seq !== undefined ? react(picker.seq, emoji) : insertEmoji(emoji))}
    add={() => {
      picker = undefined;
      open("emoji");
    }}
    close={() => (picker = undefined)}
  />
{/if}
{#if deleting}
  <Modal title="Delete reply?" close={() => (deleting = undefined)}>
    <div class="stack">
      <div class="preview"><RichText text={deleting.text || deleting.card?.title || deleting.files[0]?.name || ""} {room} inline/></div>
      <div class="row">
        <div class="grow"></div>
        <button class="btn" onclick={() => (deleting = undefined)}>Cancel</button>
        <button class="btn danger" onclick={remove} disabled={busy}>Delete</button>
      </div>
    </div>
  </Modal>
{/if}
{#if picture}
  <Modal title={picture.name} close={() => (picture = undefined)} wide>
    <img style="max-height:68dvh;margin:auto" src={room.fileUrl(picture.key)} alt={picture.name}/>
    <a class="link" style="margin-top:14px" href={room.fileUrl(picture.key)} download={picture.name}><Download size={16}/> Download</a>
  </Modal>
{/if}

<style>
  .thread-panel {
    margin-top: 6px;
    padding: 2px 0 4px 12px;
    border-left: 2px solid var(--line);
    transition: border-color 140ms;
  }
  .thread-panel:focus-within, .thread-panel.dropping {
    border-left-color: color-mix(in srgb, var(--accent) 48%, var(--line));
  }
  .thread-loading { font-size: 12px; color: var(--muted); padding: 4px 0 8px; }
  .earlier { font-size: 12px; margin: 2px 0 8px; }
  .reply-list { display: flex; flex-direction: column; }
  .reply-row {
    position: relative;
    padding: 5px 6px 5px 4px;
    margin-left: -4px;
    border-radius: 8px;
    transition: background-color 110ms, opacity 135ms;
  }
  .reply-row + .reply-row { margin-top: 2px; }
  .reply-row.grouped { margin-top: 0; padding-top: 1px; padding-bottom: 2px; }
  .reply-row.pending { opacity: .62; }
  .reply-row:hover, .reply-row:focus-within { background: color-mix(in srgb, var(--soft) 55%, transparent); }
  .reply-meta { display: flex; align-items: center; gap: 6px; margin-bottom: 2px; min-width: 0; }
  .reply-avatar { display: flex; flex: none; }
  .name { font-weight: 630; letter-spacing: -.012em; font-size: 13.5px; }
  .name:hover { text-decoration: underline; }
  time { color: var(--muted); font-size: 11px; white-space: nowrap; }
  .origin { font-size: 10px; line-height: 15px; color: var(--accent); background: var(--accent-soft); border-radius: 5px; padding: 0 5px; font-weight: 580; text-transform: capitalize; }
  .origin.external { color: var(--warn); background: var(--warning-bg); }
  .edited { font-size: 11px; display: inline-flex; color: var(--muted); align-items: center; gap: 4px; }
  .reply-content { min-width: 0; }
  .card { margin-top: 7px; max-width: 680px; }
  .card .label { font-size: 12px; color: var(--dim); margin-bottom: 4px; }
  .attachments { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .photo img { display: block; max-height: 240px; object-fit: contain; border-radius: 9px; }
  .photo { cursor: zoom-in; max-width: min(100%, 340px); }
  .file { display: flex; align-items: center; gap: 8px; border: 1px solid var(--line); padding: 8px 10px; border-radius: 8px; color: var(--dim); font-size: 12.5px; width: min(260px, 100%); }
  .file:hover { background: var(--soft); }
  .file small { display: block; color: var(--muted); }
  .reactions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-top: 5px; }
  .reactions button { display: flex; gap: 4px; align-items: center; justify-content: center; height: 23px; padding: 0 7px; border-radius: 13px; background: var(--soft); color: var(--dim); font-size: 11.5px; font-weight: 540; border: 1px solid transparent; }
  .reactions button.mine { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 30%, transparent); background: var(--accent-soft); }
  .reactions button:hover { border-color: var(--edge); }
  .reply-actions {
    position: absolute; display: flex; top: -10px; right: 4px; padding: 2px;
    border: 1px solid var(--line); border-radius: 9px; background: var(--surface);
    box-shadow: 0 2px 6px #122b200c; opacity: 0; pointer-events: none; z-index: 1;
  }
  .reply-actions .icon { position: static; width: 26px; height: 25px; }
  .reply-row:hover .reply-actions, .reply-row:focus-within .reply-actions, .reply-actions.opened { opacity: 1; pointer-events: auto; }
  .reply-actions.opened { z-index: 15; }
  .away { position: fixed; inset: 0; cursor: default; z-index: 12; }
  .options { top: calc(100% + 3px); right: 0; width: 146px; }
  .options:popover-open { right: calc(anchor(right) + 1px); top: calc(anchor(bottom) + 2px); }
  .failed { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--danger); margin-top: 4px; }
  .preview { padding: 10px; border-radius: 8px; border: 1px solid var(--line); color: var(--dim); max-height: 130px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }

  .thread-composer {
    position: relative;
    margin-top: 6px;
    padding: 4px 5px 4px 7px;
    border: 1px solid var(--line);
    border-radius: 11px;
    background: var(--surface);
    transition: border-color 130ms, box-shadow 130ms;
  }
  .thread-composer:focus-within {
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 7%, transparent);
  }
  .entry { display: flex; align-items: flex-end; gap: 4px; }
  .tools { display: flex; align-items: center; flex: none; gap: 2px; padding-bottom: 1px; }
  .tools .icon { color: var(--muted); }
  .send { width: 27px; height: 27px; border-radius: 8px; display: grid; place-items: center; color: var(--accent-ink); background: var(--accent); }
  .send:hover:not(:disabled) { background: var(--accent-strong); }
  .send:disabled { color: var(--muted); background: var(--soft); opacity: 1; }
  .edit-bar { padding: 4px 6px; margin-bottom: 4px; border-radius: 7px; background: var(--soft); color: var(--accent); font-size: 11.5px; gap: 6px; }
  .draft-files { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 4px; }
  .draft-file { border: 1px solid var(--line); border-radius: 7px; gap: 5px; padding: 2px 4px 2px 7px; font-size: 11.5px; max-width: min(210px, 100%); }
  .draft-file small { color: var(--muted); white-space: nowrap; }
  .choices { bottom: calc(100% + 4px); left: 0; max-height: 30dvh; overflow: auto; width: min(280px, 100%); }
  .choices:popover-open { bottom: calc(anchor(top) + 4px); left: calc(anchor(left) + 1px); width: min(280px, anchor-size(width) - 2px); }

  .touch-react { display: none; }
  @media (hover: hover) and (prefers-reduced-motion: no-preference) {
    .reply-actions { translate: 0 2px; transition: opacity 100ms, translate 130ms var(--ease-out-fast); }
    .reply-row:hover .reply-actions, .reply-row:focus-within .reply-actions, .reply-actions.opened { translate: 0; }
  }
  @media (hover: none) {
    .reply-actions { opacity: 1; pointer-events: auto; top: 2px; right: 2px; box-shadow: none; border: 0; padding: 0; background: transparent; }
    .reply-actions .icon { opacity: .65; }
    .react-action { display: none; }
    .touch-react { display: flex; }
    .reply-meta { padding-right: 30px; }
    .reply-row.grouped { padding-right: 32px; }
  }
  @media (max-width: 760px) {
    .thread-panel { margin-left: -26px; padding-left: 10px; }
    .emoji-btn { display: none; }
    .tools .bubble::after { display: none; }
    .send { width: 32px; height: 32px; border-radius: 50%; }
  }
</style>
