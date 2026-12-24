<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { popover } from "./popover.ts";
  import { MediaQuery } from "svelte/reactivity";
  import { onDestroy, tick, untrack } from "svelte";
  import {
    ArrowUp,
    Check,
    File as FileIcon,
    Hash,
    Headphones,
    Paperclip,
    Pencil,
    Plus,
    Reply,
    Smile,
    X,
  } from "@whimsical-icons/lucide-svelte";
  import {
    excerpt,
    maxFile,
    maxText,
    type Channel,
    type Member,
    type Message,
    type Quote,
  } from "@repo/shared";
  import { emojiTrigger, searchEmoji, type EmojiSuggestion } from "@repo/shared/emoji";
  import { cached, remember, size } from "./api.ts";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import { holdReload } from "./app-update.ts";
  import type { Dialog } from "./dialogs.ts";
  import { celebrate, finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import Avatar from "./Avatar.svelte";
  import EmojiPicker from "./EmojiPicker.svelte";
  import MessageInput from "./MessageInput.svelte";
  import RichText from "./RichText.svelte";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    channelId: initialChannelId,
    open,
    thread,
    placeholder,
    autofocus = true,
    collapsed = false,
    canClose = false,
    onExpand,
    onClose,
    onSent,
    hasDraft = $bindable(false),
    isEditing = $bindable(false),
    isReplying = $bindable(false),
    pickerOpen = $bindable(false),
  }: {
    room: Room;
    channelId?: string;
    open: (dialog: Dialog, target?: string) => void;
    thread?: number;
    placeholder?: string;
    autofocus?: boolean;
    collapsed?: boolean;
    canClose?: boolean;
    onExpand?: () => void;
    onClose?: () => void;
    onSent?: () => void;
    hasDraft?: boolean;
    isEditing?: boolean;
    isReplying?: boolean;
    pickerOpen?: boolean;
  } = $props();
  const isActive = useActive();

  const compact = $derived(thread !== undefined);
  const channelId = untrack(() => initialChannelId ?? room.channelId);
  const draftKey = untrack(() =>
    thread !== undefined
      ? `draft:${room.user}:${room.space.id}:${channelId}:t:${thread}`
      : `draft:${room.user}:${room.space.id}:${channelId}`,
  );
  const saved = untrack(() => cached<string | { text?: string; reply?: Quote }>(draftKey) ?? "");

  let text = $state(typeof saved === "string" ? saved : typeof saved?.text === "string" ? saved.text : "");
  let target = $state.raw<Quote | undefined>(typeof saved === "string" || untrack(() => thread !== undefined) ? undefined : saved?.reply);
  let editing = $state.raw<Message>();
  let original = $state("");
  let files = $state.raw<File[]>([]);
  let saving = $state(false);
  let picker = $state.raw<DOMRect>();
  let more = $state(false);
  let cursor = $state(0);
  let mentionIndex = $state(0);
  let dismissed = $state(false);
  const listId = $props.id();
  const mobile = new MediaQuery("(max-width: 760px)");

  let box = $state<HTMLDivElement>();
  let choiceList = $state<HTMLDivElement>();
  let input = $state<MessageInput>();
  let fileInput = $state<HTMLInputElement>();
  let sendButton = $state<HTMLButtonElement>();
  let attachButton = $state<HTMLButtonElement>();
  let moreButton = $state<HTMLButtonElement>();
  let tools = $state<HTMLDivElement>();

  const channel = $derived(room.channelById(channelId));
  const sourceList = $derived(thread !== undefined ? (room.channelThreads(channelId).get(thread) ?? []) : room.channelTimeline(channelId));
  const parent = $derived(!compact && target ? room.channelTimeline(channelId).find(m => m.seq === target?.seq) : undefined);
  const reply = $derived(
    compact || editing || parent?.deleted || target?.deleted ? undefined : parent ? excerpt(parent) : target,
  );
  type Suggestion =
    | { kind: "mention"; member: Member }
    | { kind: "channel"; channel: Channel }
    | { kind: "emoji"; emoji: EmojiSuggestion };

  const trigger = $derived.by(() => {
    const prefix = text.slice(0, cursor);
    const mention = /(?:^|\s)@([\w-]*)$/.exec(prefix);
    if (mention) {
      return {
        kind: "mention" as const,
        query: mention[1].toLowerCase(),
        start: cursor - mention[1].length - 1,
        end: cursor,
      };
    }
    const channelMatch = /(?:^|\s)#([\p{L}\p{N}\p{M}_-]*)$/u.exec(prefix);
    if (channelMatch) {
      return {
        kind: "channel" as const,
        query: channelMatch[1].normalize("NFC").toLowerCase(),
        start: cursor - channelMatch[1].length - 1,
        end: cursor,
      };
    }
    const emojiMatch = emojiTrigger(text, cursor, room.emojiMap);
    if (emojiMatch) return { kind: "emoji" as const, ...emojiMatch };
    return undefined;
  });
  const choices = $derived.by<Suggestion[]>(() => {
    if (collapsed || !trigger || dismissed) return [];
    const q = trigger.query;
    if (trigger.kind === "mention") {
      return room.members
        .filter(m => m.handle.includes(q) || m.name.toLowerCase().includes(q) || m.aliases?.some(a => a.includes(q)))
        .sort((a, b) => Number(b.handle.startsWith(q)) - Number(a.handle.startsWith(q)))
        .slice(0, 7)
        .map(member => ({ kind: "mention", member }));
    }
    if (trigger.kind === "emoji") {
      return searchEmoji(q, room.emoji, 8).map(emoji => ({ kind: "emoji", emoji }));
    }
    const order = room.state.preferences.channelOrder ?? [];
    const rank = new Map(order.map((id, i) => [id, i]));
    return room.channels
      .filter(c => !c.dm && (c.name.includes(q) || c.description.toLowerCase().includes(q)))
      .sort((a, b) => {
        const prefixDiff = Number(b.name.startsWith(q)) - Number(a.name.startsWith(q));
        if (prefixDiff) return prefixDiff;
        const nameDiff = Number(b.name.includes(q)) - Number(a.name.includes(q));
        if (nameDiff) return nameDiff;
        return (rank.get(a.id) ?? order.length) - (rank.get(b.id) ?? order.length);
      })
      .slice(0, 7)
      .map(ch => ({ kind: "channel", channel: ch }));
  });
  const canSend = $derived(
    !!(text.trim() || files.length || editing?.files.length) && !saving && text.length <= maxText,
  );

  $effect(() => {
    void choices;
    if (choiceList) choiceList.scrollTop = 0;
  });
  $effect(() => {
    if (!mobile.current || !isActive()) more = false;
    if (!isActive()) picker = undefined;
  });

  whenActive(
    window,
    "pointerdown",
    e => {
      if (!tools?.contains(e.target as Node)) more = false;
    },
    { when: () => more },
  );
  whenActive(
    window,
    "keydown",
    e => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        more = false;
        if (tools?.matches(":focus-within")) moreButton?.focus();
      }
    },
    { capture: true, when: () => more },
  );
  $effect(() => {
    hasDraft = !!(text || reply || files.length || editing);
    isEditing = !!editing;
    isReplying = !!reply;
    pickerOpen = !!picker;
  });
  $effect(() => {
    // Unlike the draft's text, these aren't saved.
    if (files.length || editing) return holdReload();
  });
  $effect(() => {
    if (!editing) remember(draftKey, reply ? { text, reply } : text || null);
  });
  $effect(() => {
    if (editing && sourceList.some(m => m.seq === editing?.seq && m.deleted)) {
      text = original;
      editing = undefined;
    }
  });
  $effect(() => {
    const active = isActive();
    const isCollapsed = collapsed;
    const isEdit = !!editing;
    const hasText = !!text.trim();
    const replySeq = reply?.seq;
    untrack(() => {
      if (!active || isCollapsed || isEdit || !hasText) room.stopTyping(channelId, thread);
      else room.updateTypingReply(channelId, thread, replySeq);
    });
  });
  onDestroy(() => room.stopTyping(channelId, thread));

  function userTyped() {
    if (editing || !text.trim()) room.stopTyping(channelId, thread);
    else room.notifyTyping(channelId, thread, reply?.seq);
  }

  function changed(position: number, dismiss: boolean) {
    cursor = position;
    dismissed = dismiss;
    mentionIndex = 0;
  }
  export function focus(position?: number) {
    onExpand?.();
    cursor = position ?? text.length;
    input?.focus(cursor);
  }
  export function collapseTools() {
    more = false;
  }
  export function containsFocus() {
    return !!box?.matches(":focus-within");
  }
  export function scrollIntoView(behavior: ScrollBehavior = "auto") {
    box?.scrollIntoView({ block: "nearest", behavior });
  }
  function resetTarget() {
    if (editing) text = original;
    else target = undefined;
    editing = undefined;
    dismissed = true;
    focus();
  }
  export function draft(value: string, message?: Message) {
    if (editing) resetTarget();
    if (!compact && message) target = excerpt(message);
    if (value) text = text ? text + "\n" + value : value;
    dismissed = true;
    focus();
  }
  export function edit(message: Message) {
    if (!editing) original = text;
    editing = message;
    text = message.text;
    dismissed = true;
    focus();
  }
  export function insert(value: string) {
    onExpand?.();
    input?.insert(value);
    picker = undefined;
  }
  function choose(choice: Suggestion) {
    input?.finishComposition();
    if (!trigger) return;
    const value =
      choice.kind === "mention"
        ? "@" + choice.member.handle + " "
        : choice.kind === "channel"
          ? "#" + choice.channel.name + " "
          : choice.emoji.kind === "custom"
            ? ":" + choice.emoji.slug + ": "
            : choice.emoji.emoji + " ";
    input?.insert(value, { start: trigger.start, end: trigger.end });
    dismissed = true;
  }
  export function attach(items: File[]) {
    if (editing) {
      room.toast("Finish editing before adding files.");
      return;
    }
    if (files.length + items.length > 10 || items.some(f => f.size > maxFile || !f.size)) {
      room.toast("Choose up to 10 nonempty files of 20 MB or less.");
      return;
    }
    files = [...files, ...items];
    // The native picker can cover the initial snap. Catch drops and pastes too.
    const button = moreButton ?? attachButton;
    if (items.length && button) celebrate(button);
    focus();
  }
  async function submit() {
    more = false;
    input?.finishComposition();
    if (!canSend) return;
    if (editing) {
      const targetSeq = editing.seq;
      saving = true;
      try {
        await room.call("messages", { seq: targetSeq, text: text.trim() }, "PATCH");
        if (editing?.seq === targetSeq) resetTarget();
      } catch (err) {
        room.report(err);
      } finally {
        saving = false;
      }
      return;
    }
    room.send(text.trim(), files, reply, thread, channelId);
    text = "";
    cursor = 0;
    target = undefined;
    files = [];
    picker = undefined;
    onSent?.();
    focus();
    if (compact) void tick().then(() => scrollIntoView());
  }
  function keydown(e: KeyboardEvent) {
    if (choices.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        mentionIndex = (mentionIndex + (e.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
        e.preventDefault();
        void tick().then(() => {
          choiceList?.children[mentionIndex]?.scrollIntoView({ block: "nearest" });
        });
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
      if (editing || reply) {
        e.preventDefault();
        resetTarget();
        return;
      }
      if (compact && canClose && !text && !files.length) {
        e.preventDefault();
        onClose?.();
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && (!matchMedia("(pointer:coarse)").matches || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (canSend && sendButton) celebrate(sendButton);
      void submit();
    }
    if (e.key === "ArrowUp" && !editing && !text && !files.length && !reply) {
      const last = sourceList.findLast(m => m.author === room.user && !m.deleted && m.origin === "human");
      if (last) {
        e.preventDefault();
        edit(last);
      }
    }
  }
</script>

<div
  class="box"
  class:compact
  class:collapsed
  class:thread-composer={compact}
  bind:this={box}
  inert={collapsed}
  onfocusin={() => onExpand?.()}
  {@attach feedback(compact ? "ThreadComposer" : "ComposeBox", () => ({ editing: !!editing, files: editing ? 0 : files.length, canSend, saving }))}
>
  {#if choices.length}
    <div bind:this={choiceList} {@attach popover} class="popover choices" id={listId} role="listbox"
      aria-label={trigger?.kind === "channel" ? "Channel suggestions" : trigger?.kind === "emoji" ? "Emoji suggestions" : "Mention suggestions"}
      {@attach feedback(trigger?.kind === "channel" ? "ChannelSuggestions" : trigger?.kind === "emoji" ? "EmojiSuggestions" : "MentionSuggestions", () => ({ count: choices.length }))}>
      <!-- Feedback merges the options into the listbox unless each row has its own tag. -->
      {#each choices as item, i}
        <button class="menu-item" class:active={i === mentionIndex} role="option" id={`${listId}-${i}`}
          {@attach feedback(
            item.kind === "channel" ? "ChannelSuggestion" : item.kind === "emoji" ? "EmojiSuggestion" : "MentionSuggestion",
            () => (item.kind === "channel"
              ? { channel: item.channel.name, selected: i === mentionIndex }
              : item.kind === "emoji"
                ? { slug: item.emoji.slug, custom: item.emoji.kind === "custom", selected: i === mentionIndex }
                : { agent: item.member.kind === "agent", selected: i === mentionIndex }),
          )}
          aria-selected={i === mentionIndex} tabindex="-1" onpointermove={() => (mentionIndex = i)} onmousedown={e => e.preventDefault()} onclick={() => choose(item)}>
          {#if item.kind === "mention"}
            <Avatar {room} member={item.member} size={compact ? 22 : 25}/><b class="truncate" class:agent-name={item.member.kind === "agent"}>{item.member.name}</b>
            {#if item.member.kind === "agent"}<small class="muted truncate">{room.agentStatus(item.member.id).label}</small>{/if}
          {:else if item.kind === "channel"}
            <span class="channel-badge" class:compact aria-hidden="true"><Hash size={compact ? 13 : 15} strokeWidth={2.2}/></span>
            <b class="truncate">{item.channel.name}</b>
            {#if item.channel.description}<small class="muted truncate">{item.channel.description}</small>{/if}
          {:else}
            <span class="emoji-badge" class:compact aria-hidden="true">
              {#if item.emoji.kind === "custom"}
                <img src={room.fileUrl(item.emoji.key)} alt=""/>
              {:else}
                {item.emoji.emoji}
              {/if}
            </span>
            <b class="truncate emoji-slug">:{item.emoji.slug}:</b>
            {#if item.emoji.kind === "custom"}<small class="muted truncate">Custom</small>{/if}
          {/if}
        </button>
      {/each}
    </div>
  {/if}
  {#if reply || editing}
    {@const item = reply ?? excerpt(editing!)}
    {@const author = room.member(item.author)}
    <div class="target row" {@attach feedback("MessageTarget", () => ({ replying: !!reply, editing: !!editing }))}>
      {#if reply}<Reply size={16}/>{:else}<Pencil size={compact ? 13 : 15}/>{/if}
      <span class="grow truncate">
        <b>{#if reply}Replying to <span class:agent-name={author.kind === "agent"}>{author.name}</span>{:else}{compact ? "Editing reply" : "Editing message"}{/if}</b>
        <span class="muted"><RichText {room} text={item.text} inline/></span>
      </span>
      <button class="icon tiny bubble end" aria-label={reply ? "Cancel reply" : "Cancel edit"} onclick={resetTarget}><X size={compact ? 14 : 15}/></button>
    </div>
  {/if}
  {#if files.length && !editing}
    <div class="files">
      {#each files as file, i}
        <span class="file row" {@attach feedback("DraftAttachment", () => ({ position: i + 1 }))}>
          <FileIcon size={compact ? 14 : 17}/><span class="truncate">{file.name}</span>
          <small>{size(file.size)}</small>
          <button class="icon tiny bubble left" aria-label={`Remove file ${i + 1} of ${files.length}`} onclick={() => (files = files.filter((_, j) => j !== i))}><X size={compact ? 13 : 14}/></button>
        </span>
      {/each}
    </div>
  {/if}
  <div class="entry">
    <MessageInput
      bind:this={input}
      bind:text
      {room}
      enabled={!collapsed}
      channelName={channel?.name}
      {keydown}
      {changed}
      typed={userTyped}
      {attach}
      listId={choices.length ? listId : undefined}
      activeIndex={mentionIndex}
      {placeholder}
      {autofocus}
      handleFirstTab={!compact}
      {compact}
    />
    <div class="tools" bind:this={tools} role="group" aria-label={compact ? "Thread composer tools" : "Message tools"}
      {@attach feedback(compact ? "ThreadComposerTools" : "ComposerTools", () => ({ editing: !!editing, emojiOpen: !!picker, canSend }))}>
      <input
        type="file"
        multiple
        hidden
        aria-label={compact ? "Attach files to thread" : "Attach files"}
        bind:this={fileInput}
        onchange={e => {
          attach([...(e.currentTarget.files ?? [])]);
          e.currentTarget.value = "";
        }}
      />
      {#if !compact && mobile.current}
        <button bind:this={moreButton} class="icon more" aria-label="More message tools" aria-expanded={more}
          onmousedown={e => e.preventDefault()} onclick={() => { more = !more; dismissed = true; }}>
          {#if more}<X size={20}/>{:else}<Plus size={20}/>{/if}
        </button>
      {/if}
      <div class="extras" class:shown={more}>
        {#if !editing}
          <button bind:this={attachButton} class="icon bubble" class:tiny={compact} aria-label="Attach files" onclick={() => { more = false; fileInput?.click(); }}>
            <Paperclip size={compact ? 15 : 18}/>
          </button>
        {/if}
        {#if !compact && !room.presence.huddles[channelId] && room.voice.channel !== channelId}
          <button class="icon bubble huddle" out:finishGesture aria-label="Start huddle"
            disabled={!room.connected || !!room.voice.channel} onclick={() => { more = false; room.voice.join(channelId); }}>
            <Headphones size={18}/>
          </button>
        {/if}
        <button
          class="icon bubble"
          class:tiny={compact}
          class:end={!compact}
          class:emoji-btn={compact}
          aria-label="Insert emoji"
          aria-haspopup="dialog"
          aria-expanded={!!picker}
          onclick={e => { picker = e.currentTarget.getBoundingClientRect(); more = false; }}
        ><Smile size={compact ? 15 : 18}/></button>
      </div>
      {#if text.length > maxText - 300}<span class="hint">{maxText - text.length}</span>{/if}
      {#if !compact && editing}<button class="cancel" onclick={resetTarget}>Cancel</button>{/if}
      {#if compact && canClose && !editing}
        <button class="icon tiny bubble" aria-label="Cancel thread" onclick={() => onClose?.()}><X size={15}/></button>
      {/if}
      <button
        bind:this={sendButton}
        class="send bubble end"
        aria-label={editing ? "Save edit" : compact ? "Send reply" : "Send message"}
        disabled={!canSend}
        onclick={submit}
      >
        {#if editing}<Check size={compact ? 15 : 18}/>{:else}<ArrowUp size={compact ? 16 : 20} strokeWidth={2.4}/>{/if}
      </button>
    </div>
  </div>
</div>

{#if picker}
  <EmojiPicker {room} anchor={picker} pick={insert} close={() => (picker = undefined)} add={() => { picker = undefined; open("emoji"); }}/>
{/if}

<style>
  .box { position:relative; padding:7px 8px; border:1px solid var(--edge); border-radius:15px; background:var(--surface); box-shadow:var(--shadow); transition:box-shadow 140ms,border-color 140ms; }
  .box:focus-within { border-color:color-mix(in srgb,var(--accent) 58%,var(--line)); box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 6%,transparent),var(--shadow); }
  .box.compact { margin-top:6px; padding:4px 5px 4px 7px; border-color:var(--line); border-radius:11px; box-shadow:none; scroll-margin-bottom:14px; }
  .box.compact:focus-within { border-color:color-mix(in srgb,var(--accent) 55%,var(--line)); box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 7%,transparent); }
  .entry { display:flex; align-items:flex-end; gap:4px; }
  .tools { display:flex; align-items:center; flex:none; gap:2px; }
  .compact .tools { padding-bottom:1px; }
  .extras { display:contents; }
  .tools .icon { color:var(--muted); }
  .huddle::after { content:attr(aria-label) " · Audio saves to this channel by default"; width:190px; right:-52px; left:auto; translate:0; transform-origin:70% bottom; }
  .send { width:32px; height:32px; border-radius:9px; display:grid; place-items:center; color:var(--accent-ink); background:var(--accent); }
  .compact .send { width:27px; height:27px; border-radius:8px; }
  .send:hover:not(:disabled) { background:var(--accent-strong); }
  .send:disabled { color:var(--muted); background:var(--soft); opacity:1; }
  /* Clearing the draft disables the button before the outgoing arrow has left. */
  .send:disabled:has(:global([data-launch="1"])) { color:var(--accent-ink); background:var(--accent); }
  .target, .file { animation:reveal 140ms var(--ease-out-fast); }
  .cancel { color:var(--muted); font-size:12px; margin-right:12px; }
  .choices { bottom:calc(100% + 5px); left:0; max-height:37dvh; overflow:auto; width:min(325px,100%); }
  .channel-badge { display:grid; place-items:center; width:25px; height:25px; flex:none; border-radius:7px; background:var(--accent-soft); color:var(--accent); }
  .channel-badge.compact { width:22px; height:22px; border-radius:6px; }
  .emoji-badge { display:grid; place-items:center; width:25px; height:25px; flex:none; font-size:19px; line-height:1; }
  .emoji-badge.compact { width:22px; height:22px; font-size:17px; }
  .emoji-badge img { width:21px; height:21px; object-fit:contain; }
  .emoji-badge.compact img { width:18px; height:18px; }
  .emoji-slug { font-family:var(--mono); font-size:12.5px; font-weight:560; }
  .compact .choices { bottom:calc(100% + 4px); max-height:30dvh; width:min(280px,100%); }
  .choices:popover-open { bottom:calc(anchor(top) + 4px); left:calc(anchor(left) + 1px); width:min(325px,anchor-size(width) - 2px); }
  .compact .choices:popover-open { width:min(280px,anchor-size(width) - 2px); }
  .target { padding:6px 8px; margin:0 1px 11px; background:var(--soft); color:var(--accent); font-size:12px; border-radius:8px; }
  .compact .target { padding:4px 6px; margin:0 0 4px; font-size:11.5px; border-radius:7px; gap:6px; }
  .target b { margin-right:8px; }
  .compact .target b { margin-right:4px; }
  .files { display:flex; flex-wrap:wrap; gap:6px; max-height:114px; overflow:auto; margin-bottom:10px; }
  .compact .files { gap:5px; margin-bottom:4px; }
  .file { border:1px solid var(--line); border-radius:8px; gap:7px; padding:4px 5px 4px 8px; font-size:12px; max-width:min(240px,100%); }
  .compact .file { border-radius:7px; gap:5px; padding:2px 4px 2px 7px; font-size:11.5px; max-width:min(210px,100%); }
  .file .bubble::after { content:"Remove"; }
  .file small { white-space:nowrap; color:var(--muted); }
  @media (max-width:760px) {
    .box:not(.compact) { min-height:50px; padding:5px 6px 5px 8px; background:transparent; box-shadow:none; }
    .box:not(.compact) .tools { gap:6px; transition:visibility 0s 180ms; }
    .box:not(.compact).collapsed .tools { visibility:hidden; transition-delay:0ms; }
    .tools .bubble::after { display:none; }
    .box:not(.compact) .files { flex-wrap:nowrap; margin-bottom:2px; }
    .box:not(.compact) .file { flex:none; }
    /* Leave room for the composer and bottom inset above the keyboard. */
    .box:not(.compact) .choices:popover-open {
      max-height:min(37dvh,max(56px,var(--visible-height,100dvh) - anchor-size(height) - max(11px,var(--safe-bottom,env(safe-area-inset-bottom))) - 8px));
    }
    .box:not(.compact) .extras, .cancel { display:none; }
    /* Anchor to .box (not .tools) so the pill clears multi-line drafts, reply banners, and attachments. */
    .box:not(.compact) .extras.shown {
      position:absolute; bottom:calc(100% + 8px); right:6px; z-index:6; display:flex; gap:4px; padding:4px;
      border:1px solid var(--edge); border-radius:24px; background:var(--surface); box-shadow:var(--shadow);
      animation:reveal 140ms var(--ease-out-fast);
    }
    .more, .box:not(.compact) .send { width:38px; height:38px; border-radius:50%; }
    .more { background:var(--soft); }
    .box:not(.compact) .hint { order:-2; }
    .box:not(.compact) .target { margin-bottom:2px; }
    .compact .emoji-btn { display:none; }
    .compact .send { width:32px; height:32px; border-radius:50%; }
  }
</style>
